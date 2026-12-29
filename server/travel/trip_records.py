"""One source of truth for private trip documents and traveller notifications."""
from dataclasses import dataclass

from django.utils import timezone

from .models import Confirmation, DuffelFlightBooking, DuffelStayBooking, Quote, QuotePayment, Trip, TripStatusUpdate
from .request_status import APPLICATION_SERVICES, Stage, reference

SERVICES = {
    "flight": "Flight", "hotel": "Hotel", "holiday": "Holiday", "visa": "Visa assistance",
    "umrah": "Umrah & Hajj", "egypt": "Egypt travel", "approval": "Egypt security approval",
}


def total(currency, value):
    digits = max(2, -value.normalize().as_tuple().exponent)
    return f"{currency} {value:,.{digits}f}"


def verified_booking(row):
    return bool(row and row.trip_id and row.owner_id and row.status == row.Status.BOOKED
                and row.paid_at and row.booked_at and not row.payment_alert)


@dataclass(frozen=True)
class Record:
    trip: Trip
    quote: Quote | None
    confirmation: Confirmation | None
    booking: DuffelFlightBooking | DuffelStayBooking | None
    payment: QuotePayment | DuffelFlightBooking | DuffelStayBooking | None
    stage: str
    review: bool
    test: bool

    @property
    def ref(self):
        return reference(self.trip)

    @property
    def service(self):
        return SERVICES[self.trip.service]

    @property
    def application(self):
        return self.trip.service in APPLICATION_SERVICES

    @property
    def kind(self):
        if self.review:
            return "review"
        if self.booking or self.confirmation and not self.application:
            return "invoice" if self.payment else "booking"
        if self.application:
            return "application"
        return "receipt" if self.payment else "request"

    @property
    def status(self):
        if self.review:
            return "Travel desk review needed"
        if self.application and self.stage:
            return Stage(self.stage).label
        if self.booking or self.confirmation and not self.application:
            return "Booking confirmed"
        if self.payment:
            return "Service fee received" if self.application else "Payment received"
        if self.stage:
            return Stage(self.stage).label
        if self.quote and self.quote.accepted:
            return "Quote accepted"
        if self.quote and not self.application:
            return "Quote expired" if self.quote.valid_until < timezone.localdate() else "Quote available"
        return "Application received" if self.application else "Request received"

    @property
    def instructions(self):
        if self.review:
            return "Please contact the travel desk before making another payment or travelling."
        if self.application:
            if self.stage == Stage.APPROVED:
                return "Open My trips for the decision and any official documents from the travel desk."
            if self.stage == Stage.DECLINED:
                return "Open My trips to review the decision and contact the travel desk about your options."
            return "Follow your application in My trips. Only the issuing authority can grant approval."
        if self.booking or self.confirmation:
            return "Open My trips for your itinerary and check-in details. Contact the travel desk if you need a change."
        if self.payment:
            return "The travel desk will confirm your booking separately. Please wait for confirmation before travelling."
        return "Follow your request and review any quote in My trips. Your booking is still pending."


def record_for(trip):
    direct = None
    if trip.service == "flight":
        direct = getattr(trip, "flight_booking", None)
    elif trip.service == "hotel":
        direct = getattr(trip, "stay_booking", None)
    stage = TripStatusUpdate.objects.filter(message__trip=trip).order_by("-message_id").values_list("stage", flat=True).first() or ""
    if direct:
        verified = verified_booking(direct) and direct.owner_id == trip.owner_id
        booking = direct if verified else None
        return Record(trip, None, None, booking, booking, stage, not verified, direct.test)

    quote = trip.quotes.select_related("payment").order_by("-created", "-pk").first()
    payment = getattr(quote, "payment", None)
    confirmation = getattr(trip, "confirmation", None)
    paid = bool(payment and payment.status == QuotePayment.Status.PAID and payment.paid_at
                and payment.amount == quote.amount and payment.currency == quote.currency and quote.accepted)
    review = bool(payment and (payment.payment_alert or payment.status == QuotePayment.Status.REVIEW
                               or payment.status == QuotePayment.Status.PAID and not paid
                               or confirmation and (not paid or payment.test)))
    return Record(trip, quote, confirmation if not review else None, None,
                  payment if paid and not review else None, stage, review, bool(payment and payment.test))
