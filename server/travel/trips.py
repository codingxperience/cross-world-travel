import hashlib
import json
import re
from datetime import date, timedelta
from uuid import UUID

from django.conf import settings
from django.core.exceptions import RequestDataTooBig, TooManyFieldsSent, TooManyFilesSent
from django.db import connection, transaction
from django.db.models import Exists, OuterRef, Q, Subquery
from django.utils import timezone

from .api import Invalid, endpoint, fields, text
from .approval import validate_approval
from .itinerary import flight_segments
from .media import clean_image, clean_voice, message_media_response
from .traveller_mail import notify, send_copy
from .trip_records import record_for
from .models import (
    ApprovalCountry,
    Attachment,
    Confirmation,
    DuffelFlightBooking,
    DuffelStayBooking,
    EgyptApprovalApplication,
    EgyptApprovalGuardian,
    EgyptApprovalPrice,
    EmailDelivery,
    FlightTicket,
    Message,
    MessageMedia,
    Quote,
    Trip,
    TripPassportPhoto,
    TripStatusUpdate,
)
from .payments import add_online_payment, online_payment_mode, quote_payment, summary as payment_summary
from .request_status import Stage, history as status_history, reference as request_reference, reference_prefix
from .search import flight_search
from .security import allowance


def egypt_approval_currency_available():
    """Allow a rolling release to serve the existing USD schema until migrated."""
    try:
        with connection.cursor() as cursor:
            columns = connection.introspection.get_table_description(
                cursor, EgyptApprovalPrice._meta.db_table
            )
        return any(column.name == "currency" for column in columns)
    except Exception:
        return False


def egypt_approval_prices():
    if egypt_approval_currency_available():
        return {
            currency: price
            for currency in ("GBP", "USD")
            if (price := EgyptApprovalPrice.objects.filter(currency=currency).first())
        }
    legacy_price = EgyptApprovalPrice.objects.only("id", "amount", "published").order_by("-id").first()
    return {"USD": legacy_price} if legacy_price else {}


def owned(request, trip_id, lock=False):
    rows = Trip.objects.select_for_update() if lock else Trip.objects
    trip = rows.filter(pk=trip_id, owner=request.actor).first()
    if not trip:
        raise Invalid("Request unavailable.", 404)
    return trip


def summary(trip):
    return {
        "id": str(trip.id),
        "service": trip.service,
        "destination": trip.destination,
        "departure": trip.departure.isoformat(),
        "travellers": trip.travellers,
        "rooms": trip.rooms,
        "preferredCurrency": trip.preferred_currency,
        "flightSearch": trip.flight_search,
        "created": trip.created.isoformat(),
    }


@endpoint("GET", private=True)
def list_trips(request, data):
    try:
        page = int(request.GET.get("page", "1"))
    except ValueError:
        raise Invalid("Invalid page.")
    if not 1 <= page <= 10000:
        raise Invalid("Invalid page.")
    start = (page - 1) * 20
    trips = Trip.objects.filter(owner=request.actor).annotate(
        confirmed=Exists(Confirmation.objects.filter(trip=OuterRef("pk"))),
        quoted=Exists(Quote.objects.filter(trip=OuterRef("pk"))),
        application_stage=Subquery(
            TripStatusUpdate.objects.filter(message__trip_id=OuterRef("pk"))
            .order_by("-message_id").values("stage")[:1]
        ),
    )
    period = request.GET.get("period")
    if period == "upcoming":
        trips = trips.filter(departure__gte=timezone.localdate()).order_by("departure", "id")
    elif period == "past":
        trips = trips.filter(departure__lt=timezone.localdate()).order_by("-departure", "id")
    elif period:
        raise Invalid("Choose upcoming or past trips.")
    service = request.GET.get("service", "")
    if service:
        if service not in dict(Trip.SERVICES):
            raise Invalid("Choose an available travel service.")
        trips = trips.filter(service=service)
    search = request.GET.get("q", "").strip()
    if len(search) > 120:
        raise Invalid("Search for a destination or travel reference up to 120 characters.")
    if search:
        matches = Q(destination__icontains=search)
        prefix = reference_prefix(search)
        if prefix:
            matches |= Q(id__istartswith=prefix)
        trips = trips.filter(matches)
    sort = request.GET.get("sort", "")
    if sort == "booked":
        trips = trips.order_by("-created", "id")
    elif sort == "travel" and not period:
        trips = trips.order_by("departure", "id")
    elif sort and sort != "travel":
        raise Invalid("Choose travel date or booking date.")
    rows = list(trips[start : start + 21])
    return {
        "trips": [
            {**summary(t), "confirmed": t.confirmed, "quoted": t.quoted,
             **({"applicationStage": t.application_stage} if t.service in ("approval", "visa") else {})}
            for t in rows[:20]
        ],
        "more": len(rows) > 20,
    }


@endpoint("POST", private=True)
def create_trip(request, data):
    return save_planned_trip(request, data)


@endpoint("POST", private=True, upload=True)
def create_trip_with_passport(request, data):
    limit = 2 * 1024 * 1024
    try:
        length = int(request.META.get("CONTENT_LENGTH") or 0)
    except (ValueError, TypeError):
        raise Invalid("Invalid upload. Choose the file again.") from None
    if length > limit + 16_384:
        raise Invalid("Choose a passport photo up to 2 MB.", 413)
    if request.content_type != "multipart/form-data" or length < 0:
        raise Invalid("Choose one passport photo.", 415)
    if not allowance("passport-photo", str(request.actor.pk), 10, 600):
        raise Invalid("Upload limit reached. Try again later.", 429)
    try:
        details = request.POST.getlist("details")
        images = request.FILES.getlist("passport")
    except (RequestDataTooBig, TooManyFieldsSent, TooManyFilesSent):
        raise Invalid("Choose one passport photo up to 2 MB.", 413) from None
    if set(request.POST) != {"details"} or set(request.FILES) != {"passport"} or len(details) != 1 or len(images) != 1:
        raise Invalid("Choose one passport photo.")
    if images[0].size > limit:
        raise Invalid("Choose a passport photo up to 2 MB.", 413)
    if len(details[0]) > 10_000:
        raise Invalid("Request is too large.", 413)
    try:
        data = json.loads(details[0])
        if not isinstance(data, dict):
            raise ValueError
    except ValueError:
        raise Invalid("Check the request fields.") from None
    content = clean_image(images[0])
    passport = {"image": content, "digest": hashlib.sha256(content).hexdigest()}
    return save_planned_trip(request, data, passport=passport)


def save_planned_trip(request, data, passport=None):
    if data.get("service") == "approval":
        raise Invalid(
            "Select an eligible passport country and attach your flight ticket."
        )
    return save_trip(request, data, passport=passport)


def save_trip(request, data, ticket=None, application=None, passport=None):
    required = {"clientId", "service", "destination", "departure", "travellers"}
    optional = {"phone", "preferredCurrency", "rooms", "flightSearch"}
    if not required <= set(data) <= required | optional:
        raise Invalid("Check the request fields.")
    try:
        key = UUID(str(data["clientId"]))
        departure = date.fromisoformat(data["departure"])
    except (TypeError, ValueError):
        raise Invalid("Check the departure date and try again.")
    service = data["service"]
    if (
        not isinstance(service, str)
        or service not in dict(Trip.SERVICES)
        or type(data["travellers"]) is not int
        or not 1 <= data["travellers"] <= 9
    ):
        raise Invalid("Choose a service and one to nine travellers.")
    values = dict(
        service=service,
        destination=text(data["destination"], 2, 120),
        departure=departure,
        travellers=data["travellers"],
    )
    phone = data.get("phone", "")
    currency = data.get("preferredCurrency", "")
    rooms = data.get("rooms")
    itinerary = data.get("flightSearch", {})
    if (
        not isinstance(phone, str)
        or phone
        and not re.fullmatch(r"\+[1-9][0-9]{1,14}", phone)
    ):
        raise Invalid("Enter an international phone number.")
    if currency not in ("", "GBP", "USD"):
        raise Invalid("Choose GBP or USD.")
    if rooms is not None and (
        service != "hotel"
        or type(rooms) is not int
        or not 1 <= rooms <= data["travellers"]
    ):
        raise Invalid("Choose one or more rooms, up to the number of travellers.")
    if itinerary != {}:
        if service != "flight":
            raise Invalid("Choose the flight service.")
        flight_search(itinerary)
        if (
            itinerary["legs"][0]["date"] != departure.isoformat()
            or sum(itinerary[k] for k in ("adults", "children", "infants"))
            != data["travellers"]
        ):
            raise Invalid(
                "Passenger count and first flight date must match the itinerary."
            )
    values.update(
        phone=phone, preferred_currency=currency, rooms=rooms, flight_search=itinerary
    )
    with transaction.atomic():
        trip = Trip.objects.filter(owner=request.actor, client_id=key).first()
        created = False
        if not trip:
            if (
                not timezone.localdate()
                <= departure
                <= timezone.localdate() + timedelta(days=730)
            ):
                raise Invalid("Choose a date in the next two years.")
            if not allowance("trip-create", str(request.actor.pk), 20, 3600):
                raise Invalid("Request limit reached. Try again later.", 429)
            trip, created = Trip.objects.get_or_create(
                owner=request.actor, client_id=key, defaults=values
            )
            if created and ticket:
                if (
                    not ApprovalCountry.objects.select_for_update()
                    .filter(pk=ticket["nationality"])
                    .exists()
                ):
                    raise Invalid(
                        "This passport country is unavailable for Egypt security approval."
                    )
                FlightTicket.objects.create(trip=trip, **ticket)
            if created and application:
                profile, price_id, guardian, currency = application
                has_currency = egypt_approval_currency_available()
                if not has_currency and currency != "USD":
                    raise Invalid("GBP pricing is not available until the travel desk publishes it.", 409)
                price = (
                    EgyptApprovalPrice.objects.filter(currency=currency).first()
                    if has_currency
                    else EgyptApprovalPrice.objects.only("id", "amount", "published").order_by("-id").first()
                )
                if (price.pk if price else None) != price_id:
                    raise Invalid("The service fee changed. Review the current price before submitting.", 409)
                record = EgyptApprovalApplication.objects.create(trip=trip, **profile)
                if guardian:
                    EgyptApprovalGuardian.objects.create(application=record, **guardian)
                if price:
                    quote = trip.quotes.create(
                        amount=price.amount, currency=price.currency, valid_until=timezone.localdate() + timedelta(days=1),
                        details="Egypt security approval service fee.",
                    )
                    add_online_payment(quote)
            if created and passport:
                TripPassportPhoto.objects.create(trip=trip, **passport)
        if (
            ticket
            and not FlightTicket.objects.filter(
                trip=trip, nationality=ticket["nationality"], digest=ticket["digest"]
            ).exists()
        ):
            raise Invalid(
                "This request was already submitted with different details.", 409
            )
        if any(getattr(trip, k) != v for k, v in values.items()):
            raise Invalid(
                "This request was already submitted with different details.", 409
            )
        if application and not EgyptApprovalApplication.objects.filter(
            trip=trip, digest=application[0]["digest"]
        ).exists():
            raise Invalid("This request was already submitted with different details.", 409)
        if passport and not TripPassportPhoto.objects.filter(trip=trip, digest=passport["digest"]).exists():
            raise Invalid("This request was already submitted with a different passport photo.", 409)
        if created:
            notify(trip, "submitted")
    return {**summary(trip), **({"reference": request_reference(trip)} if ticket else {})}


def message_rows(rows, *, native=False):
    messages = list(rows.values("id", "body", "staff", "created", "media__kind", "status_update__stage"))
    for message in messages:
        kind = message.pop("media__kind")
        message["media"] = None if native and kind == "pdf" else kind
        stage = message.pop("status_update__stage")
        if stage:
            message["stage"] = stage
            if native and not message["body"]:
                message["body"] = Stage(stage).label
        if native and kind == "pdf":
            message["body"] = "\n\n".join(filter(None, [
                message["body"], "A PDF is available for this application on the Cross World Travel website.",
            ]))
    return messages


def direct_booking(trip):
    """Use the checkout record for milestones. A trip may only be created after payment."""
    result = {"bookingProgress": None, "flightBooking": None, "stayBooking": None}
    if trip.service == "flight":
        model = DuffelFlightBooking
        fields = ("supplier", "itinerary", "amount", "currency")
    elif trip.service == "hotel":
        model = DuffelStayBooking
        fields = ("accommodation", "check_in", "check_out", "check_in_information", "key_collection_instructions")
    else:
        return result
    row = model.objects.filter(trip=trip, owner_id=trip.owner_id).values(
        "payment_alert",
        "status", "test", "started", "paid_at", "booking_started", "booked_at", "booking_reference", *fields,
    ).first()
    if not row:
        return result
    booked = row["status"] == model.Status.BOOKED
    result["bookingProgress"] = {
        "test": row["test"],
        "startedAt": row["started"],
        "paidAt": row["paid_at"],
        "bookingStartedAt": row["booking_started"],
        "bookedAt": row["booked_at"] if booked else None,
        "needsReview": row["status"] == model.Status.REVIEW or bool(row["payment_alert"]),
    }
    if not booked:
        return result
    if trip.service == "flight":
        result["flightSegments"] = flight_segments(row["itinerary"])
        if row["paid_at"] and row["booked_at"] and not row["payment_alert"]:
            result["flightTotal"] = {"amount": str(row["amount"]), "currency": row["currency"]}
        result["flightBooking"] = {
            "airline": row["supplier"], "reference": row["booking_reference"],
            "documentAvailable": bool(row["paid_at"] and row["booked_at"] and not row["payment_alert"]),
        }
        return result
    times = row["check_in_information"] if isinstance(row["check_in_information"], dict) else {}
    result["stayBooking"] = {
        "accommodation": row["accommodation"],
        "checkIn": row["check_in"].isoformat(),
        "checkOut": row["check_out"].isoformat(),
        "checkInAfter": times.get("check_in_after_time"),
        "checkInBefore": times.get("check_in_before_time"),
        "checkOutBefore": times.get("check_out_before_time"),
        "keyCollection": row["key_collection_instructions"] or None,
        "reference": row["booking_reference"] or None,
    }
    return result


@endpoint("POST", private=True)
def email_document(request, data, trip_id):
    fields(data, [])
    trip = owned(request, trip_id)
    if not allowance("trip-link", str(trip.pk), 1, 60) or not allowance("trip-links", str(request.actor.pk), 8, 3600):
        raise Invalid("Please wait before requesting another email.", 429)
    if not send_copy(trip):
        raise Invalid("Email is unavailable. You can still download your PDF.", 503)
    return {"sent": True}


@endpoint("GET", private=True)
def detail(request, data, trip_id):
    trip = owned(request, trip_id)
    quote = trip.quotes.order_by("-created", "-pk").first()
    payment = quote_payment(quote)
    applicant = (
        EgyptApprovalApplication.objects.filter(trip=trip)
        .values("applicant", "passport_number").first()
        if trip.service == "approval" else None
    )
    approval_pdf = (
        MessageMedia.objects.filter(message__trip=trip, message__staff=True, kind="pdf")
        .order_by("-message_id").values_list("message_id", flat=True).first()
        if trip.service == "approval" and not request.native else None
    )
    return {
        **summary(trip),
        "reference": request_reference(trip),
        "documentKind": record_for(trip).kind,
        "statusHistory": status_history(trip),
        **({"applicant": applicant["applicant"], "passportLast4": applicant["passport_number"][-4:]}
           if applicant else {}),
        "confirmation": Confirmation.objects.filter(trip=trip)
        .values("supplier", "reference", "itinerary", "created")
        .first(),
        **direct_booking(trip),
        "attachmentRequested": trip.attachment_requested,
        "attached": Attachment.objects.filter(trip=trip).exists(),
        "passportPhotoReceived": TripPassportPhoto.objects.filter(trip=trip).exists(),
        "approvalPdfMessageId": approval_pdf,
        "quote": {
            "id": str(quote.pk),
            "amount": str(quote.amount),
            "currency": quote.currency,
            "details": quote.details,
            "until": quote.valid_until.isoformat(),
            "accepted": bool(quote.accepted),
            "acceptedAt": quote.accepted,
            "issuedAt": quote.created,
            "expired": quote.valid_until < timezone.localdate(),
            **({"payment": payment_summary(payment)} if payment else {}),
        }
        if quote
        else None,
        "messages": list(reversed(message_rows(trip.messages.order_by("-created", "-id")[:100], native=request.native))),
    }


@endpoint("POST", private=True)
def accept(request, data, trip_id):
    fields(data, ["quoteId"])
    with transaction.atomic():
        trip = owned(request, trip_id, True)
        quote = trip.quotes.order_by("-created", "-pk").first()
        if not quote or str(quote.pk) != data["quoteId"]:
            raise Invalid("The quote has changed. Refresh to see the current one.", 409)
        if not quote.accepted:
            if quote.valid_until < timezone.localdate():
                raise Invalid("The quote has expired.", 409)
            quote.accepted = timezone.now()
            quote.save(update_fields=["accepted"])
    return {"accepted": True}


@endpoint("POST", private=True)
def message(request, data, trip_id):
    fields(data, ["body"])
    trip = owned(request, trip_id)
    if not allowance("messages", str(request.actor.pk), 30, 600):
        raise Invalid("Message limit reached. Try again later.", 429)
    with transaction.atomic():
        item = Message.objects.create(trip=trip, body=text(data["body"], 1, 1000))
        notify_staff(item)
    return {}


def notify_staff(message):
    EmailDelivery.objects.create(
        email=settings.SUPPORT_INBOX_EMAIL,
        purpose="support",
        message=message,
        due=timezone.now(),
    )


@endpoint("POST", private=True, upload=True)
def send_message_media(request, data, trip_id):
    owned(request, trip_id)
    if not allowance("chat-media", str(request.actor.pk), 12, 600):
        raise Invalid("Upload limit reached. Try again later.", 429)
    limit = 2 * 1024 * 1024
    try:
        content_length = int(request.META.get("CONTENT_LENGTH") or 0)
    except (TypeError, ValueError):
        raise Invalid("Invalid upload. Choose the file again.") from None
    if content_length < 0:
        raise Invalid("Invalid upload. Choose the file again.")
    if content_length > limit + 8192:
        raise Invalid("Choose a file under 2 MB.", 413)
    if request.content_type != "multipart/form-data":
        raise Invalid("Choose a photo or record a voice note.", 415)
    if set(request.FILES) != {"media"} or set(request.POST) != {"clientId", "kind"}:
        raise Invalid("Choose a photo or record a voice note.")
    if any(len(items) != 1 for _, items in (*request.FILES.lists(), *request.POST.lists())):
        raise Invalid("Choose a photo or record a voice note.")
    source = request.FILES["media"]
    if source.size > limit:
        raise Invalid("Choose a file under 2 MB.", 413)
    kind = request.POST["kind"]
    try:
        key = UUID(request.POST["clientId"])
    except ValueError:
        raise Invalid("The upload could not be prepared. Choose the file again.") from None
    if kind == "photo":
        content = clean_image(source)
    elif kind == "voice":
        content = clean_voice(source)
    else:
        raise Invalid("Choose a photo or record a voice note.")
    checksum = hashlib.sha256(content).hexdigest()
    with transaction.atomic():
        trip = owned(request, trip_id, True)
        previous = MessageMedia.objects.filter(message__trip=trip, client_id=key).values(
            "message_id", "kind", "digest"
        ).first()
        if previous:
            if previous["kind"] != kind or previous["digest"] != checksum:
                raise Invalid("This upload was already used for a different file.", 409)
            return {"id": previous["message_id"]}
        message = Message.objects.create(trip=trip, body="")
        MessageMedia.objects.create(
            message=message, kind=kind, client_id=key, digest=checksum, content=content
        )
        notify_staff(message)
        return {"id": message.pk}


@endpoint("GET", private=True)
def get_message_media(request, data, trip_id, message_id):
    media = MessageMedia.objects.filter(
        pk=message_id, message__trip_id=trip_id, message__trip__owner=request.actor
    ).first()
    if not media:
        raise Invalid("This attachment is unavailable.", 404)
    return message_media_response(media.kind, media.content)


@endpoint("POST", private=True, upload=True)
def attach(request, data, trip_id):
    trip = owned(request, trip_id)
    if not trip.attachment_requested:
        raise Invalid("The travel desk has not requested an attachment.", 403)
    if not allowance("upload", str(request.actor.pk), 6, 600):
        raise Invalid("Upload limit reached. Try again later.", 429)
    if int(request.META.get("CONTENT_LENGTH") or 0) > 2 * 1024 * 1024 + 8192:
        raise Invalid("Choose an image under 2 MB.", 413)
    source = request.FILES.get("image")
    if (
        not source
        or request.POST
        or set(request.FILES) != {"image"}
        or source.size > 2 * 1024 * 1024
    ):
        raise Invalid("Choose one JPEG or PNG under 2 MB.")
    image = clean_image(source)
    with transaction.atomic():
        trip = owned(request, trip_id, True)
        if not trip.attachment_requested:
            raise Invalid("Attachment is no longer required.", 409)
        Attachment.objects.update_or_create(trip=trip, defaults={"image": image})
    return {}


@endpoint("GET", private=True)
def history(request, data, trip_id):
    trip = owned(request, trip_id)
    try:
        before = int(request.GET.get("before", "0"))
    except ValueError:
        raise Invalid("Invalid message cursor.")
    if not 0 < before < 2**63:
        raise Invalid("Invalid message cursor.")
    rows = message_rows(trip.messages.filter(id__lt=before).order_by("-id")[:101], native=request.native)
    return {"messages": list(reversed(rows[:100])), "more": len(rows) > 100}


@endpoint("POST", private=True, upload=True)
def create_approval(request, data):
    if not allowance("approval-upload", str(request.actor.pk), 10, 600):
        raise Invalid("Upload limit reached. Try again later.", 429)
    trip, ticket, applicant = validate_approval(request)
    return save_trip(request, trip, ticket=ticket, application=applicant)


@endpoint("GET")
def approval_price(request, data):
    prices = {}
    for currency, price in egypt_approval_prices().items():
        if price:
            prices[currency] = {
                "id": price.pk,
                "amount": str(price.amount),
                "currency": currency,
                "checkout": online_payment_mode(currency),
            }
    # Keep the original single-price response for clients that haven't updated
    # yet; current clients use the explicit per-currency map.
    return {"price": prices.get("USD") or prices.get("GBP"), "prices": prices}
