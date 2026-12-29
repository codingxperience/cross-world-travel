import base64
import hashlib
import json
import logging
import re
from datetime import date, timedelta
from decimal import Decimal, InvalidOperation
from urllib.parse import urlencode
from uuid import UUID

import requests
from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.http import HttpResponse, HttpResponseRedirect
from django.utils import timezone
from django.views.decorators.http import require_GET

from . import flutterwave, stripe_checkout
from .api import Invalid, email_address, endpoint, fields, text
from .itinerary import flight_segments
from .models import Confirmation, DuffelFlightBooking, Message, Trip
from .traveller_mail import notify
from .trip_records import verified_booking
from .payments import current_mode, enabled, open_checkout, supplier_matches, flight_checkout_mode, flight_service_fee, transaction_id
from .search import duffel_enabled, flight_search
from .security import allowance

logger = logging.getLogger(__name__)
Status = DuffelFlightBooking.Status


def _cipher():
    key = base64.urlsafe_b64encode(hashlib.sha256(settings.SECRET_KEY.encode()).digest())
    return Fernet(key)


def _encrypt(value):
    return _cipher().encrypt(json.dumps(value, separators=(",", ":")).encode()).decode()


def _decrypt(value):
    try:
        return json.loads(_cipher().decrypt(value.encode()).decode())
    except (InvalidToken, ValueError, UnicodeError) as error:
        raise ValueError("passenger data unavailable") from error


def _decimal(value):
    if not isinstance(value, (str, int)) or isinstance(value, bool):
        raise Invalid("This fare is no longer available. Search again.", 409)
    raw = str(value)
    if not re.fullmatch(r"(?:0|[1-9][0-9]{0,9})(?:\.[0-9]{1,4})?", raw):
        raise Invalid("This fare is no longer available. Search again.", 409)
    try:
        amount = Decimal(raw)
    except InvalidOperation:
        raise Invalid("This fare is no longer available. Search again.", 409) from None
    if not amount.is_finite() or amount <= 0:
        raise Invalid("This fare is no longer available. Search again.", 409)
    return amount


def _log_order_error(response):
    # Only log provider error codes and field names. Descriptions may include
    # contact or passport details, which must never appear in application logs.
    try:
        details = response.json()["errors"][0]
        code = details.get("code")
        field = (details.get("source") or {}).get("pointer")
    except (ValueError, KeyError, IndexError, AttributeError, TypeError):
        code = field = None
    logger.warning(
        "Duffel order rejected: HTTP %s, code=%s, field=%s",
        response.status_code,
        code if isinstance(code, str) and re.fullmatch(r"[a-z_]{1,64}", code) else "unknown",
        field if isinstance(field, str) and re.fullmatch(r"(?:/(?:[a-z_]+|[0-9]{1,2})){1,8}", field) else "unknown",
    )


def _duffel(method, path, payload=None):
    try:
        timeout = (10, 130) if method == "POST" and path == "/air/orders" else (4, 20)
        response = requests.request(
            method,
            "https://api.duffel.com" + path,
            headers={
                "Authorization": f"Bearer {settings.DUFFEL_ACCESS_TOKEN}",
                "Duffel-Version": "v2",
                "Accept": "application/json",
                "Content-Type": "application/json",
            },
            json=payload,
            timeout=timeout,
        )
        if path == "/air/orders" and not response.ok:
            _log_order_error(response)
        response.raise_for_status()
        data = response.json().get("data")
    except (requests.RequestException, ValueError, AttributeError) as error:
        raise RuntimeError("duffel_unavailable") from error
    if not isinstance(data, dict):
        raise RuntimeError("duffel_unavailable")
    return data


def _offer(offer_id):
    if not re.fullmatch(r"off_[A-Za-z0-9_-]{5,60}", offer_id):
        raise Invalid("Choose a flight from the results and try again.")
    try:
        data = _duffel("GET", f"/air/offers/{offer_id}")
    except RuntimeError as error:
        raise Invalid("This fare could not be refreshed. Search again.", 503) from error
    if data.get("id") != offer_id:
        raise Invalid("This fare is no longer available. Search again.", 409)
    return data


def _age(born, on_day):
    return on_day.year - born.year - ((on_day.month, on_day.day) < (born.month, born.day))


def _person(value, expected, travel_day, last_flight_day, contact_phone, identity_required):
    if not isinstance(value, dict):
        raise Invalid("Enter each traveller’s details.")
    required = {"id", "title", "givenName", "familyName", "birthDate", "gender", "email"}
    optional = {"passportNumber", "passportExpiry", "passportCountry"}
    if not required <= set(value) <= required | optional:
        raise Invalid("Check the traveller details and try again.")
    if value.get("id") != expected.get("id"):
        raise Invalid("The flight passenger list changed. Search again.", 409)
    title = value.get("title")
    gender = value.get("gender")
    if title not in ("mr", "mrs", "ms", "miss") or gender not in ("m", "f"):
        raise Invalid("Choose the traveller’s title and gender.")
    given = text(value.get("givenName"), 1, 50)
    family = text(value.get("familyName"), 1, 50)
    name_pattern = re.compile(r"^[A-Za-zÀ-ž][A-Za-zÀ-ž '\-]{0,49}$")
    if not name_pattern.fullmatch(given) or not name_pattern.fullmatch(family):
        raise Invalid("Use letters as printed on the traveller’s passport.")
    try:
        born = date.fromisoformat(value.get("birthDate", ""))
    except (TypeError, ValueError):
        raise Invalid("Enter a valid date of birth.") from None
    age = _age(born, travel_day)
    if born > travel_day or age < 0 or age > 120:
        raise Invalid("Enter a valid date of birth.")
    expected_age = expected.get("age")
    if expected_age is None:
        if age < 18:
            raise Invalid("This flight search requires an adult traveller aged 18 or over.")
    elif age != expected_age:
        raise Invalid("The date of birth must match the age used to search for this flight.")
    try:
        email = email_address(value.get("email"))
    except Invalid:
        raise Invalid("Enter a valid email address for each traveller.") from None

    has_any_passport_field = any(value.get(key) for key in (
        "passportNumber", "passportExpiry", "passportCountry"
    ))
    passport = None
    if identity_required or has_any_passport_field:
        number = value.get("passportNumber", "")
        expiry_raw = value.get("passportExpiry", "")
        issuing = value.get("passportCountry", "")
        if not isinstance(number, str) or not re.fullmatch(r"[A-Za-z0-9]{5,20}", number):
            raise Invalid("Enter the passport number as printed.")
        try:
            expiry = date.fromisoformat(expiry_raw)
        except (TypeError, ValueError):
            raise Invalid("Enter the passport expiry date.") from None
        if expiry <= last_flight_day or not re.fullmatch(r"[A-Z]{2}", issuing):
            raise Invalid("Check the passport expiry and issuing country.")
        passport = {
            "unique_identifier": number.upper(),
            "type": "passport",
            "issuing_country_code": issuing,
            "expires_on": expiry.isoformat(),
        }
    elif has_any_passport_field:
        raise Invalid("Complete all passport details or leave them blank.")

    passenger = {
        "id": expected["id"],
        "title": title,
        "given_name": given,
        "family_name": family,
        "born_on": born.isoformat(),
        "gender": gender,
        "email": email,
        "phone_number": contact_phone,
    }
    if passport:
        passenger["identity_documents"] = [passport]
    return passenger, age


def _validate_booking(data, offer):
    journey = data.get("journey")
    journey = flight_search(journey)
    submitted_amount = _decimal(data.get("amount"))
    currency = data.get("currency")
    if not isinstance(currency, str) or not re.fullmatch(r"[A-Z]{3}", currency):
        raise Invalid("This fare currency is not available.", 409)
    try:
        supplier_amount = _decimal(offer.get("total_amount"))
    except Invalid:
        raise Invalid("This fare is no longer available. Search again.", 409) from None
    if offer.get("total_currency") != currency:
        raise Invalid("The fare changed. Search again to see the current price.", 409)
    service_fee = flight_service_fee(supplier_amount, currency)
    if supplier_amount + service_fee != submitted_amount:
        raise Invalid("The fare or service fee changed. Review the current total and try again.", 409)
    if not flight_checkout_mode(currency, settings.DUFFEL_ACCESS_TOKEN.startswith("duffel_test_")):
        raise Invalid("Online flight checkout is unavailable for this fare.", 409)

    submitted_passengers = data.get("passengers")
    offer_passengers = offer.get("passengers")
    total_passengers = journey["adults"] + journey["children"] + journey["infants"]
    if (
        not isinstance(submitted_passengers, list)
        or len(submitted_passengers) != total_passengers
        or not isinstance(offer_passengers, list)
        or len(offer_passengers) != total_passengers
    ):
        raise Invalid("The passenger count does not match the selected fare.", 409)

    if not isinstance(data.get("phone"), str) or not re.fullmatch(r"\+[1-9][0-9]{6,14}", data["phone"]):
        raise Invalid("Enter a valid mobile number with its country calling code.")
    try:
        client_id = UUID(str(data.get("clientId")))
    except (TypeError, ValueError):
        raise Invalid("Please refresh the booking and try again.") from None
    if data.get("consent") is not True:
        raise Invalid("Confirm the booking and data-sharing terms to continue.")

    expected_ages = (
        [None] * journey["adults"]
        + journey["childAges"]
        + journey["infantAges"]
    )
    expected = []
    seen = set()
    for index, offered in enumerate(offer_passengers):
        if not isinstance(offered, dict):
            raise Invalid("The flight passenger list is incomplete. Search again.", 409)
        pid = offered.get("id")
        if not isinstance(pid, str) or not re.fullmatch(r"pas_[A-Za-z0-9_-]{5,60}", pid) or pid in seen:
            raise Invalid("The flight passenger list is incomplete. Search again.", 409)
        seen.add(pid)
        age = offered.get("age")
        searched_age = expected_ages[index]
        if searched_age is not None and age != searched_age:
            raise Invalid("The passenger ages no longer match this fare. Search again.", 409)
        if searched_age is None and age is not None and (type(age) is not int or age < 18):
            raise Invalid("The passenger ages no longer match this fare. Search again.", 409)
        expected.append({"id": pid, "age": searched_age})

    if len({p.get("id") for p in submitted_passengers if isinstance(p, dict)}) != total_passengers:
        raise Invalid("Enter the details for every traveller.")
    by_id = {p.get("id"): p for p in submitted_passengers if isinstance(p, dict)}
    identity_required = offer.get("passenger_identity_documents_required") is True
    private_passengers = []
    adults = []
    infants = []
    for index, person in enumerate(expected):
        passenger, age = _person(
            by_id.get(person["id"]), person,
            date.fromisoformat(journey["legs"][0]["date"]),
            date.fromisoformat(journey["legs"][-1]["date"]),
            data["phone"], identity_required,
        )
        if index < journey["adults"]:
            adults.append(passenger)
        elif index >= journey["adults"] + journey["children"]:
            if _age(date.fromisoformat(passenger["born_on"]), date.fromisoformat(journey["legs"][-1]["date"])) > 1:
                raise Invalid("An infant must be under two on the date of the last flight.")
            infants.append(passenger)
        private_passengers.append(passenger)
    if len(infants) > len(adults):
        raise Invalid("Each infant must travel with a separate adult.")
    for index, infant in enumerate(infants):
        adults[index]["infant_passenger_id"] = infant["id"]

    offer_legs = offer.get("slices")
    if not isinstance(offer_legs, list) or len(offer_legs) != len(journey["legs"]):
        raise Invalid("This flight no longer matches your search. Search again.", 409)
    for requested, actual in zip(journey["legs"], offer_legs):
        origin = actual.get("origin") or {}
        destination = actual.get("destination") or {}
        segments = actual.get("segments") or []
        if not segments or (
            origin.get("iata_code"), destination.get("iata_code"),
        ) != (requested["from"], requested["to"]):
            raise Invalid("This flight no longer matches your search. Search again.", 409)
        first_departure = segments[0].get("departing_at", "")
        if not isinstance(first_departure, str) or not first_departure.startswith(requested["date"]):
            raise Invalid("This flight no longer matches your search. Search again.", 409)

    return journey, client_id, submitted_amount, supplier_amount, service_fee, currency, private_passengers, identity_required


def _trip_defaults(booking):
    first = booking.journey["legs"][0]
    last = booking.journey["legs"][-1]
    route = f"{first['from']} → {last['to']}"
    return {
        "service": "flight",
        "destination": route,
        "departure": date.fromisoformat(first["date"]),
        "travellers": booking.journey["adults"] + booking.journey["children"] + booking.journey["infants"],
        "phone": booking.phone,
        "preferred_currency": booking.currency,
        "flight_search": booking.journey,
    }


def _trip_for(booking):
    if booking.trip_id:
        return booking.trip
    if booking.owner_id is None:
        raise RuntimeError("booking_owner_missing")
    trip, _ = Trip.objects.get_or_create(
        owner_id=booking.owner_id,
        client_id=booking.pk,
        defaults=_trip_defaults(booking),
    )
    expected = _trip_defaults(booking)
    if any(getattr(trip, key) != value for key, value in expected.items()):
        raise RuntimeError("booking_trip_collision")
    DuffelFlightBooking.objects.filter(pk=booking.pk, trip__isnull=True).update(trip=trip)
    booking.trip = trip
    return trip


def _public(booking):
    status = booking.status
    messages = {
        Status.READY: "Ready to continue to secure checkout.",
        Status.PREPARING: "Preparing secure checkout.",
        Status.OPEN: "Finish payment in the secure checkout window.",
        Status.PENDING: "Payment is still being confirmed.",
        Status.PAID: "Payment received. Confirming your airline booking.",
        Status.BOOKING: "Payment received. Confirming your airline booking.",
        Status.BOOKED: "Your airline booking is confirmed.",
        Status.REVIEW: "Payment may have been received, but the airline booking needs staff review. Please do not pay again.",
        Status.EXPIRED: (
            "We couldn't open secure checkout. Search again for the current fare."
            if booking.failure_reason == "checkout_unavailable"
            else "This checkout expired. Search again for the current fare."
        ),
    }
    return {
        "id": str(booking.pk),
        "status": status,
        "amount": str(booking.amount),
        "supplierAmount": str(booking.supplier_amount),
        "serviceFee": str(booking.service_fee),
        "currency": booking.currency,
        "test": booking.test,
        "message": messages.get(status, "Booking status unavailable."),
        "documentAvailable": verified_booking(booking),
        "bookingReference": booking.booking_reference or None,
        "supplier": booking.supplier or None,
        "itinerary": booking.itinerary or None,
        "segments": flight_segments(booking.itinerary) if status == Status.BOOKED else [],
        "tripId": str(booking.trip_id) if booking.trip_id else None,
        "processor": booking.processor,
        "checkoutUrl": booking.checkout_url if (
            booking.status == Status.OPEN and booking.processor == settings.PAYMENT_PROVIDER
            and supplier_matches(booking) and not booking.payment_alert
        ) else None,
    }


@endpoint("POST", private=True)
def start(request, data):
    fields(data, ["clientId", "offerId", "amount", "currency", "journey", "passengers", "phone", "contactEmail", "consent"])
    if not duffel_enabled() or not enabled():
        raise Invalid("Online flight booking is unavailable. Contact the travel desk.", 503)
    if not allowance("flight-booking", str(request.actor.pk), 6, 600):
        raise Invalid("Too many booking attempts. Try again later.", 429)
    offer_id = data.get("offerId")
    if not isinstance(offer_id, str):
        raise Invalid("Choose a flight from the results and try again.")
    contact_email = email_address(data.get("contactEmail"))
    offer = _offer(offer_id)
    journey, client_id, amount, supplier_amount, service_fee, currency, passengers, _ = _validate_booking(data, offer)
    duffel_test = settings.DUFFEL_ACCESS_TOKEN.startswith("duffel_test_")
    if flight_checkout_mode(currency, duffel_test) is None:
        raise Invalid("Online flight checkout is unavailable for this fare.", 409)

    with transaction.atomic():
        # Serialise concurrent first submissions even before a booking row exists.
        get_user_model().objects.select_for_update().only("pk").get(pk=request.actor.pk)
        existing = DuffelFlightBooking.objects.select_for_update().filter(
            owner=request.actor, client_id=client_id
        ).first()
        if existing:
            if (
                existing.offer_id != offer_id or existing.amount != amount
                or existing.phone != data["phone"] or existing.journey != journey
                or existing.supplier_amount != supplier_amount or existing.currency != currency
            ):
                raise Invalid("This booking attempt has changed. Start again from the flight results.", 409)
            if existing.status == Status.OPEN:
                try:
                    original = _decrypt(existing.passenger_data)
                except ValueError:
                    original = None
                if original != {"passengers": passengers}:
                    raise Invalid("The passenger details have changed. Check the original payment first.", 409)
            result = _public(existing)
            return {"booking": result}
        booking = DuffelFlightBooking.objects.create(
            owner=request.actor,
            client_id=client_id,
            offer_id=offer_id,
            amount=amount,
            supplier_amount=supplier_amount,
            service_fee=service_fee,
            currency=currency,
            phone=data["phone"],
            passenger_data=_encrypt({"passengers": passengers}),
            journey=journey,
            test=duffel_test,
            processor=settings.PAYMENT_PROVIDER,
            status=Status.PREPARING,
            started=timezone.now(),
        )

    try:
        checkout_url = open_checkout(
            booking,
            contact_email,
            "flight-return", booking.pk,
            native=request.native,
            description="Cross World Travel flight",
        )
    except (flutterwave.Unavailable, stripe_checkout.Unavailable) as error:
        logger.warning("Hosted flight checkout unavailable for %s (%s)", booking.reference, error)
        DuffelFlightBooking.objects.filter(pk=booking.pk, status=Status.PREPARING).update(
            status=Status.EXPIRED, passenger_data="", failure_reason="checkout_unavailable"
        )
        booking.refresh_from_db()
        return {"booking": _public(booking)}
    DuffelFlightBooking.objects.filter(pk=booking.pk, status=Status.PREPARING).update(
        status=Status.OPEN, checkout_url=checkout_url, stripe_session_id=booking.stripe_session_id
    )
    booking.refresh_from_db()
    return {"booking": _public(booking)}


def _review(booking, reason):
    DuffelFlightBooking.objects.filter(pk=booking.pk).exclude(status=Status.BOOKED).update(
        status=Status.REVIEW, failure_reason=reason, checkout_url=""
    )
    booking.refresh_from_db()
    notify_reasons = {
        "payment_mismatch", "duplicate_provider_transaction", "payment_mode_changed",
        "fare_changed_after_payment", "passenger_data_unavailable",
        "supplier_confirmation_missing", "supplier_order_uncertain", "duffel_unavailable",
    }
    if reason in notify_reasons and booking.owner_id and not booking.trip_id:
        try:
            _trip_for(booking)
            booking.refresh_from_db()
        except RuntimeError:
            pass
    if booking.trip_id:
        trip = booking.trip
        body = "A flight payment or airline order needs reconciliation. Do not ask the traveller to pay again until the payment and supplier order have been checked."
        if not Message.objects.filter(trip=trip, staff=True, body=body).exists():
            note = Message.objects.create(trip=trip, body=body, staff=True)
            from .trips import notify_staff

            notify_staff(note)
    return booking


def _create_order(booking):
    with transaction.atomic():
        locked = DuffelFlightBooking.objects.select_for_update().get(pk=booking.pk)
        if locked.status in (Status.BOOKED, Status.REVIEW, Status.BOOKING):
            return locked
        if locked.status != Status.PAID:
            return locked
        if locked.payment_alert or not supplier_matches(locked):
            return _review(locked, "payment_mode_changed")
        locked.status = Status.BOOKING
        locked.booking_started = timezone.now()
        locked.checkout_url = ""
        locked.save(update_fields=["status", "booking_started", "checkout_url"])
        try:
            _trip_for(locked)
        except RuntimeError:
            locked.status = Status.REVIEW
            locked.failure_reason = "booking_owner_missing"
            locked.save(update_fields=["status", "failure_reason"])
            return locked

    try:
        offer = _offer(locked.offer_id)
        latest_amount = _decimal(offer.get("total_amount"))
        if latest_amount != locked.supplier_amount or offer.get("total_currency") != locked.currency:
            return _review(locked, "fare_changed_after_payment")
        private = _decrypt(locked.passenger_data)
        passenger_rows = private.get("passengers")
        if not isinstance(passenger_rows, list) or len(passenger_rows) != locked.journey["adults"] + locked.journey["children"] + locked.journey["infants"]:
            return _review(locked, "passenger_data_unavailable")
        payload = {
            "data": {
                "type": "instant",
                "selected_offers": [locked.offer_id],
                # Keep the refreshed offer's exact precision after comparing
                # against the stored Decimal. Never include our fee in this debit.
                "payments": [{"type": "balance", "currency": locked.currency, "amount": str(latest_amount)}],
                "passengers": passenger_rows,
                "metadata": {"crossworld_reference": locked.reference},
            }
        }
        order = _duffel("POST", "/air/orders", payload)
        order_id = order.get("id")
        if not isinstance(order_id, str) or not re.fullmatch(r"ord_[A-Za-z0-9_-]{5,60}", order_id):
            return _review(locked, "supplier_confirmation_missing")
        reference = order.get("booking_reference")
        if not isinstance(reference, str):
            reference = ""
        owner = order.get("owner") or {}
        supplier = owner.get("name", "Airline") if isinstance(owner, dict) else "Airline"
        slices = order.get("slices") or []
        itinerary_lines = []
        for slice_item in slices:
            if not isinstance(slice_item, dict):
                continue
            for segment in slice_item.get("segments") or []:
                if not isinstance(segment, dict):
                    continue
                origin = segment.get("origin") or {}
                destination = segment.get("destination") or {}
                carrier = segment.get("operating_carrier") or segment.get("marketing_carrier") or {}
                route = " → ".join(filter(None, [
                    origin.get("iata_code") if isinstance(origin, dict) else None,
                    destination.get("iata_code") if isinstance(destination, dict) else None,
                ]))
                flight = segment.get("marketing_carrier_flight_number")
                name = carrier.get("name") if isinstance(carrier, dict) else None
                schedule = " / ".join(value.replace("T", " ") for value in
                                      (segment.get("departing_at"), segment.get("arriving_at"))
                                      if isinstance(value, str))
                itinerary_lines.append(" · ".join(filter(None, [route, name, flight, schedule])))
        itinerary = "\n".join(itinerary_lines)[:4000] or f"{locked.journey['legs'][0]['from']} → {locked.journey['legs'][-1]['to']}"
        with transaction.atomic():
            row = DuffelFlightBooking.objects.select_for_update().get(pk=locked.pk)
            if row.status != Status.BOOKING:
                return row
            trip = _trip_for(row)
            row.duffel_order_id = order_id
            row.booking_reference = reference[:32]
            row.supplier = str(supplier)[:120]
            row.itinerary = itinerary
            row.status = Status.BOOKED
            row.booked_at = timezone.now()
            row.passenger_data = ""
            row.save(update_fields=[
                "duffel_order_id", "booking_reference", "supplier", "itinerary", "status",
                "booked_at", "passenger_data",
            ])
            _, created = Confirmation.objects.update_or_create(
                trip=trip,
                defaults={"supplier": row.supplier, "reference": reference or order_id, "itinerary": itinerary},
            )
            if created:
                notify(trip, "booked", test=row.test)
            return row
    except (RuntimeError, ValueError, Invalid) as error:
        reason = str(error) if str(error) in {
            "duffel_unavailable", "passenger_data_unavailable"
        } else "supplier_order_uncertain"
        logger.warning("Duffel flight order requires review for %s (%s)", locked.reference, reason)
        return _review(locked, reason)


def _verified(booking, provider_id=None):
    if booking.status in (Status.BOOKED, Status.REVIEW):
        return booking
    if booking.processor == "stripe":
        booking = stripe_checkout.verify(booking)
        if booking.status != Status.PAID:
            return booking
    if booking.status == Status.PAID:
        return _create_order(booking)
    if booking.status not in (Status.OPEN, Status.PENDING):
        return booking
    try:
        item = flutterwave.verify(booking.reference, provider_id)
    except (flutterwave.Unavailable, stripe_checkout.Unavailable):
        raise
    if item is None or item.get("tx_ref") != booking.reference:
        return booking
    provider_status = item.get("status")
    if provider_status == "pending":
        DuffelFlightBooking.objects.filter(pk=booking.pk, status=Status.OPEN).update(status=Status.PENDING)
        booking.refresh_from_db()
        return booking
    if provider_status != "successful":
        if provider_status in ("failed", "cancelled"):
            DuffelFlightBooking.objects.filter(pk=booking.pk, status=Status.PENDING).update(status=Status.OPEN)
            booking.refresh_from_db()
        return booking
    actual_id = transaction_id(item.get("id"))
    try:
        actual_amount = Decimal(str(item.get("amount")))
    except InvalidOperation:
        actual_amount = Decimal("NaN")
    if not (
        actual_id and (provider_id is None or actual_id == provider_id)
        and actual_amount.is_finite() and actual_amount == booking.amount
        and item.get("currency") == booking.currency
    ):
        logger.warning("Flutterwave flight payment mismatch for %s", booking.reference)
        return _review(booking, "payment_mismatch")
    try:
        with transaction.atomic():
            row = DuffelFlightBooking.objects.select_for_update().get(pk=booking.pk)
            if row.status in (Status.BOOKED, Status.REVIEW, Status.BOOKING):
                return row
            if row.status not in (Status.OPEN, Status.PENDING):
                return row
            if row.processor != "flutterwave" or not current_mode(row):
                return _review(row, "payment_mode_changed")
            row.status = Status.PAID
            row.provider_id = actual_id
            row.paid_at = timezone.now()
            row.checkout_url = ""
            row.save(update_fields=["status", "provider_id", "paid_at", "checkout_url"])
    except IntegrityError:
        logger.warning("Flutterwave transaction already recorded for %s", booking.reference)
        return _review(booking, "duplicate_provider_transaction")
    row.refresh_from_db()
    return _create_order(row)


@endpoint("POST", private=True)
def check(request, data, booking_id):
    fields(data, ["transactionId"])
    if not allowance("flight-booking-check", str(request.actor.pk), 20, 600):
        raise Invalid("Too many status checks. Try again later.", 429)
    booking = DuffelFlightBooking.objects.filter(pk=booking_id, owner=request.actor).first()
    if booking is None:
        raise Invalid("Booking unavailable.", 404)
    if not supplier_matches(booking):
        if booking.status in (Status.OPEN, Status.PENDING, Status.PAID):
            booking = _review(booking, "payment_mode_changed")
        return {"booking": _public(booking)}
    if (
        booking.status == Status.BOOKING
        and booking.booking_started
        and booking.booking_started < timezone.now() - timedelta(minutes=2)
    ):
        booking = _review(booking, "supplier_order_uncertain")
    transaction_value = data.get("transactionId")
    if transaction_value not in (None, "") and transaction_id(transaction_value) is None:
        raise Invalid("Payment status unavailable. Check again before paying.", 400)
    try:
        booking = _verified(booking, transaction_id(transaction_value) if transaction_value else None)
    except (flutterwave.Unavailable, stripe_checkout.Unavailable) as error:
        raise Invalid("Payment status is temporarily unavailable. Check again before paying.", 503) from error
    return {"booking": _public(booking)}


def handle_webhook(reference, provider_id):
    try:
        booking = DuffelFlightBooking.objects.filter(pk=UUID(hex=reference[5:])).first()
    except (ValueError, TypeError):
        return 200
    if booking is None or booking.processor != "flutterwave" or not current_mode(booking):
        return 200
    try:
        booking = _verified(booking, provider_id)
    except (flutterwave.Unavailable, stripe_checkout.Unavailable):
        return 503
    return 503 if booking.status == Status.PENDING else 200


@require_GET
def return_to_booking(request, booking_id):
    params = {"payment": "return"}
    candidate = transaction_id(request.GET.get("transaction_id"))
    if candidate:
        params["transaction"] = candidate
    response = HttpResponseRedirect(
        f"{settings.PUBLIC_ORIGIN}/#flight-booking/{booking_id}?{urlencode(params)}"
    )
    response["Cache-Control"] = "no-store"
    return response
