import hmac
import json
import logging
import re
from datetime import timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from urllib.parse import urlencode
from uuid import UUID

from django.conf import settings
from django.core.exceptions import RequestDataTooBig
from django.db import IntegrityError, transaction
from django.http import HttpResponse, HttpResponseRedirect
from django.urls import reverse
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_POST

from . import flutterwave
from .api import Invalid, endpoint, fields
from .models import Confirmation, QuotePayment, Trip
from .security import allowance


logger = logging.getLogger(__name__)
Status = QuotePayment.Status


def installed():
    return settings.FLUTTERWAVE_ENABLED


def enabled():
    return bool(
        installed()
        and settings.FLUTTERWAVE_SECRET_KEY.startswith(("FLWSECK_TEST-", "FLWSECK-"))
        and settings.FLUTTERWAVE_WEBHOOK_SECRET
    )


def test_mode():
    return settings.FLUTTERWAVE_SECRET_KEY.startswith("FLWSECK_TEST")


def summary(payment):
    status = payment.status
    if status == Status.PREPARING and payment.started < timezone.now() - timedelta(minutes=2):
        status = Status.REVIEW
    return {"reference": payment.reference, "status": status, "paidAt": payment.paid_at,
            "test": payment.test, "available": enabled() and payment.test == test_mode()}


def quote_payment(quote):
    if not installed() or quote is None:
        return None
    return QuotePayment.objects.filter(quote=quote).first()


def add_online_payment(quote):
    if online_payment_mode(quote.currency):
        QuotePayment.objects.create(
            quote=quote, amount=quote.amount, currency=quote.currency, test=test_mode()
        )


def online_payment_mode(currency):
    if not enabled() or currency not in settings.FLUTTERWAVE_CURRENCIES:
        return None
    return "test" if test_mode() else "live"


def flight_checkout_mode(currency, duffel_test):
    return supplier_checkout_mode(currency, duffel_test)


def flight_checkout_unavailable_reason(currency, duffel_test):
    if not enabled():
        return "payments"
    if currency not in settings.FLUTTERWAVE_CURRENCIES:
        return "currency"
    if bool(duffel_test) != test_mode():
        return "mode"
    return None


def supplier_checkout_mode(currency, supplier_test):
    if flight_checkout_unavailable_reason(currency, supplier_test):
        return None
    return "test" if supplier_test else "live"


def flight_service_fee(amount, currency):
    zero_decimal = {"BIF", "CLP", "DJF", "GNF", "ISK", "JPY", "KMF", "KRW", "PYG", "RWF", "UGX", "VND", "XAF", "XOF", "XPF"}
    three_decimal = {"BHD", "IQD", "JOD", "KWD", "LYD", "OMR", "TND"}
    places = 0 if currency in zero_decimal else 3 if currency in three_decimal else 2
    quantum = Decimal("1").scaleb(-places)
    fee = (amount * settings.FLIGHT_SERVICE_FEE_PERCENT / Decimal("100")).quantize(
        quantum, rounding=ROUND_HALF_UP
    )
    if settings.FLIGHT_SERVICE_FEE_PERCENT > 0 and fee == 0:
        return quantum
    return fee


@endpoint("POST", private=True)
def begin(request, data, trip_id):
    fields(data, ["quoteId"])
    if not enabled():
        raise Invalid("Online payment is unavailable. Contact the travel desk.", 503)
    if not allowance("checkout", str(request.actor.pk), 8, 600):
        raise Invalid("Too many attempts. Try again later.", 429)
    with transaction.atomic():
        trip = Trip.objects.select_for_update().filter(pk=trip_id, owner=request.actor).first()
        if trip is None:
            raise Invalid("Request unavailable.", 404)
        quote = trip.quotes.filter(accepted__isnull=False).first()
        if quote is None or str(quote.pk) != data["quoteId"]:
            raise Invalid("Accept the current quote before paying.", 409)
        payment = QuotePayment.objects.select_for_update().filter(quote=quote).first()
        if payment is None:
            raise Invalid("Online payment is unavailable for this quote.", 409)
        if payment.test != test_mode():
            raise Invalid("Payment mode has changed. Contact the travel desk.", 409)
        if payment.status == Status.PAID:
            return {"payment": summary(payment)}
        if quote.valid_until < timezone.localdate() or Confirmation.objects.filter(trip=trip).exists():
            raise Invalid("This quote can no longer be paid online. Contact the travel desk.", 409)
        if payment.status not in (Status.READY, Status.OPEN):
            return {"payment": summary(payment)}
        if payment.currency not in settings.FLUTTERWAVE_CURRENCIES:
            raise Invalid("Online payment is unavailable in the quoted currency.", 409)
        if payment.amount != quote.amount or payment.currency != quote.currency:
            raise Invalid("The quote needs review before payment. Contact the travel desk.", 409)
        resume = payment.status == Status.OPEN
        if not resume:
            payment.status = Status.PREPARING
            payment.started = timezone.now()
            payment.save(update_fields=["status", "started"])

    if resume:
        try:
            verified(payment)
        except flutterwave.Unavailable as error:
            raise Invalid("Payment status is temporarily unavailable. Check again before paying.", 503) from error
        payment.refresh_from_db()
        response = {"payment": summary(payment)}
        if payment.status == Status.OPEN:
            response["checkoutUrl"] = payment.checkout_url
        return response

    try:
        link = flutterwave.checkout(
            payment,
            request.actor.email,
            settings.PUBLIC_ORIGIN + reverse("flutterwave-return", args=[trip.pk]),
        )
    except flutterwave.Unavailable as error:
        logger.warning("Flutterwave checkout unavailable for %s (%s)", payment.reference, error)
        QuotePayment.objects.filter(pk=payment.pk, status=Status.PREPARING).update(status=Status.REVIEW)
        payment.refresh_from_db()
        return {"payment": summary(payment)}

    QuotePayment.objects.filter(pk=payment.pk, status=Status.PREPARING).update(status=Status.OPEN, checkout_url=link)
    payment.refresh_from_db()
    result = {"payment": summary(payment)}
    if payment.status == Status.OPEN:
        result["checkoutUrl"] = payment.checkout_url
    return result


def transaction_id(value):
    candidate = str(value)
    return int(candidate) if re.fullmatch(r"[1-9][0-9]{0,17}", candidate) else None


def verified(payment, provider_id=None):
    if payment.status in (Status.READY, Status.PAID):
        return "received" if payment.status == Status.PAID else "unconfirmed"
    item = flutterwave.verify(payment.reference, provider_id)
    if item is None or item.get("tx_ref") != payment.reference:
        return "unconfirmed"
    provider_status = item.get("status")
    if provider_status == "pending":
        QuotePayment.objects.filter(pk=payment.pk, status=Status.OPEN).update(status=Status.PENDING)
        payment.refresh_from_db()
        return "received" if payment.status == Status.PAID else "pending"
    if provider_status != "successful":
        if provider_status in ("failed", "cancelled"):
            QuotePayment.objects.filter(pk=payment.pk, status=Status.PENDING).update(status=Status.OPEN)
            payment.refresh_from_db()
        return "received" if payment.status == Status.PAID else "unconfirmed"
    actual_id = transaction_id(item.get("id"))
    try:
        actual_amount = Decimal(str(item.get("amount")))
    except InvalidOperation:
        actual_amount = Decimal("NaN")
    if not (
        actual_id and (provider_id is None or actual_id == provider_id)
        and actual_amount.is_finite() and actual_amount == payment.amount
        and item.get("currency") == payment.currency
    ):
        logger.warning("Flutterwave verification mismatch for %s", payment.reference)
        QuotePayment.objects.filter(pk=payment.pk).exclude(status=Status.PAID).update(status=Status.REVIEW)
        payment.refresh_from_db()
        return "received" if payment.status == Status.PAID else "review"
    try:
        with transaction.atomic():
            QuotePayment.objects.filter(pk=payment.pk).exclude(status=Status.PAID).update(
                status=Status.PAID, provider_id=actual_id, paid_at=timezone.now(), checkout_url="",
            )
    except IntegrityError:
        logger.warning("Flutterwave transaction already recorded for %s", payment.reference)
        QuotePayment.objects.filter(pk=payment.pk).exclude(status=Status.PAID).update(status=Status.REVIEW)
    payment.refresh_from_db()
    return "received" if payment.status == Status.PAID else "review"


@endpoint("POST", private=True)
def check(request, data, trip_id):
    fields(data, ["transactionId"])
    if not enabled():
        raise Invalid("Online payment is unavailable. Contact the travel desk.", 503)
    if not allowance("payment-check", str(request.actor.pk), 12, 600):
        raise Invalid("Too many attempts. Try again later.", 429)
    payment = QuotePayment.objects.filter(
        quote__trip_id=trip_id, quote__trip__owner=request.actor, quote__accepted__isnull=False,
    ).first()
    if payment is None:
        raise Invalid("Payment unavailable.", 404)
    if payment.test != test_mode():
        raise Invalid("Payment mode has changed. Contact the travel desk.", 409)
    try:
        result = verified(payment, transaction_id(data["transactionId"]))
    except flutterwave.Unavailable as error:
        raise Invalid("Payment status is temporarily unavailable. Check again before paying.", 503) from error
    return {"payment": summary(payment), "result": result}


@require_GET
def return_to_trip(request, trip_id):
    params = {"payment": "return"}
    candidate = transaction_id(request.GET.get("transaction_id"))
    if candidate:
        params["transaction"] = candidate
    response = HttpResponseRedirect(f"{settings.PUBLIC_ORIGIN}/#trip/{trip_id}?{urlencode(params)}")
    response["Cache-Control"] = "no-store"
    return response


@csrf_exempt
@require_POST
def webhook(request):
    secret = settings.FLUTTERWAVE_WEBHOOK_SECRET
    if not enabled() or not hmac.compare_digest(request.headers.get("verif-hash", "").encode(), secret.encode()):
        return HttpResponse(status=401)
    try:
        body = request.body
        if len(body) > 65536:
            return HttpResponse(status=413)
        event = json.loads(body)
    except RequestDataTooBig:
        return HttpResponse(status=413)
    except (ValueError, UnicodeError):
        return HttpResponse(status=400)
    if not isinstance(event, dict) or event.get("event") != "charge.completed":
        return HttpResponse(status=200)
    data = event.get("data")
    if not isinstance(data, dict) or data.get("status") != "successful":
        return HttpResponse(status=200)
    ref = data.get("tx_ref")
    provider_id = transaction_id(data.get("id"))
    if not provider_id or not isinstance(ref, str):
        return HttpResponse(status=200)
    if re.fullmatch(r"cwtf-[a-f0-9]{32}", ref):
        from .flight_booking import handle_webhook

        return HttpResponse(status=handle_webhook(ref, provider_id))
    if re.fullmatch(r"cwts-[a-f0-9]{32}", ref):
        from .stays import handle_webhook

        return HttpResponse(status=handle_webhook(ref, provider_id))
    if not re.fullmatch(r"cwt-[a-f0-9]{32}", ref):
        return HttpResponse(status=200)
    payment = QuotePayment.objects.filter(pk=UUID(hex=ref[4:])).first()
    if payment is None or payment.test != test_mode():
        return HttpResponse(status=200)
    try:
        result = verified(payment, provider_id)
    except flutterwave.Unavailable:
        return HttpResponse(status=503)
    return HttpResponse(status=503 if result in ("pending", "unconfirmed") else 200)


@require_GET
def flutterwave_flight_return(request, booking_id):
    transaction_id_value = transaction_id(request.GET.get("transaction_id"))
    fragment = f"flight-booking/{booking_id}"
    if transaction_id_value:
        fragment += "?" + urlencode({"transaction": transaction_id_value})
    response = HttpResponseRedirect(f"{settings.PUBLIC_ORIGIN}/#{fragment}")
    response["Cache-Control"] = "no-store"
    return response
