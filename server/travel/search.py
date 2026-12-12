import re
from datetime import date, datetime, timedelta
from decimal import Decimal

import requests
from django.conf import settings
from django.utils import timezone

from .api import Invalid, endpoint, fields
from .approval import client_rules
from .models import ApprovalCountry, PublishedFlight
from .payments import flight_checkout_mode, flight_checkout_unavailable_reason, flight_service_fee
from .security import allowance, remote

CABINS = ("economy", "premium", "business", "first")
WINDOWS = {
    "any": (0, 24),
    "morning": (0, 12),
    "afternoon": (12, 18),
    "evening": (18, 24),
}


def travel_date(value):
    try:
        day = date.fromisoformat(value)
    except (ValueError, TypeError):
        raise Invalid("Choose a valid travel date.")
    if not timezone.localdate() <= day <= timezone.localdate() + timedelta(days=730):
        raise Invalid("Choose a date in the next two years.")
    return day


def passenger_counts(value):
    counts = [value[key] for key in ("adults", "children", "infants")]
    if (
        any(type(n) is not int or n < 0 for n in counts)
        or not counts[0]
        or sum(counts) > 9
        or counts[2] > counts[0]
    ):
        raise Invalid("Check the passenger counts.")


def minor_ages(value, key, count, minimum, maximum):
    ages = value.get(key)
    if (
        not isinstance(ages, list)
        or len(ages) != count
        or any(type(age) is not int or not minimum <= age <= maximum for age in ages)
    ):
        raise Invalid("Add the correct age for each child travelling.")
    return ages


def flight_search(value):
    if not isinstance(value, dict):
        raise Invalid("Check your flight search.")
    required = ["mode", "legs", "cabin", "stops", "window", "adults", "children", "infants"]
    age_fields = ["childAges", "infantAges"]
    if set(value) == set(required):
        # Keep older installed clients working for published flight searches.
        value = {**value, "childAges": [], "infantAges": []}
    else:
        fields(value, required + age_fields)
    mode, legs = value["mode"], value["legs"]
    if mode not in ("oneway", "return", "multi") or not isinstance(legs, list):
        raise Invalid("Choose a trip type and route.")
    if not (
        len(legs) == 1
        if mode == "oneway"
        else len(legs) == 2
        if mode == "return"
        else 2 <= len(legs) <= 6
    ):
        raise Invalid("Check the number of flight legs.")
    if (
        value["cabin"] not in CABINS
        or value["stops"] not in ("any", "direct", "one")
        or value["window"] not in tuple(WINDOWS)
    ):
        raise Invalid("Check the flight filters.")
    passenger_counts(value)
    if duffel_enabled() or value["childAges"]:
        minor_ages(value, "childAges", value["children"], 2, 17)
    if duffel_enabled() or value["infantAges"]:
        minor_ages(value, "infantAges", value["infants"], 0, 1)
    previous = None
    for leg in legs:
        if not isinstance(leg, dict):
            raise Invalid("Check each flight leg.")
        fields(leg, ["from", "to", "date"])
        if (
            any(
                not isinstance(leg[k], str) or not re.fullmatch(r"[A-Z]{3}", leg[k])
                for k in ("from", "to")
            )
            or leg["from"] == leg["to"]
        ):
            raise Invalid("Choose different origin and destination airports.")
        day = travel_date(leg["date"])
        if previous and day < previous:
            raise Invalid("Flight legs must be in date order.")
        previous = day
    if mode == "return" and (legs[0]["from"], legs[0]["to"]) != (
        legs[1]["to"],
        legs[1]["from"],
    ):
        raise Invalid("Check the return route.")
    return value


def duffel_enabled():
    token = settings.DUFFEL_ACCESS_TOKEN
    environment = getattr(settings, "VERCEL_ENV", "")
    if token.startswith("duffel_test_"):
        return settings.LOCAL or (
            settings.VERCEL and environment in ("preview", "production")
        )
    if token.startswith("duffel_live_"):
        return settings.VERCEL and environment == "production"
    return False


def duffel_cabin(cabin):
    return "premium_economy" if cabin == "premium" else cabin


def duffel_offers(query):
    passengers = (
        [{"type": "adult"}] * query["adults"]
        + [{"age": age} for age in query["childAges"]]
        + [{"age": age} for age in query["infantAges"]]
    )
    payload = {
        "data": {
            "slices": [
                {
                    "origin": leg["from"],
                    "destination": leg["to"],
                    "departure_date": leg["date"],
                }
                for leg in query["legs"]
            ],
            "passengers": passengers,
            "cabin_class": duffel_cabin(query["cabin"]),
        }
    }
    if query["stops"] != "any":
        payload["data"]["max_connections"] = 0 if query["stops"] == "direct" else 1

    try:
        response = requests.post(
            "https://api.duffel.com/air/offer_requests?return_offers=true&supplier_timeout=8000",
            json=payload,
            headers={
                "Authorization": f"Bearer {settings.DUFFEL_ACCESS_TOKEN}",
                "Duffel-Version": "v2",
                "Accept": "application/json",
                "Content-Type": "application/json",
            },
            timeout=12,
        )
        response.raise_for_status()
        offers = response.json().get("data", {}).get("offers", [])
    except (requests.RequestException, ValueError, AttributeError):
        raise Invalid("Flight search is temporarily unavailable. Try again shortly.", 503)
    if not isinstance(offers, list):
        raise Invalid("Flight search is temporarily unavailable. Try again shortly.", 503)

    start, end = WINDOWS[query["window"]]
    results = []
    for offer in offers[:50]:
        if not isinstance(offer, dict):
            continue
        slices = []
        offer_slices = offer.get("slices", [])
        if not isinstance(offer_slices, list):
            continue
        for flight_slice in offer_slices:
            if not isinstance(flight_slice, dict):
                continue
            segments = []
            offer_segments = flight_slice.get("segments", [])
            if not isinstance(offer_segments, list):
                continue
            for segment in offer_segments:
                if not isinstance(segment, dict):
                    continue
                departing = segment.get("departing_at", "")
                arriving = segment.get("arriving_at", "")
                origin = segment.get("origin") or {}
                destination = segment.get("destination") or {}
                carrier = segment.get("marketing_carrier") or {}
                segments.append({
                    "from": origin.get("iata_code", "") if isinstance(origin, dict) else "",
                    "to": destination.get("iata_code", "") if isinstance(destination, dict) else "",
                    "airline": carrier.get("name", "Airline") if isinstance(carrier, dict) else "Airline",
                    "airlineCode": carrier.get("iata_code", "") if isinstance(carrier, dict) else "",
                    "airlineLogo": carrier.get("logo_symbol_url", "") if isinstance(carrier, dict) else "",
                    "number": segment.get("marketing_carrier_flight_number") or "",
                    "departure": departing,
                    "arrival": arriving,
                })
            if not segments:
                continue
            try:
                departure_at = datetime.fromisoformat(
                    segments[0]["departure"].replace("Z", "+00:00")
                )
                arrival_at = datetime.fromisoformat(
                    segments[-1]["arrival"].replace("Z", "+00:00")
                )
            except (AttributeError, TypeError, ValueError, IndexError):
                continue
            if query["window"] != "any" and not start <= departure_at.hour < end:
                continue
            slices.append({
                "from": segments[0]["from"],
                "to": segments[-1]["to"],
                "date": departure_at.date().isoformat(),
                "departure": segments[0]["departure"],
                "duration": max(0, int((arrival_at - departure_at).total_seconds() // 60)),
                "stops": max(0, len(segments) - 1),
                "segments": segments,
            })
        if len(slices) != len(query["legs"]):
            continue
        amount = offer.get("total_amount")
        currency = offer.get("total_currency")
        passenger_rows = offer.get("passengers", [])
        passengers = []
        if isinstance(passenger_rows, list):
            for passenger in passenger_rows:
                if not isinstance(passenger, dict):
                    passengers = []
                    break
                passenger_id = passenger.get("id")
                if not isinstance(passenger_id, str) or not re.fullmatch(r"pas_[A-Za-z0-9_-]{5,60}", passenger_id):
                    passengers = []
                    break
                age = passenger.get("age")
                passengers.append({
                    "id": passenger_id,
                    "age": age if type(age) is int and 0 <= age <= 17 else None,
                    "type": passenger.get("type") if isinstance(passenger.get("type"), str) else "adult",
                })
        if (
            not isinstance(amount, str)
            or not re.fullmatch(r"\d+(?:\.\d+)?", amount)
            or not isinstance(currency, str)
            or not re.fullmatch(r"[A-Z]{3}", currency)
        ):
            continue
        base_amount = Decimal(amount)
        service_fee = flight_service_fee(base_amount, currency)
        conditions = offer.get("conditions")
        refund = conditions.get("refund_before_departure") if isinstance(conditions, dict) else None
        refund_allowed = refund.get("allowed") if isinstance(refund, dict) and type(refund.get("allowed")) is bool else None
        penalty_amount = refund.get("penalty_amount") if isinstance(refund, dict) else None
        penalty_currency = refund.get("penalty_currency") if isinstance(refund, dict) else None
        if not isinstance(penalty_amount, str) or not re.fullmatch(r"\d+(?:\.\d{1,4})?", penalty_amount):
            penalty_amount = None
        if not isinstance(penalty_currency, str) or not re.fullmatch(r"[A-Z]{3}", penalty_currency):
            penalty_currency = None
        results.append({
            "id": offer.get("id") or "",
            "price": amount,
            "serviceFee": str(service_fee),
            "checkoutTotal": str(base_amount + service_fee),
            "expiresAt": offer.get("expires_at"),
            "currency": currency,
            "passengers": passengers,
            "identityDocumentsRequired": offer.get("passenger_identity_documents_required") is True,
            "refundBeforeDeparture": refund_allowed,
            "refundPenaltyAmount": penalty_amount,
            "refundPenaltyCurrency": penalty_currency,
            "checkoutMode": flight_checkout_mode(
                currency, settings.DUFFEL_ACCESS_TOKEN.startswith("duffel_test_")
            ) if len(passengers) == sum((query["adults"], query["children"], query["infants"])) else None,
            "checkoutUnavailableReason": flight_checkout_unavailable_reason(
                currency, settings.DUFFEL_ACCESS_TOKEN.startswith("duffel_test_")
            ) if len(passengers) == sum((query["adults"], query["children"], query["infants"])) else "passengers",
            "slices": slices,
        })
    return results


@endpoint("POST")
def flights(request, data):
    if not allowance("flight-search", remote(request), 90, 60):
        raise Invalid("Search limit reached. Try again shortly.", 429)
    query = flight_search(data)
    if duffel_enabled():
        return {
            "provider": "duffel",
            "mode": "test"
            if settings.DUFFEL_ACCESS_TOKEN.startswith("duffel_test_")
            else "live",
            "offers": duffel_offers(query),
        }
    start, end = WINDOWS[query["window"]]
    results = []
    for leg in query["legs"]:
        rows = PublishedFlight.objects.filter(
            published=True,
            origin=leg["from"],
            destination=leg["to"],
            date=leg["date"],
            cabin=query["cabin"],
            departure__hour__gte=start,
            departure__hour__lt=end,
        )
        if query["stops"] != "any":
            rows = rows.filter(stops__lte=0 if query["stops"] == "direct" else 1)
        results.append(
            list(
                rows.values("airline", "number", "departure", "duration", "stops")[:50]
            )
        )
    return {"provider": "published", "results": results}


@endpoint("POST")
def flight_explore(request, data):
    if not allowance("flight-search", remote(request), 90, 60):
        raise Invalid("Search limit reached. Try again shortly.", 429)
    fields(data, ["origin", "date", "returnDate", "cabin", "stops", "adults", "children", "infants"])
    origin = data["origin"]
    if not isinstance(origin, str) or not re.fullmatch(r"[A-Z]{3}", origin):
        raise Invalid("Choose a departure airport.")
    if data["cabin"] not in CABINS or data["stops"] not in ("direct", "any"):
        raise Invalid("Check the flight filters.")
    passenger_counts(data)
    departure = travel_date(data["date"])
    return_date = None if data["returnDate"] is None else travel_date(data["returnDate"])
    if return_date is not None and return_date < departure:
        raise Invalid("Flight legs must be in date order.")

    flights = PublishedFlight.objects.filter(published=True, cabin=data["cabin"])
    if data["stops"] == "direct":
        flights = flights.filter(stops=0)
    destinations = flights.filter(origin=origin, date=departure).exclude(destination=origin)
    if return_date is not None:
        returning = flights.filter(destination=origin, date=return_date).order_by().values("origin")
        destinations = destinations.filter(destination__in=returning)
    return {
        "destinations": list(
            destinations.order_by("destination").values_list("destination", flat=True).distinct()
        )
    }


@endpoint("GET")
def approval_countries(request, data):
    return {
        "countries": list(
            ApprovalCountry.objects.order_by("code").values_list("code", flat=True)
        ),
        "rules": client_rules(),
    }
