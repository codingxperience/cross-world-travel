"""Traveller receipts share the travel desk conversation and the existing durable mail queue."""
import logging
from email.utils import formataddr, parseaddr
from functools import partial
from smtplib import SMTPException

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.mail import EmailMultiAlternatives
from django.core.validators import validate_email
from django.db import DatabaseError, transaction
from django.template.loader import render_to_string
from django.utils import timezone

from .emailing import outbound_sender
from .models import EmailDelivery, Message, TripStatusUpdate
from .request_status import APPLICATION_SERVICES, Stage, reference
from .trip_records import record_for, total

log = logging.getLogger(__name__)
PURPOSES = {"submitted", "booked", "paid", "decision", "document"}


def notify(trip, purpose, *, message=None, test=False):
    """Call only at a new, locked state transition. A retry reuses the same message."""
    from .mail_delivery import start_delivery

    try:
        with transaction.atomic():
            owner = trip.owner
            if not owner.is_active or not owner.email:
                return
            validate_email(owner.email)
            if message is None:
                application = trip.service in APPLICATION_SERVICES
                line = {
                    "submitted": "Your application has been received." if application else "Your request has been received.",
                    "paid": "Your payment has been recorded.",
                    "booked": "Your service has been confirmed." if application else "Your booking has been confirmed.",
                }[purpose]
                prefix = "Test only · " if test else ""
                message = Message.objects.create(
                    trip=trip, staff=True, body=f"{prefix}{line} Your PDF is available in My trips. · {reference(trip)}",
                )
            job = EmailDelivery.objects.create(email=owner.email, purpose=purpose, message=message, due=timezone.now())
            transaction.on_commit(partial(start_delivery, job.pk), robust=True)
    except (DatabaseError, ValidationError):
        # A mail outage must never undo an already placed supplier order.
        log.exception("Could not queue %s for trip %s", purpose, reference(trip))


def payment_received(payment):
    if payment.quote_id:
        notify(payment.quote.trip, "paid", test=payment.test)


def traveller_email(job, message):
    """Re-check the recipient and current outcome even when retrying after an outage."""
    trip = message.trip
    owner = trip.owner
    if not message.staff or not owner.is_active or owner.email.casefold() != job.email.casefold():
        return None
    record = record_for(trip)
    if record.review:
        return None
    purpose = job.purpose
    if purpose == "booked" and not (record.booking or record.confirmation):
        return None
    if purpose == "paid" and not record.payment:
        return None
    if purpose == "submitted" and (record.payment or record.confirmation or record.stage):
        return None
    if purpose == "decision":
        latest = TripStatusUpdate.objects.filter(message__trip=trip).order_by("-message_id").first()
        if not latest or latest.message_id != message.pk or latest.stage not in (Stage.APPROVED, Stage.DECLINED):
            return None
    if purpose == "document" and not Message.objects.filter(pk=message.pk, media__kind="pdf").exists():
        return None

    return compose(record, purpose)


def sender_address():
    return formataddr(("Cross World Travel", parseaddr(outbound_sender())[1]))


def send_copy(trip):
    """An explicit copy goes only to the account address and never creates another trip or chat message."""
    if not trip.owner.is_active:
        return False
    try:
        validate_email(trip.owner.email)
        subject, plain, html = compose(record_for(trip), "copy")
        email = EmailMultiAlternatives(subject, plain, sender_address(), [trip.owner.email],
                                       reply_to=[settings.TRAVEL_DESK_EMAIL])
        email.attach_alternative(html, "text/html")
        return email.send() == 1
    except (ValidationError, OSError, SMTPException):
        log.warning("Could not email trip link for %s", reference(trip))
        return False


def compose(record, purpose):
    trip = record.trip
    owner = trip.owner
    title, intro = {
        "copy": ("Application summary", "Here’s the link you requested. Sign in to see your latest application status and save your PDF.")
        if record.application else ("Trip summary", "Here’s the link you requested. Sign in to check your trip details and save your PDF."),
        "submitted": ("Application received", "We’ve received your application. You can follow each step in My trips.")
        if record.application else ("Request received", "The travel desk has your request. We’ll confirm availability and pricing separately."),
        "booked": ("Service confirmed", "The travel desk has confirmed your service. Check My trips for your application status.")
        if record.application else ("Booking confirmed", "Your reservation is confirmed. You can view the details and save a copy in My trips."),
        "paid": ("Payment received", "Your service fee has been recorded. You can follow the decision separately in My trips.")
        if record.application else ("Payment received", "We’ve recorded your payment. Your booking confirmation will follow separately."),
        "decision": ("Application update", "The travel desk has recorded a decision. Sign in to view it privately."),
        "document": ("Document available", "The travel desk has added a document to your application. Sign in to view it privately."),
    }[purpose]
    if record.test:
        title = "Test · " + title
        intro = "This is a test. No real payment, reservation or approval has been made."
    rows = [("Service", record.service), ("Travel date", trip.departure.strftime("%d %B %Y"))]
    if record.booking and trip.service == "hotel":
        rows[1] = ("Check-in", record.booking.check_in.strftime("%d %B %Y"))
        rows.append(("Check-out", record.booking.check_out.strftime("%d %B %Y")))
    if record.payment and purpose in ("paid", "booked", "copy"):
        rows.append(("Test total" if record.test else "Amount paid", total(record.payment.currency, record.payment.amount)))
    if record.booking and trip.service == "flight":
        legs = (record.booking.journey or {}).get("legs", [])
        if legs and legs[0].get("from") and legs[0].get("to"):
            first = legs[0]
            rows.insert(1, ("First flight" if len(legs) > 1 else "Route", f"{first['from']} → {first['to']}"))
    if record.booking and trip.service == "hotel":
        rows.insert(1, ("Property", record.booking.accommodation))
        due = record.booking.due_at_accommodation_amount
        if due and due > 0:
            rows.append(("Due at property", total(record.booking.due_at_accommodation_currency or record.booking.currency, due)))
    url = f"{settings.PUBLIC_ORIGIN}/#trip/{trip.pk}"
    subject = f"{title} · {record.service} · {record.ref}"
    action = "View application" if record.application else "View booking" if purpose == "booked" else "View trip"
    name = " ".join(owner.first_name.split())[:50]
    greeting = f"Hello {name}," if name else "Hello,"
    context = {
        "greeting": greeting,
        "title": title, "intro": intro, "reference": record.ref, "rows": rows, "action": action, "url": url,
        "logo": f"{settings.PUBLIC_ORIGIN}/apple-touch-icon.png", "contact": settings.TRAVEL_DESK_EMAIL,
    }
    plain = "\n".join([
        "Cross World Travel & Tourism", "", title, greeting, intro, "", f"Reference  {record.ref}",
        *(f"{name}  {value}" for name, value in rows), "", action, url,
        "Sign in to view or download your PDF.", "", "Travel desk",
        settings.TRAVEL_DESK_EMAIL, "+44 7869 684826",
    ])
    return subject, plain, render_to_string("travel/email/trip.html", context)
