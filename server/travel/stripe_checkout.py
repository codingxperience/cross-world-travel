"""Stripe-hosted card checkout. Only an authenticated API read can establish payment."""
import logging
import re
from urllib.parse import urlsplit

import stripe
from django.conf import settings
from django.core.exceptions import RequestDataTooBig
from django.db import IntegrityError, transaction
from django.http import HttpResponse
from django.shortcuts import render
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_POST

from .models import DuffelFlightBooking, DuffelStayBooking, QuotePayment
from .traveller_mail import payment_received

logger = logging.getLogger(__name__)
MODELS = {"cwt": QuotePayment, "cwtf": DuffelFlightBooking, "cwts": DuffelStayBooking}
# Only currencies used by the app with a known Stripe representation.
CURRENCIES = frozenset({"GBP", "USD", "EUR", "AED", "SAR", "EGP", "KES", "UGX"})


class Unavailable(Exception):
    pass


def enabled():
    mode = settings.STRIPE_MODE
    return (
        mode in ("live", "test")
        and (mode == "test" or (settings.VERCEL_ENV == "production" and not settings.LOCAL
                                 and settings.PUBLIC_ORIGIN.startswith("https://")))
        and settings.STRIPE_SECRET_KEY.startswith((f"sk_{mode}_", f"rk_{mode}_"))
        and settings.STRIPE_WEBHOOK_SECRET.startswith("whsec_")
    )


def units(amount, currency):
    value = amount * 100
    if (currency not in CURRENCIES or not value.is_finite() or not 0 < value <= 99999999
            or value != value.to_integral_value() or (currency == "UGX" and value % 100)):
        raise Unavailable("unsupported amount or currency")
    return int(value)


def sessions(row):
    if not enabled() or row.processor != "stripe" or row.test != (settings.STRIPE_MODE == "test"):
        raise Unavailable("payment mode mismatch")
    client = stripe.StripeClient(
        settings.STRIPE_SECRET_KEY, http_client=stripe.RequestsClient(timeout=8), max_network_retries=1,
    )
    return client.v1.checkout.sessions


def matches(row, session):
    return (
        session.get("mode") == "payment"
        and session.get("livemode") is (not row.test)
        and session.get("client_reference_id") == row.reference
        and (session.get("metadata") or {}).get("reference") == row.reference
        and session.get("currency") == row.currency.lower()
        and session.get("amount_total") == units(row.amount, row.currency)
    )


def checkout(row, email, return_url, *, description="Travel desk quote"):
    metadata = {"reference": row.reference}
    params = {
        "mode": "payment", "payment_method_types": ["card"],
        "adaptive_pricing": {"enabled": False},
        "customer_email": email, "client_reference_id": row.reference, "metadata": metadata,
        "payment_intent_data": {"metadata": metadata, "capture_method": "automatic"},
        "line_items": [{"quantity": 1, "price_data": {
            "currency": row.currency.lower(), "unit_amount": units(row.amount, row.currency),
            "product_data": {"name": description[:160]},
        }}],
        "success_url": return_url, "cancel_url": return_url,
        "expires_at": int(row.started.timestamp()) + 31 * 60,
    }
    try:
        session = sessions(row).create(params, options={"idempotency_key": f"checkout-{row.reference}"})
    except stripe.StripeError as error:
        raise Unavailable(type(error).__name__) from None
    link = session.get("url")
    identifier = session.get("id")
    try:
        target = urlsplit(link) if isinstance(link, str) else None
    except ValueError:
        target = None
    # Stripe serves both standard and grouped checkout paths. Both must
    # point to the exact session returned by the authenticated create call.
    if not target or target.scheme != "https" or target.netloc != "checkout.stripe.com":
        raise Unavailable("invalid Stripe checkout origin")
    if (not link.startswith("https://checkout.stripe.com/") or len(link) > 4096
            or target.path in ("", "/") or target.path.startswith("//")
            or "\\" in link or any(c.isspace() or ord(c) < 32 for c in link)):
        raise Unavailable("invalid Stripe checkout URL")
    if (not isinstance(identifier, str) or len(identifier) > 255
            or not identifier.startswith("cs_test_" if row.test else "cs_live_")):
        raise Unavailable("invalid Stripe session identifier")
    if target.path not in (f"/c/pay/{identifier}", f"/g/pay/{identifier}"):
        raise Unavailable("conflicting Stripe session identifier")
    if not matches(row, session):
        raise Unavailable("Stripe checkout details mismatch")
    if session.get("status") != "open" or session.get("payment_status") != "unpaid":
        raise Unavailable("unexpected Stripe checkout status")
    row.stripe_session_id = identifier
    return link


def captured_intent(row, session):
    intent = session.get("payment_intent")
    if not isinstance(intent, dict):
        return None
    charge = intent.get("latest_charge")
    amount = units(row.amount, row.currency)
    identifier = intent.get("id")
    if (
        not isinstance(identifier, str) or not re.fullmatch(r"pi_[A-Za-z0-9]{1,250}", identifier)
        or intent.get("livemode") is not (not row.test) or intent.get("status") != "succeeded"
        or (intent.get("metadata") or {}).get("reference") != row.reference
        or intent.get("amount") != amount or intent.get("amount_received") != amount
        or intent.get("currency") != row.currency.lower()
        or not isinstance(charge, dict) or charge.get("payment_intent") != identifier
        or charge.get("livemode") is not (not row.test) or charge.get("paid") is not True
        or charge.get("captured") is not True or charge.get("amount_captured") != amount
        or charge.get("currency") != row.currency.lower() or charge.get("amount_refunded") != 0
        or charge.get("disputed") is not False or charge.get("refunded") is not False
    ):
        return None
    return identifier


def verify(row):
    status = row.Status
    if row.status not in (status.OPEN, status.PENDING):
        return row
    if not row.stripe_session_id:
        raise Unavailable("missing checkout session")
    try:
        session = sessions(row).retrieve(row.stripe_session_id, params={"expand": ["payment_intent.latest_charge"]})
    except stripe.StripeError as error:
        raise Unavailable(type(error).__name__) from None
    with transaction.atomic():
        current = type(row).objects.select_for_update().get(pk=row.pk)
        if (current.status not in (status.OPEN, status.PENDING)
                or current.stripe_session_id != row.stripe_session_id or current.processor != "stripe"):
            return current
        valid = session.get("id") == current.stripe_session_id and matches(current, session)
        state = (session.get("status"), session.get("payment_status"))
        if valid and state == ("open", "unpaid"):
            return current
        if valid and state == ("complete", "unpaid"):
            current.status = status.PENDING
            current.save(update_fields=["status"])
            return current
        current.checkout_url = ""
        if valid and state == ("expired", "unpaid"):
            if isinstance(current, QuotePayment):
                current.status = status.REVIEW
                current.payment_alert = "checkout_expired"
            else:
                current.status = status.EXPIRED
                if isinstance(current, DuffelFlightBooking):
                    current.passenger_data = ""
                else:
                    current.guest_data = ""
            current.save()
            return current
        intent = captured_intent(current, session) if valid and state == ("complete", "paid") else None
        if intent and not current.payment_alert:
            try:
                with transaction.atomic():
                    current.status = status.PAID
                    current.stripe_payment_intent = intent
                    current.paid_at = timezone.now()
                    current.save(update_fields=["status", "stripe_payment_intent", "paid_at", "checkout_url"])
                    if isinstance(current, QuotePayment):
                        payment_received(current)
                return current
            except IntegrityError:
                current.refresh_from_db()
        logger.warning("Stripe payment needs reconciliation for %s", current.reference)
        current.status = status.REVIEW
        current.checkout_url = ""
        current.payment_alert = current.payment_alert or "verification_mismatch"
        current.save(update_fields=["status", "checkout_url", "payment_alert"])
        return current


def reconcile(event_type, obj):
    if event_type in {"charge.refunded", "charge.dispute.created"}:
        intent = obj.get("payment_intent")
        if isinstance(intent, str) and intent.startswith("pi_"):
            for model in MODELS.values():
                model.objects.filter(processor="stripe", stripe_payment_intent=intent,
                                     test=settings.STRIPE_MODE == "test").update(payment_alert=event_type)
        return 200
    if event_type not in {"checkout.session.completed", "checkout.session.expired",
                          "checkout.session.async_payment_succeeded", "checkout.session.async_payment_failed"}:
        return 200
    reference = obj.get("client_reference_id")
    if not isinstance(reference, str) or not re.fullmatch(r"cwt[fs]?-[0-9a-f]{32}", reference):
        return 200
    prefix, pk = reference.split("-")
    model = MODELS[prefix]
    row = model.objects.filter(pk=pk, processor="stripe", test=settings.STRIPE_MODE == "test").first()
    if row is None:
        return 200
    if row.status == row.Status.PREPARING:
        return 503
    if not row.stripe_session_id or row.stripe_session_id != obj.get("id"):
        return 200
    try:
        row = verify(row)
        if row.status == row.Status.PAID and not row.payment_alert:
            if model is DuffelFlightBooking:
                from .flight_booking import _create_order

                row = _create_order(row)
            elif model is DuffelStayBooking:
                from .stays import _create_booking

                row = _create_booking(row)
    except Unavailable:
        return 503
    return 503 if row.status in (row.Status.PENDING, row.Status.OPEN) else 200


@require_GET
def device_return(request):
    response = render(request, "travel/checkout_return.html")
    response["Cache-Control"] = "no-store"
    return response


@csrf_exempt
@require_POST
def webhook(request):
    if not enabled():
        return HttpResponse(status=503)
    try:
        payload = request.body
        if len(payload) > 262144:
            return HttpResponse(status=413)
        event = stripe.Webhook.construct_event(
            payload, request.headers.get("Stripe-Signature", ""), settings.STRIPE_WEBHOOK_SECRET, tolerance=300,
        )
    except RequestDataTooBig:
        return HttpResponse(status=413)
    except (ValueError, KeyError, TypeError, AttributeError, stripe.SignatureVerificationError):
        return HttpResponse(status=400)
    if event.get("livemode") is not (settings.STRIPE_MODE == "live") or event.get("account"):
        return HttpResponse(status=400)
    obj = (event.get("data") or {}).get("object")
    if not isinstance(obj, dict):
        return HttpResponse(status=400)
    return HttpResponse(status=reconcile(event.get("type"), obj))
