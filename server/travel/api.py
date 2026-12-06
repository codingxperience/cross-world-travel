import hmac
import json
import re
import secrets
from datetime import timedelta
from functools import wraps
from itertools import batched

from django.conf import settings
from django.contrib.admin.models import LogEntry
from django.contrib.auth import authenticate, get_user_model, login, logout
from django.contrib.auth.password_validation import validate_password
from django.contrib.contenttypes.models import ContentType
from django.core.exceptions import ValidationError
from django.core.validators import validate_email
from django.db import transaction
from django.db.models import Q
from django.http import HttpResponse, JsonResponse
from django.middleware.csrf import get_token
from django.utils import timezone
from django.views.decorators.http import require_http_methods

from .emailing import smtp_is_configured
from .mail_delivery import start_account_delivery
from .models import (
    Confirmation,
    DeviceSession,
    DuffelFlightBooking,
    EmailDelivery,
    EmailLink,
    Message,
    Quote,
    TravellerProfile,
    Trip,
)
from .security import allowance, digest, remote

User = get_user_model()


class Invalid(Exception):
    def __init__(self, message, status=400):
        self.message, self.status = message, status


def fields(data, required):
    if set(data) != set(required):
        raise Invalid("Check the fields and try again.")


def text(value, minimum, maximum):
    if (
        not isinstance(value, str)
        or not minimum <= len(value.strip()) <= maximum
        or any(ord(c) < 32 and c not in "\n\r" for c in value)
    ):
        raise Invalid("Check the text and try again.")
    return value.strip()


def email_address(value):
    try:
        value = text(value, 3, 150).lower()
        validate_email(value)
    except (Invalid, ValidationError) as error:
        raise Invalid("Enter a valid email address.") from error
    return value


def account_exists(email):
    return User.objects.filter(Q(username__iexact=email) | Q(email__iexact=email)).exists()


def traveller_name(user):
    return (
        TravellerProfile.objects.filter(user=user).values_list("full_name", flat=True).first()
        or user.get_full_name()
        or None
    )


PASSWORD_PROBLEMS = {
    "password_too_short": "Use at least 12 characters for your password.",
    "password_too_common": "Choose a less common password.",
    "password_entirely_numeric": "Add letters to your password so it is not all numbers.",
    "password_too_similar": "Choose a password that is different from your email address.",
}


def check_new_password(password, user):
    """Validate a chosen password and report the first problem in traveller-facing words."""
    try:
        validate_password(password, user)
    except ValidationError as error:
        first = error.error_list[0]
        raise Invalid(PASSWORD_PROBLEMS.get(first.code, first.messages[0])) from error


def endpoint(method, private=False, upload=False):
    def decorate(fn):
        @require_http_methods([method])
        @wraps(fn)
        def view(request, **kwargs):
            try:
                request.native = request.path.startswith("/mobile/")
                request.google_authenticated_at = (
                    None if request.native else request.session.get("google_authenticated_at")
                )
                actor = (
                    request.user
                    if request.user.is_authenticated and not request.native
                    else None
                )
                if request.native:
                    header = request.headers.get("Authorization", "")
                    if header.startswith("Bearer ") and len(header) < 128:
                        session = (
                            DeviceSession.objects.select_related("user")
                            .filter(
                                pk=digest(header[7:]),
                                expires__gt=timezone.now(),
                                user__is_active=True,
                            )
                            .first()
                        )
                        if session and hmac.compare_digest(
                            session.auth_hash, session.user.get_session_auth_hash()
                        ):
                            actor = session.user
                            if session.google_authenticated_at:
                                request.google_authenticated_at = session.google_authenticated_at.timestamp()
                request.actor = actor
                if private and not actor:
                    raise Invalid("Sign in to continue.", 401)
                data = {}
                if method == "POST" and not upload:
                    if request.content_type != "application/json":
                        raise Invalid("JSON required.", 415)
                    if (
                        int(request.META.get("CONTENT_LENGTH") or 0) > 10000
                        or len(request.body) > 10000
                    ):
                        raise Invalid("Request is too large.", 413)
                    try:
                        data = json.loads(request.body)
                    except (ValueError, UnicodeError):
                        raise Invalid("Invalid request.")
                    if not isinstance(data, dict):
                        raise Invalid("Invalid request.")
                result = fn(request, data, **kwargs)
                return result if isinstance(result, HttpResponse) else JsonResponse(result)
            except Invalid as exc:
                return JsonResponse({"error": exc.message}, status=exc.status)
            except ValidationError as exc:
                return JsonResponse({"error": " ".join(exc.messages)}, status=400)

        return view

    return decorate


@endpoint("GET")
def session(request, data):
    return {
        "email": request.actor.email if request.actor else None,
        "fullName": traveller_name(request.actor) if request.actor else None,
        "csrf": None if request.native else get_token(request),
        "inviteOnly": settings.INVITE_ONLY,
        "googleSignIn": settings.GOOGLE_SIGN_IN,
        "passwordless": bool(request.actor and not request.actor.has_usable_password()),
    }


@endpoint("POST")
def sign_in(request, data):
    fields(data, ["email", "password"])
    email = email_address(data["email"])
    password = data["password"]
    if not isinstance(password, str) or len(password) > 256:
        raise Invalid("Check your email and password.", 401)
    if not allowance("login-account", email, 8, 600):
        return slow_error()
    user = authenticate(request, username=email, password=password)
    if not user:
        raise Invalid("Check your email and password.", 401)
    return start_session(request, user)


def start_session(request, user, *, google=False):
    account = {
        "email": user.email,
        "fullName": traveller_name(user),
        "passwordless": not user.has_usable_password(),
    }
    verified_at = timezone.now() if google else None
    if request.native:
        token = secrets.token_urlsafe(32)
        DeviceSession.objects.create(
            digest=digest(token),
            user=user,
            auth_hash=user.get_session_auth_hash(),
            expires=timezone.now() + timedelta(seconds=settings.SESSION_COOKIE_AGE),
            google_authenticated_at=verified_at,
        )
        return {**account, "token": token}
    login(request, user, backend="django.contrib.auth.backends.ModelBackend")
    if verified_at:
        request.session["google_authenticated_at"] = verified_at.timestamp()
    else:
        request.session.pop("google_authenticated_at", None)
    return {**account, "csrf": get_token(request)}


@endpoint("POST")
def activate_invite(request, data):
    if not settings.INVITE_ONLY:
        raise Invalid("Use the email link to create your account.", 403)
    required = {"email", "code", "password"}
    profile_fields = {"fullName", "phone", "acceptedTerms"}
    fields(data, required | profile_fields if profile_fields & data.keys() else required)
    if not allowance("redeem", remote(request), 15, 600):
        slow_error()

    address = email_address(data["email"])
    try:
        code = text(data["code"], 32, 32)
    except Invalid as error:
        raise Invalid("Enter the 32-character invite code from the travel desk.") from error
    password = data["password"]
    if not isinstance(password, str) or len(password) > 256:
        raise Invalid("Password must be at most 256 characters.")

    profile = None
    if profile_fields <= data.keys():
        try:
            name = text(data["fullName"], 2, 150)
        except Invalid as error:
            raise Invalid("Enter your full name.") from error
        if any(character in name for character in "\r\n"):
            raise Invalid("Enter your full name.")
        phone = data["phone"]
        if not isinstance(phone, str) or not re.fullmatch(r"\+[1-9][0-9]{6,14}", phone):
            raise Invalid("Enter a valid mobile number with its country calling code.")
        if data["acceptedTerms"] is not True:
            raise Invalid("Accept the Terms of Service and Privacy Policy to continue.")
        profile = {"full_name": name, "phone": phone, "terms_accepted_at": timezone.now()}

    unavailable = "That invite could not be used. Check the email and code or ask the travel desk for a new invite."
    with transaction.atomic():
        invitation = EmailLink.objects.select_for_update().filter(
            email=address, digest=digest(code), purpose="invite", expires__gt=timezone.now()
        ).first()
        if invitation is None or account_exists(address):
            raise Invalid(unavailable)

        user = User(username=address, email=address)
        check_new_password(password, user)
        user.set_password(password)
        user, created = User.objects.get_or_create(
            username=address, defaults={"email": address, "password": user.password}
        )
        if not created:
            raise Invalid(unavailable)
        if profile:
            TravellerProfile.objects.create(user=user, **profile)
        invitation.delete()
        return start_session(request, user)


def slow_error():
    raise Invalid("Too many attempts. Try again later.", 429)


@endpoint("POST")
def sign_out(request, data):
    fields(data, [])
    if request.native:
        DeviceSession.objects.filter(
            pk=digest(request.headers.get("Authorization", "")[7:])
        ).delete()
    else:
        logout(request)
    return {}


@endpoint("POST")
def send_link(request, data):
    fields(data, ["email", "purpose"])
    email = email_address(data["email"])
    purpose = data["purpose"]
    if purpose not in ("register", "reset"):
        raise Invalid("Unknown email request.")
    if settings.INVITE_ONLY and purpose == "register":
        raise Invalid("Email registration is currently unavailable.", 503)
    if not smtp_is_configured():
        raise Invalid("Account email is temporarily unavailable. Contact the travel desk.", 503)
    if not allowance("email-ip", remote(request), 15, 900):
        slow_error()
    # Both purposes give the same response; mailbox ownership is required to choose a password.
    if not allowance("email-address", email, 3, 900):
        return {}
    job = EmailDelivery.objects.create(email=email, purpose=purpose, due=timezone.now())
    if settings.VERCEL:
        transaction.on_commit(lambda: start_account_delivery(job.pk))
    return {}


@endpoint("POST")
def set_password(request, data):
    fields(data, ["token", "password"])
    if not allowance("redeem", remote(request), 15, 600):
        slow_error()
    raw = text(data["token"], 20, 100)
    password = data["password"]
    if not isinstance(password, str) or len(password) > 256:
        raise Invalid("Password must be at most 256 characters.")
    with transaction.atomic():
        link = (
            EmailLink.objects.select_for_update()
            .filter(digest=digest(raw), purpose__in=("register", "reset"), expires__gt=timezone.now())
            .first()
        )
        if not link:
            raise Invalid("This link has expired or has already been used.")
        if settings.INVITE_ONLY and link.purpose == "register":
            raise Invalid("Email registration is currently unavailable.", 503)
        user = User.objects.select_for_update().filter(username=link.email).first()
        if (link.purpose == "register" and user) or (
            link.purpose == "reset" and (not user or not user.is_active)
        ):
            raise Invalid("Request a fresh email link.")
        if not user:
            user = User(username=link.email, email=link.email)
        validate_password(password, user)
        user.set_password(password)
        user.save()
        DeviceSession.objects.filter(user=user).delete()
        EmailLink.objects.filter(email=link.email).delete()
    return {}


@endpoint("POST", private=True)
def delete_account(request, data):
    if not allowance("delete", str(request.actor.pk), 5, 600):
        slow_error()
    if request.actor.has_usable_password():
        fields(data, ["password"])
        password = data["password"]
        if (
            not isinstance(password, str)
            or len(password) > 256
            or not request.actor.check_password(password)
        ):
            raise Invalid("Check your current password.", 403)
    else:
        fields(data, ["confirm"])
        verified = request.google_authenticated_at
        now = timezone.now().timestamp()
        if data["confirm"] is not True or not isinstance(verified, (float, int)) or not 0 <= now - verified <= 600:
            raise Invalid("Sign in again with Google before deleting your account.", 403)
    if request.actor.is_staff or request.actor.is_superuser:
        raise Invalid("Staff accounts are managed by the agency.", 403)
    with transaction.atomic():
        trips = Trip.objects.filter(owner=request.actor)
        for rows in (
            trips,
            Quote.objects.filter(trip__owner=request.actor),
            Message.objects.filter(trip__owner=request.actor),
            Confirmation.objects.filter(trip__owner=request.actor),
        ):
            # Django admin stores a human-readable copy of the object's name in its audit log.
            # UUID strings are formatted differently by SQLite and PostgreSQL, so use the field's Python representation.
            ids = (
                str(value)
                for value in rows.values_list("pk", flat=True).iterator(chunk_size=200)
            )
            for batch in batched(ids, 200):
                LogEntry.objects.filter(
                    content_type=ContentType.objects.get_for_model(rows.model),
                    object_id__in=batch,
                ).delete()
        EmailLink.objects.filter(email=request.actor.email).delete()
        EmailDelivery.objects.filter(email=request.actor.email).delete()
        DuffelFlightBooking.objects.filter(owner=request.actor).update(passenger_data="", phone="")
        request.actor.delete()
        if not request.native:
            logout(request)
    return {}
