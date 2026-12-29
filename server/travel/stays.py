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
from .models import Confirmation, DuffelStayBooking, Message, Trip
from .traveller_mail import notify
from .trip_records import verified_booking
from .payments import current_mode, enabled, open_checkout, supplier_matches, supplier_checkout_mode, transaction_id
from .search import duffel_enabled
from .security import allowance, remote

logger = logging.getLogger(__name__)
Status = DuffelStayBooking.Status
ID_PATTERNS = {
    "search": re.compile(r"srr_[A-Za-z0-9_-]{5,60}"),
    "rate": re.compile(r"rat_[A-Za-z0-9_-]{5,60}"),
    "quote": re.compile(r"quo_[A-Za-z0-9_-]{5,60}"),
    "booking": re.compile(r"bok_[A-Za-z0-9_-]{5,60}"),
    "accommodation": re.compile(r"acc_[A-Za-z0-9_-]{5,60}"),
}


STAY_TYPES = ["hotel", "apartment", "hostel", "resort"]


def _cipher():
    key = base64.urlsafe_b64encode(hashlib.sha256(settings.SECRET_KEY.encode()).digest())
    return Fernet(key)


def _encrypt(value):
    return _cipher().encrypt(json.dumps(value, separators=(",", ":")).encode()).decode()


def _decrypt(value):
    try:
        return json.loads(_cipher().decrypt(value.encode()).decode())
    except (InvalidToken, ValueError, UnicodeError) as error:
        raise ValueError("guest_data_unavailable") from error


def _duffel(method, path, payload=None, *, client_ip=None, user_agent=None):
    headers = {
        "Authorization": f"Bearer {settings.DUFFEL_ACCESS_TOKEN}",
        "Duffel-Version": "v2",
        "Accept": "application/json",
        "Content-Type": "application/json",
    }
    if client_ip and client_ip != "unknown":
        headers["x-duffel-device-ip"] = client_ip
    if user_agent:
        headers["x-duffel-device-user-agent"] = user_agent[:500]
    try:
        response = requests.request(
            method,
            "https://api.duffel.com" + path,
            headers=headers,
            json=payload,
            timeout=(4, 30) if method == "POST" and path == "/stays/bookings" else (4, 20),
        )
        response.raise_for_status()
        data = response.json().get("data")
    except (requests.RequestException, ValueError, AttributeError) as error:
        raise RuntimeError("duffel_unavailable") from error
    if not isinstance(data, (dict, list)):
        raise RuntimeError("duffel_unavailable")
    return data


def _available():
    return duffel_enabled()


def _date(value, *, earliest=None, latest=None):
    try:
        day = date.fromisoformat(value)
    except (TypeError, ValueError):
        raise Invalid("Choose valid check-in and check-out dates.") from None
    if (earliest and day < earliest) or (latest and day > latest):
        raise Invalid("Choose dates within Duffel’s booking window.")
    return day


def _search_dates(check_in, check_out):
    today = timezone.localdate()
    start = _date(check_in, earliest=today, latest=today + timedelta(days=330))
    end = _date(check_out, earliest=today + timedelta(days=1), latest=today + timedelta(days=429))
    if end <= start or (end - start).days > 99:
        raise Invalid("Choose a valid stay of 1 to 99 nights.")
    return start, end


def _group(adults, rooms):
    if type(adults) is not int or not 1 <= adults <= 9:
        raise Invalid("Choose between 1 and 9 adult guests.")
    if type(rooms) is not int or not 1 <= rooms <= min(9, adults):
        raise Invalid("Choose a valid room count for your guests.")


def _coordinates(value):
    if not isinstance(value, dict) or set(value) != {"latitude", "longitude"}:
        raise Invalid("Choose a destination from the hotel suggestions.")
    latitude, longitude = value["latitude"], value["longitude"]
    if (
        isinstance(latitude, bool) or not isinstance(latitude, (float, int))
        or isinstance(longitude, bool) or not isinstance(longitude, (float, int))
        or not -90 <= latitude <= 90 or not -180 <= longitude <= 180
    ):
        raise Invalid("Choose a destination from the hotel suggestions.")
    return {"latitude": round(float(latitude), 6), "longitude": round(float(longitude), 6)}


def _enabled_or_error():
    if not _available():
        raise Invalid(
            "Live availability is not connected yet. Ask the travel desk to check these dates.",
            503,
        )


def _duffel_error(error, message):
    logger.warning("Duffel Stays request unavailable (%s)", str(error))
    raise Invalid(message, 503) from error


def _safe_amount(value, *, required=True):
    if value is None and not required:
        return None
    if not isinstance(value, (str, int)) or isinstance(value, bool):
        raise Invalid("This hotel rate is no longer available. Search again.", 409)
    raw = str(value)
    if not re.fullmatch(r"(?:0|[1-9][0-9]{0,9})(?:\.[0-9]{1,4})?", raw):
        raise Invalid("This hotel rate is no longer available. Search again.", 409)
    try:
        amount = Decimal(raw)
    except InvalidOperation:
        raise Invalid("This hotel rate is no longer available. Search again.", 409) from None
    if not amount.is_finite() or (required and amount <= 0) or (not required and amount < 0):
        raise Invalid("This hotel rate is no longer available. Search again.", 409)
    return amount


def _currency(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Z]{3}", value):
        raise Invalid("This hotel rate currency is unavailable.", 409)
    return value


def _balance_payable(rate):
    methods = rate.get("available_payment_methods")
    return (
        isinstance(methods, list)
        and any(("balance" in method) if isinstance(method, list) else method == "balance" for method in methods)
    ) or rate.get("payment_method") == "balance"


def _accommodation_data(item):
    accommodation = item.get("accommodation") or {}
    if not isinstance(accommodation, dict):
        return None
    location = accommodation.get("location") or {}
    address = location.get("address") or {}
    photos = accommodation.get("photos") or []
    image = ""
    if isinstance(photos, list) and photos and isinstance(photos[0], dict):
        candidate = photos[0].get("url", "")
        if isinstance(candidate, str) and candidate.startswith("https://") and len(candidate) <= 1000:
            image = candidate
    coordinates = location.get("geographic_coordinates") or {}
    return {
        "id": item.get("id"),
        "accommodationId": accommodation.get("id"),
        "name": str(accommodation.get("name") or "Hotel")[:180],
        "type": accommodation.get("type"),
        "city": str(address.get("city_name") or "")[:100],
        "country": str(address.get("country_code") or "")[:2],
        "address": str(address.get("line_one") or "")[:180],
        "description": str(accommodation.get("description") or "")[:1000],
        "image": image,
        "rating": accommodation.get("review_score"),
        "reviewCount": accommodation.get("review_count"),
        "amount": item.get("cheapest_rate_total_amount"),
        "currency": item.get("cheapest_rate_currency"),
        "dueAtAccommodationAmount": item.get("cheapest_rate_due_at_accommodation_amount"),
        "dueAtAccommodationCurrency": item.get("cheapest_rate_due_at_accommodation_currency"),
        "latitude": coordinates.get("latitude"),
        "longitude": coordinates.get("longitude"),
    }


@endpoint("POST")
def suggestions(request, data):
    fields(data, ["query"])
    query = text(data.get("query"), 3, 100)
    if not _available():
        return {"suggestions": [], "available": False}
    if not allowance("stay-suggestions", remote(request), 20, 60):
        raise Invalid("Too many destination searches. Try again shortly.", 429)
    try:
        rows = _duffel("POST", "/stays/accommodation/suggestions", {"data": {
            "query": query,
            "accommodation_type_includes": STAY_TYPES,
        }})
    except RuntimeError as error:
        _duffel_error(error, "Hotel suggestions are temporarily unavailable. Try again shortly.")
    result = []
    for row in rows[:12] if isinstance(rows, list) else []:
        if not isinstance(row, dict) or row.get("accommodation_type") not in STAY_TYPES:
            continue
        location = row.get("accommodation_location") or {}
        coordinates = location.get("geographic_coordinates") or {}
        address = location.get("address") or {}
        lat, lng = coordinates.get("latitude"), coordinates.get("longitude")
        if (
            isinstance(lat, bool) or not isinstance(lat, (int, float)) or not -90 <= lat <= 90
            or isinstance(lng, bool) or not isinstance(lng, (int, float)) or not -180 <= lng <= 180
        ):
            continue
        accommodation_id = row.get("accommodation_id")
        if not isinstance(accommodation_id, str) or not ID_PATTERNS["accommodation"].fullmatch(accommodation_id):
            continue
        name = str(row.get("accommodation_name") or "Hotel")[:180]
        city = str(address.get("city_name") or "")[:100]
        country = str(address.get("country_code") or "")[:2]
        result.append({
            "id": accommodation_id,
            "name": name,
            "city": city,
            "country": country,
            "latitude": round(float(lat), 6),
            "longitude": round(float(lng), 6),
        })
    return {"suggestions": result, "available": True}


@endpoint("POST")
def search(request, data):
    fields(data, ["destination", "location", "checkIn", "checkOut", "adults", "rooms"])
    _enabled_or_error()
    if not allowance("stay-search", remote(request), 20, 60):
        raise Invalid("Too many hotel searches. Try again shortly.", 429)
    destination = text(data.get("destination"), 1, 100)
    coordinates = _coordinates(data.get("location"))
    start, end = _search_dates(data.get("checkIn"), data.get("checkOut"))
    adults, rooms = data.get("adults"), data.get("rooms")
    _group(adults, rooms)
    payload = {"data": {
        "accommodation_type_includes": STAY_TYPES,
        "check_in_date": start.isoformat(),
        "check_out_date": end.isoformat(),
        "guests": [{"type": "adult"}] * adults,
        "instant_payment": True,
        "location": {"geographic_coordinates": coordinates, "radius": 15},
        "mobile": bool(getattr(request, "native", False)),
        "rooms": rooms,
    }}
    try:
        result = _duffel("POST", "/stays/search", payload)
    except RuntimeError as error:
        _duffel_error(error, "Hotel availability is temporarily unavailable. Try again shortly.")
    rows = result.get("results", [])
    stays = []
    for row in rows[:60] if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        stay = _accommodation_data(row)
        search_id = stay.get("id") if stay else None
        accommodation_id = stay.get("accommodationId") if stay else None
        if (
            not stay or stay.get("type") not in STAY_TYPES
            or not isinstance(search_id, str) or not ID_PATTERNS["search"].fullmatch(search_id)
            or not isinstance(accommodation_id, str) or not ID_PATTERNS["accommodation"].fullmatch(accommodation_id)
        ):
            continue
        try:
            amount = _safe_amount(stay.get("amount"))
            currency = _currency(stay.get("currency"))
        except Invalid:
            continue
        stay["amount"] = str(amount)
        stay["currency"] = currency
        stay["destination"] = destination
        stays.append(stay)
    return {"destination": destination, "checkIn": start.isoformat(), "checkOut": end.isoformat(), "adults": adults, "rooms": rooms, "stays": stays}


@endpoint("POST")
def rates(request, data):
    fields(data, ["searchResultId"])
    _enabled_or_error()
    result_id = data.get("searchResultId")
    if not isinstance(result_id, str) or not ID_PATTERNS["search"].fullmatch(result_id):
        raise Invalid("Choose a hotel from the search results.")
    try:
        result = _duffel("POST", f"/stays/search_results/{result_id}/actions/fetch_all_rates")
    except RuntimeError as error:
        _duffel_error(error, "Room rates are temporarily unavailable. Search again shortly.")
    accommodation = result.get("accommodation") or {}
    if not isinstance(accommodation, dict) or accommodation.get("type") not in STAY_TYPES:
        raise Invalid("Choose a hotel from the search results.", 409)
    rates = []
    rooms = accommodation.get("rooms") or []
    if isinstance(rooms, list):
        for room in rooms:
            if not isinstance(room, dict):
                continue
            for rate in room.get("rates") or []:
                if not isinstance(rate, dict):
                    continue
                if not _balance_payable(rate):
                    continue
                rate_id = rate.get("id")
                try:
                    amount = _safe_amount(rate.get("total_amount"))
                    currency = _currency(rate.get("total_currency"))
                    due_amount = _safe_amount(rate.get("due_at_accommodation_amount"), required=False)
                except Invalid:
                    continue
                if not isinstance(rate_id, str) or not ID_PATTERNS["rate"].fullmatch(rate_id):
                    continue
                timeline = rate.get("cancellation_timeline") or []
                cancellation = []
                if isinstance(timeline, list):
                    for item in timeline[:8]:
                        if not isinstance(item, dict):
                            continue
                        refund = item.get("refund_amount")
                        before = item.get("before")
                        if isinstance(refund, (str, int)) and isinstance(before, str):
                            cancellation.append({"refundAmount": str(refund)[:24], "currency": str(item.get("currency") or currency)[:3], "before": before[:40]})
                benefits = [str(item.get("title") or item.get("description") or "")[:120] for item in (rate.get("benefits") or []) if isinstance(item, dict)][:8]
                rates.append({
                    "id": rate_id,
                    "roomName": str(room.get("name") or "Room")[:120],
                    "rateName": str(rate.get("name") or "Available rate")[:120],
                    "description": str(rate.get("description") or "")[:500],
                    "boardType": str(rate.get("board_type") or "")[:40],
                    "amount": str(amount),
                    "currency": currency,
                    "dueAtAccommodationAmount": str(due_amount) if due_amount is not None else None,
                    "dueAtAccommodationCurrency": str(rate.get("due_at_accommodation_currency") or currency)[:3],
                    "cancellation": cancellation,
                    "benefits": benefits,
                })
    return {
        "searchResultId": result_id,
        "accommodation": _accommodation_data({"id": result_id, "accommodation": accommodation}) or {},
        "rates": rates[:60],
    }


def _validate_booking_data(data):
    required = ["clientId", "searchResultId", "rateId", "expectedAmount", "expectedCurrency", "destination", "checkIn", "checkOut", "adults", "rooms", "phone", "contactEmail", "guests", "consent"]
    fields(data, required)
    try:
        client_id = UUID(data.get("clientId"))
    except (TypeError, ValueError):
        raise Invalid("Start again from the hotel results.") from None
    search_result_id, rate_id = data.get("searchResultId"), data.get("rateId")
    if not isinstance(search_result_id, str) or not ID_PATTERNS["search"].fullmatch(search_result_id):
        raise Invalid("Choose a hotel from the results.")
    if not isinstance(rate_id, str) or not ID_PATTERNS["rate"].fullmatch(rate_id):
        raise Invalid("Choose a room rate from the results.")
    destination = text(data.get("destination"), 1, 100)
    start, end = _search_dates(data.get("checkIn"), data.get("checkOut"))
    adults, rooms = data.get("adults"), data.get("rooms")
    _group(adults, rooms)
    expected_amount = _safe_amount(data.get("expectedAmount"))
    expected_currency = _currency(data.get("expectedCurrency"))
    phone = data.get("phone")
    if not isinstance(phone, str) or not re.fullmatch(r"\+[1-9][0-9]{6,14}", phone):
        raise Invalid("Enter a valid phone number with its country calling code.")
    contact_email = email_address(data.get("contactEmail"))
    if data.get("consent") is not True:
        raise Invalid("Confirm the booking and payment terms to continue.")
    guests = data.get("guests")
    if not isinstance(guests, list) or len(guests) != rooms:
        raise Invalid("Enter one guest name for each room.")
    clean_guests = []
    name_pattern = re.compile(r"^[A-Za-zÀ-ž][A-Za-zÀ-ž '\-]{0,49}$")
    for guest in guests:
        if not isinstance(guest, dict) or set(guest) != {"givenName", "familyName"}:
            raise Invalid("Check each guest’s name.")
        given = text(guest.get("givenName"), 1, 50)
        family = text(guest.get("familyName"), 1, 50)
        if not name_pattern.fullmatch(given) or not name_pattern.fullmatch(family):
            raise Invalid("Use each guest’s name as it should appear on the reservation.")
        clean_guests.append({"given_name": given, "family_name": family})
    return {
        "client_id": client_id,
        "search_result_id": search_result_id,
        "rate_id": rate_id,
        "expected_amount": expected_amount,
        "expected_currency": expected_currency,
        "destination": destination,
        "check_in": start,
        "check_out": end,
        "adults": adults,
        "rooms": rooms,
        "phone": phone,
        "contact_email": contact_email,
        "guests": clean_guests,
    }


def _trip_defaults(booking):
    return {
        "service": "hotel",
        "destination": booking.accommodation[:120],
        "departure": booking.check_in,
        "travellers": booking.adults,
        "phone": booking.phone,
        "preferred_currency": booking.currency,
        "rooms": booking.rooms,
    }


def _booking_guidance(data):
    accommodation = data.get("accommodation") or {}
    if not isinstance(accommodation, dict):
        accommodation = {}
    collection = accommodation.get("key_collection") or {}
    instructions = collection.get("instructions", "") if isinstance(collection, dict) else ""
    if not isinstance(instructions, str):
        instructions = ""
    instructions = instructions.strip()[:2000]
    information = accommodation.get("check_in_information") or {}
    allowed = ("check_in_after_time", "check_in_before_time", "check_out_before_time")
    guidance = {}
    if isinstance(information, dict):
        for name in allowed:
            value = information.get(name)
            if isinstance(value, str) and re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]", value):
                guidance[name] = value
    return guidance, instructions


def _confirmation_itinerary(booking, guidance, instructions):
    parts = [
        f"{booking.accommodation} · {booking.check_in.isoformat()} – {booking.check_out.isoformat()} · {booking.rooms} room(s)"
    ]
    if guidance.get("check_in_after_time"):
        parts.append(f"Check-in after {guidance['check_in_after_time']}")
    if guidance.get("check_in_before_time"):
        parts.append(f"Check-in before {guidance['check_in_before_time']}")
    if guidance.get("check_out_before_time"):
        parts.append(f"Check-out before {guidance['check_out_before_time']}")
    if instructions:
        parts.append(f"Key collection: {instructions}")
    return " · ".join(parts)[:4000]


def _trip_for(booking):
    if booking.trip_id:
        return booking.trip
    if booking.owner_id is None:
        raise RuntimeError("booking_owner_missing")
    trip, _ = Trip.objects.get_or_create(
        owner_id=booking.owner_id, client_id=booking.pk, defaults=_trip_defaults(booking)
    )
    if any(getattr(trip, key) != value for key, value in _trip_defaults(booking).items()):
        raise RuntimeError("booking_trip_collision")
    DuffelStayBooking.objects.filter(pk=booking.pk, trip__isnull=True).update(trip=trip)
    booking.trip = trip
    return trip


def _public(booking):
    messages = {
        Status.PREPARING: "Preparing secure checkout.",
        Status.OPEN: "Finish payment in the secure checkout window.",
        Status.PENDING: "Payment is still being confirmed.",
        Status.PAID: "Payment received. Confirming your hotel booking.",
        Status.BOOKING: "Payment received. Confirming your hotel booking.",
        Status.BOOKED: "Your hotel booking is confirmed.",
        Status.REVIEW: "Payment may have been received, but the hotel booking needs staff review. Do not pay again.",
        Status.EXPIRED: (
            "We couldn't open secure checkout. Search again for the current rate."
            if booking.failure_reason == "checkout_unavailable"
            else "This checkout expired. Search again for the current rate."
        ),
    }
    return {
        "id": str(booking.pk),
        "status": booking.status,
        "amount": str(booking.amount),
        "currency": booking.currency,
        "dueAtAccommodationAmount": str(booking.due_at_accommodation_amount) if booking.due_at_accommodation_amount is not None else None,
        "dueAtAccommodationCurrency": booking.due_at_accommodation_currency or None,
        "checkInInformation": booking.check_in_information,
        "keyCollectionInstructions": booking.key_collection_instructions or None,
        "test": booking.test,
        "message": messages.get(booking.status, "Booking status unavailable."),
        "accommodation": booking.accommodation,
        "destination": booking.destination,
        "checkIn": booking.check_in.isoformat(),
        "checkOut": booking.check_out.isoformat(),
        "bookingReference": booking.booking_reference or None,
        "tripId": str(booking.trip_id) if booking.trip_id else None,
        "documentAvailable": verified_booking(booking),
        "processor": booking.processor,
        "checkoutUrl": booking.checkout_url if (
            booking.status == Status.OPEN and booking.processor == settings.PAYMENT_PROVIDER
            and supplier_matches(booking) and not booking.payment_alert
        ) else None,
    }


@endpoint("POST", private=True)
def start(request, data):
    booking_data = _validate_booking_data(data)
    if not _available() or not enabled():
        raise Invalid("Online hotel booking is unavailable. Contact the travel desk.", 503)
    if not allowance("stay-booking", str(request.actor.pk), 6, 600):
        raise Invalid("Too many booking attempts. Try again later.", 429)
    contact_email = booking_data["contact_email"]

    try:
        fetched = _duffel(
            "POST",
            f"/stays/search_results/{booking_data['search_result_id']}/actions/fetch_all_rates",
        )
        accommodation = fetched.get("accommodation") or {}
        if not isinstance(accommodation, dict) or accommodation.get("type") not in STAY_TYPES:
            raise Invalid("Choose a hotel from the search results.", 409)
        chosen_rate = None
        for room in accommodation.get("rooms") or []:
            if isinstance(room, dict):
                chosen_rate = next((r for r in room.get("rates", []) if isinstance(r, dict) and r.get("id") == booking_data["rate_id"]), None)
            if chosen_rate:
                break
        if not chosen_rate:
            raise Invalid("This hotel rate is no longer available. Choose another rate.", 409)
        if not _balance_payable(chosen_rate):
            raise Invalid("This hotel rate cannot be paid from the company’s Duffel Balance. Choose another rate.", 409)
        try:
            rate_amount = _safe_amount(chosen_rate.get("total_amount"))
            rate_currency = _currency(chosen_rate.get("total_currency"))
        except Invalid:
            raise Invalid("This hotel rate is no longer available. Search again.", 409) from None
        if rate_amount != booking_data["expected_amount"] or rate_currency != booking_data["expected_currency"]:
            raise Invalid("The hotel price changed. Refresh the room rates and review the updated total before paying.", 409)
        quote = _duffel("POST", "/stays/quotes", {"data": {"rate_id": booking_data["rate_id"]}})
    except Invalid:
        raise
    except RuntimeError as error:
        _duffel_error(error, "The hotel price could not be confirmed. Refresh the room rates and try again.")
    quote_id = quote.get("id")
    if not isinstance(quote_id, str) or not ID_PATTERNS["quote"].fullmatch(quote_id):
        raise Invalid("The hotel price could not be confirmed. Refresh the room rates and try again.", 503)
    try:
        amount = _safe_amount(quote.get("total_amount"))
        currency = _currency(quote.get("total_currency"))
        due_amount = _safe_amount(quote.get("due_at_accommodation_amount"), required=False)
    except Invalid:
        raise Invalid("The hotel price could not be confirmed. Refresh the room rates and try again.", 409) from None
    if amount != booking_data["expected_amount"] or currency != booking_data["expected_currency"]:
        raise Invalid("The hotel price changed. Refresh the room rates and review the updated total before paying.", 409)
    duffel_test = settings.DUFFEL_ACCESS_TOKEN.startswith("duffel_test_")
    if supplier_checkout_mode(currency, duffel_test) is None:
        raise Invalid("Online checkout is not enabled for this hotel currency.", 409)

    clean = booking_data
    with transaction.atomic():
        # Serialise concurrent first submissions even before a booking row exists.
        get_user_model().objects.select_for_update().only("pk").get(pk=request.actor.pk)
        existing = DuffelStayBooking.objects.select_for_update().filter(
            owner=request.actor, client_id=clean["client_id"]
        ).first()
        if existing:
            same = (
                existing.search_result_id == clean["search_result_id"]
                and existing.rate_id == clean["rate_id"]
                and existing.check_in == clean["check_in"]
                and existing.check_out == clean["check_out"]
                and existing.adults == clean["adults"]
                and existing.rooms == clean["rooms"]
                and existing.phone == clean["phone"]
            )
            try:
                same = same and _decrypt(existing.guest_data) == {
                    "email": contact_email, "guests": clean["guests"]
                }
            except ValueError:
                same = False
            if not same or existing.amount != amount or existing.currency != currency:
                raise Invalid("This booking attempt has changed. Start again from the hotel results.", 409)
            result = _public(existing)
            return {"booking": result}
        booking = DuffelStayBooking.objects.create(
            owner=request.actor,
            client_id=clean["client_id"],
            search_result_id=clean["search_result_id"],
            rate_id=clean["rate_id"],
            quote_id=quote_id,
            accommodation=str(accommodation.get("name") or "Hotel")[:180],
            destination=clean["destination"],
            check_in=clean["check_in"],
            check_out=clean["check_out"],
            adults=clean["adults"],
            rooms=clean["rooms"],
            amount=amount,
            due_at_accommodation_amount=due_amount,
            due_at_accommodation_currency=str(quote.get("due_at_accommodation_currency") or currency)[:3],
            currency=currency,
            phone=clean["phone"],
            guest_data=_encrypt({"email": contact_email, "guests": clean["guests"]}),
            test=duffel_test,
            processor=settings.PAYMENT_PROVIDER,
            status=Status.PREPARING,
            started=timezone.now(),
        )
    try:
        checkout_url = open_checkout(
            booking,
            contact_email,
            "stay-return", booking.pk,
            native=request.native,
            description="Cross World Travel stay",
        )
    except (flutterwave.Unavailable, stripe_checkout.Unavailable) as error:
        logger.warning("Hosted Stays checkout unavailable for %s (%s)", booking.reference, error)
        DuffelStayBooking.objects.filter(pk=booking.pk, status=Status.PREPARING).update(
            status=Status.EXPIRED, guest_data="", failure_reason="checkout_unavailable"
        )
        booking.refresh_from_db()
        return {"booking": _public(booking)}
    DuffelStayBooking.objects.filter(pk=booking.pk, status=Status.PREPARING).update(
        status=Status.OPEN, checkout_url=checkout_url, stripe_session_id=booking.stripe_session_id
    )
    booking.refresh_from_db()
    result = _public(booking)
    return {"booking": result}


def _trip_for_review(booking):
    if not booking.owner_id or booking.trip_id:
        return
    try:
        trip = _trip_for(booking)
        booking.refresh_from_db()
        body = "A hotel payment or Duffel booking needs reconciliation. Do not ask the traveller to pay again until payment and the supplier booking have been checked."
        if not Message.objects.filter(trip=trip, staff=True, body=body).exists():
            note = Message.objects.create(trip=trip, body=body, staff=True)
            from .trips import notify_staff

            notify_staff(note)
    except (RuntimeError, IntegrityError):
        logger.warning("Could not attach Stays reconciliation to the travel request for %s", booking.reference)


def _review(booking, reason):
    DuffelStayBooking.objects.filter(pk=booking.pk).exclude(status=Status.BOOKED).update(
        status=Status.REVIEW, failure_reason=reason, checkout_url="", guest_data=""
    )
    booking.refresh_from_db()
    _trip_for_review(booking)
    return booking


def _create_booking(booking, request=None):
    with transaction.atomic():
        locked = DuffelStayBooking.objects.select_for_update().get(pk=booking.pk)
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
        private = _decrypt(locked.guest_data)
        guests = private.get("guests") if isinstance(private, dict) else None
        contact_email = private.get("email") if isinstance(private, dict) else None
        if (
            not isinstance(guests, list) or len(guests) != locked.rooms
            or not isinstance(contact_email, str)
        ):
            return _review(locked, "guest_data_unavailable")
        payload = {"data": {
            "quote_id": locked.quote_id,
            "phone_number": locked.phone,
            "email": contact_email,
            "guests": guests,
            "metadata": {"crossworld_reference": locked.reference},
        }}
        data = _duffel(
            "POST", "/stays/bookings", payload,
            client_ip=remote(request) if request else None,
            user_agent=request.META.get("HTTP_USER_AGENT", "") if request else None,
        )
        booking_id = data.get("id")
        if not isinstance(booking_id, str) or not ID_PATTERNS["booking"].fullmatch(booking_id) or data.get("status") != "confirmed":
            return _review(locked, "supplier_confirmation_missing")
        reference = data.get("reference")
        reference = reference[:64] if isinstance(reference, str) else ""
        guidance, instructions = _booking_guidance(data)
        with transaction.atomic():
            row = DuffelStayBooking.objects.select_for_update().get(pk=locked.pk)
            if row.status != Status.BOOKING:
                return row
            row.duffel_booking_id = booking_id
            row.booking_reference = reference
            row.check_in_information = guidance
            row.key_collection_instructions = instructions
            row.status = Status.BOOKED
            row.booked_at = timezone.now()
            row.guest_data = ""
            row.save(update_fields=["duffel_booking_id", "booking_reference", "check_in_information", "key_collection_instructions", "status", "booked_at", "guest_data"])
        try:
            with transaction.atomic():
                row.refresh_from_db()
                trip = _trip_for(row)
                _, created = Confirmation.objects.update_or_create(
                    trip=trip,
                    defaults={
                        "supplier": "Accommodation",
                        "reference": reference or booking_id,
                        "itinerary": _confirmation_itinerary(row, guidance, instructions),
                    },
                )
                if created:
                    notify(trip, "booked", test=row.test)
        except (RuntimeError, IntegrityError):
            logger.error("Confirmed Duffel Stay %s could not be linked to Trips", booking_id)
        return row
    except (RuntimeError, ValueError) as error:
        reason = str(error) if str(error) in {"duffel_unavailable", "guest_data_unavailable"} else "supplier_booking_uncertain"
        logger.warning("Duffel Stay booking requires review for %s (%s)", locked.reference, reason)
        return _review(locked, reason)


def _verified(booking, provider_id=None, request=None):
    if booking.status in (Status.BOOKED, Status.REVIEW):
        return booking
    if booking.processor == "stripe":
        booking = stripe_checkout.verify(booking)
        if booking.status != Status.PAID:
            return booking
    if booking.status == Status.PAID:
        return _create_booking(booking, request)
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
        DuffelStayBooking.objects.filter(pk=booking.pk, status=Status.OPEN).update(status=Status.PENDING)
        booking.refresh_from_db()
        return booking
    if provider_status != "successful":
        if provider_status in ("failed", "cancelled"):
            DuffelStayBooking.objects.filter(pk=booking.pk, status=Status.PENDING).update(status=Status.OPEN)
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
        logger.warning("Flutterwave Stays payment mismatch for %s", booking.reference)
        return _review(booking, "payment_mismatch")
    try:
        with transaction.atomic():
            row = DuffelStayBooking.objects.select_for_update().get(pk=booking.pk)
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
    return _create_booking(row, request)


@endpoint("POST", private=True)
def check(request, data, booking_id):
    fields(data, ["transactionId"])
    if not allowance("stay-booking-check", str(request.actor.pk), 20, 600):
        raise Invalid("Too many status checks. Try again later.", 429)
    booking = DuffelStayBooking.objects.filter(pk=booking_id, owner=request.actor).first()
    if booking is None:
        raise Invalid("Booking unavailable.", 404)
    if not supplier_matches(booking):
        if booking.status in (Status.OPEN, Status.PENDING, Status.PAID):
            booking = _review(booking, "payment_mode_changed")
        return {"booking": _public(booking)}
    if (
        booking.status == Status.BOOKING and booking.booking_started
        and booking.booking_started < timezone.now() - timedelta(minutes=2)
    ):
        booking = _review(booking, "supplier_booking_uncertain")
    raw_transaction = data.get("transactionId")
    if raw_transaction not in (None, "") and transaction_id(raw_transaction) is None:
        raise Invalid("Payment status unavailable. Check again before paying.", 400)
    try:
        booking = _verified(booking, transaction_id(raw_transaction) if raw_transaction else None, request)
    except (flutterwave.Unavailable, stripe_checkout.Unavailable) as error:
        raise Invalid("Payment status is temporarily unavailable. Check again before paying.", 503) from error
    return {"booking": _public(booking)}


def handle_webhook(reference, provider_id):
    try:
        booking = DuffelStayBooking.objects.filter(pk=UUID(hex=reference[5:])).first()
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
def return_to_stay(request, booking_id):
    params = {"payment": "return"}
    candidate = transaction_id(request.GET.get("transaction_id"))
    if candidate:
        params["transaction"] = candidate
    response = HttpResponseRedirect(
        f"{settings.PUBLIC_ORIGIN}/#stay-booking/{booking_id}?{urlencode(params)}"
    )
    response["Cache-Control"] = "no-store"
    return response
