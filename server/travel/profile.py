import re

from django.contrib.auth import update_session_auth_hash
from django.core.exceptions import RequestDataTooBig
from django.db import transaction
from django.http import HttpResponse

from .api import Invalid, check_new_password, endpoint, fields, slow_error, text
from .media import clean_image
from .models import (
    DeviceSession,
    DuffelFlightBooking,
    DuffelStayBooking,
    EmailLink,
    GoogleIdentity,
    ProfilePhoto,
    QuotePayment,
    TravellerProfile,
)
from .security import allowance, digest

MAX_UPLOAD = 2 * 1024 * 1024
NO_STORE = {"Cache-Control": "private, no-store"}
PHONE = re.compile(r"\+[1-9][0-9]{6,14}")


def account_details(user):
    profile = TravellerProfile.objects.filter(user=user).values("full_name", "phone").first() or {}
    return {
        "fullName": profile.get("full_name") or user.get_full_name() or "",
        "email": user.email,
        "phone": profile.get("phone", ""),
        "memberSince": user.date_joined.date().isoformat(),
        "passwordSignIn": user.has_usable_password(),
        "googleSignIn": GoogleIdentity.objects.filter(user=user).exists(),
    }


@endpoint("GET", private=True)
def details(request, data):
    return account_details(request.actor)


@endpoint("POST", private=True)
def update_details(request, data):
    fields(data, ["fullName", "phone"])
    if not allowance("profile-details", str(request.actor.pk), 20, 600):
        slow_error()
    try:
        name = text(data["fullName"], 2, 150)
    except Invalid as error:
        raise Invalid("Enter your full name.") from error
    if any(character in name for character in "\r\n"):
        raise Invalid("Enter your full name.")
    phone = data["phone"]
    if not isinstance(phone, str) or (phone and not PHONE.fullmatch(phone)):
        raise Invalid("Enter a valid mobile number with its country calling code.")
    TravellerProfile.objects.update_or_create(
        user=request.actor, defaults={"full_name": name, "phone": phone}
    )
    return account_details(request.actor)


@endpoint("POST", private=True)
def change_password(request, data):
    fields(data, ["currentPassword", "newPassword"])
    user = request.actor
    if not allowance("password-change", str(user.pk), 5, 900):
        slow_error()
    if not user.has_usable_password():
        raise Invalid("This account signs in with Google. Request a password email to add a password.", 409)
    current, chosen = data["currentPassword"], data["newPassword"]
    if not isinstance(current, str) or len(current) > 256 or not user.check_password(current):
        raise Invalid("Check your current password.", 403)
    if not isinstance(chosen, str) or len(chosen) > 256:
        raise Invalid("Password must be at most 256 characters.")
    if chosen == current:
        raise Invalid("Choose a new password that is different from your current one.")
    check_new_password(chosen, user)
    with transaction.atomic():
        user.set_password(chosen)
        user.save(update_fields=["password"])
        # Keep this sign-in active and end every other browser and device session.
        sessions = DeviceSession.objects.filter(user=user)
        if request.native:
            current_session = digest(request.headers.get("Authorization", "")[7:])
            sessions.exclude(pk=current_session).delete()
            sessions.filter(pk=current_session).update(auth_hash=user.get_session_auth_hash())
        else:
            sessions.delete()
            update_session_auth_hash(request, user)
        EmailLink.objects.filter(email=user.email, purpose="reset").delete()
    return {}


PAID = {"paid", "booking", "booked"}
VISIBLE = [*PAID, "pending", "review"]


def journey_route(journey):
    """Outbound route for return journeys (LHR → CAI, not LHR → LHR), otherwise first origin to last destination.

    Empty when the stored journey has no usable airports, so callers can choose their own label.
    """
    legs = [leg for leg in (journey.get("legs") or []) if isinstance(leg, dict)] if isinstance(journey, dict) else []
    if not legs:
        return ""
    first, last = legs[0], legs[-1]
    returns_home = len(legs) > 1 and last.get("to") == first.get("from")
    origin, destination = first.get("from"), first.get("to") if returns_home else last.get("to")
    return f"{origin} → {destination}" if origin and destination else ""


@endpoint("GET", private=True)
def payments(request, data):
    """Payments that reached hosted checkout, newest first. Unstarted or expired checkouts are omitted."""
    user = request.actor
    rows = []
    for payment in (
        QuotePayment.objects.filter(quote__trip__owner=user, status__in=VISIBLE)
        .select_related("quote__trip")
        .order_by("-created")[:50]
    ):
        trip = payment.quote.trip
        rows.append(payment_row(payment, "quote", trip.destination, trip.service, trip.pk))
    for booking in DuffelFlightBooking.objects.filter(owner=user, status__in=VISIBLE).order_by("-created")[:50]:
        description = journey_route(booking.journey) or booking.supplier
        rows.append(payment_row(booking, "flight", description, "flight", booking.trip_id))
    for booking in DuffelStayBooking.objects.filter(owner=user, status__in=VISIBLE).order_by("-created")[:50]:
        rows.append(payment_row(booking, "stay", booking.accommodation, "hotel", booking.trip_id))
    rows.sort(key=lambda row: row["at"], reverse=True)
    return {"payments": rows[:50]}


def payment_row(record, kind, description, service, trip_id):
    return {
        "reference": record.reference,
        "kind": kind,
        "description": description,
        "service": service,
        "amount": str(record.amount),
        "currency": record.currency,
        "processor": record.processor,
        "status": "review" if record.payment_alert else ("paid" if record.status in PAID else record.status),
        "test": record.test,
        "at": record.paid_at or record.started or record.created,
        "tripId": str(trip_id) if trip_id else None,
    }


@endpoint("GET", private=True)
def photo(request, data):
    content = ProfilePhoto.objects.filter(user=request.actor).values_list("content", flat=True).first()
    if content is None:
        return HttpResponse(status=204, headers=NO_STORE)
    return HttpResponse(
        bytes(content),
        content_type="image/jpeg",
        headers={**NO_STORE, "Content-Disposition": 'inline; filename="profile-photo.jpg"'},
    )


@endpoint("POST", private=True, upload=True)
def update_photo(request, data):
    if not allowance("profile-photo", str(request.actor.pk), 8, 600):
        raise Invalid("Upload limit reached. Try again later.", 429)
    if request.content_type != "multipart/form-data":
        raise Invalid("Choose a profile photo.", 415)
    try:
        files = request.FILES.getlist("photo")
        if len(files) != 1 or set(request.FILES) != {"photo"} or request.POST:
            raise Invalid("Choose one profile photo.")
    except RequestDataTooBig:
        raise Invalid("Choose a file under 2 MB.", 413) from None
    source = files[0]
    if source.size > MAX_UPLOAD:
        raise Invalid("Choose a file under 2 MB.", 413)
    content = clean_image(source, max_edge=384)
    ProfilePhoto.objects.update_or_create(user=request.actor, defaults={"content": content})
    return {}


@endpoint("POST", private=True)
def remove_photo(request, data):
    fields(data, [])
    ProfilePhoto.objects.filter(user=request.actor).delete()
    return {}
