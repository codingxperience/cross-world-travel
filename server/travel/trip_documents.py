"""Authenticated, current service records. Never serve a passport or a decision as a receipt."""
from io import BytesIO

from django.http import HttpResponse
from django.utils.http import content_disposition_header
from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import A4
from reportlab.platypus import KeepTogether, SimpleDocTemplate, Spacer, Table, TableStyle

from .api import Invalid, endpoint
from .flight_documents import LINE, NAVY, ORANGE, SLATE, WASH, heading, letterhead, render_confirmation, stamp, text
from .models import DuffelFlightBooking, Trip
from .trip_records import record_for, total


def date(value):
    return value.strftime("%d %b %Y")


def information(rows, width):
    table = Table([[text(label, 10, SLATE), text(value, 11, bold=True)] for label, value in rows],
                  colWidths=[width * .32, width * .68])
    table.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ("LINEBELOW", (0, 0), (-1, -1), .55, LINE),
    ]))
    return table


def band(label, value, width, dark=False):
    table = Table([[text(label, 10, white if dark else SLATE, True),
                    text(value, 12, white if dark else NAVY, True, True)]],
                  colWidths=[width * .4, width * .6])
    table.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, -1), NAVY if dark else WASH),
        ("LINEBEFORE", (0, 0), (0, -1), 3, ORANGE),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        *[(side + "PADDING", (0, 0), (-1, -1), 13) for side in ("TOP", "BOTTOM", "LEFT", "RIGHT")],
    ]))
    return table


def render_document(record):
    trip, booking = record.trip, record.booking
    if isinstance(booking, DuffelFlightBooking):
        return render_confirmation(booking)
    title = {
        "invoice": "Booking confirmation", "booking": "Booking confirmation", "receipt": "Payment receipt",
        "request": "Travel request", "application": "Application summary", "review": "Service summary",
    }[record.kind]
    output = BytesIO()
    doc = SimpleDocTemplate(output, pagesize=A4, leftMargin=40, rightMargin=40, topMargin=94,
                            bottomMargin=82, title=title, author="Cross World Travel")
    width = doc.width - 12
    stationery = letterhead(record.ref, "TEST RECORD" if record.test else "TRIP REFERENCE")
    story = [text(record.service.upper(), 10, SLATE, True), Spacer(1, 3), heading(title)]
    if record.test:
        story.append(text("Test only. No real payment, booking or approval.", 10, HexColor("#964019"), True))
    story.extend([Spacer(1, 7), band("STATUS", record.status, width), Spacer(1, 12)])

    rows = []
    if booking:
        rows.extend([("Property", booking.accommodation), ("Destination", booking.destination),
                     ("Check-in", date(booking.check_in)), ("Check-out", date(booking.check_out)),
                     ("Guests / rooms", f"{booking.adults} / {booking.rooms}"),
                     ("Confirmed", stamp(booking.booked_at))])
        if booking.booking_reference and not booking.booking_reference.startswith("bok_"):
            rows.append(("Hotel reference", booking.booking_reference))
        times = booking.check_in_information
        for key, label in (("check_in_after_time", "Check in after"), ("check_in_before_time", "Check in before"),
                           ("check_out_before_time", "Check out before")):
            if isinstance(times, dict) and times.get(key):
                rows.append((label, str(times[key])[:32]))
    else:
        rows.extend([("Destination", trip.destination), ("Travel date", date(trip.departure)),
                     ("Travellers", trip.travellers), ("Requested", stamp(trip.created))])
        if trip.rooms:
            rows.append(("Rooms", trip.rooms))
        if record.confirmation:
            rows.extend([("Supplier", record.confirmation.supplier), ("Supplier reference", record.confirmation.reference),
                         ("Confirmed", stamp(record.confirmation.created))])
    story.append(information(rows, width))

    if record.application:
        story.extend([Spacer(1, 12), text("This summary is not a visa, entry permit or official approval.", 10, SLATE, True)])
    if record.payment:
        payment = record.payment
        amounts = [heading("Sample receipt" if record.test else "Payment details" if not booking else "Paid invoice"),
                   text(f"Reference   {payment.reference.upper()}", 9, SLATE),
                   text(f"Recorded   {stamp(payment.paid_at)}", 9, SLATE), Spacer(1, 10),
                   band("Test total" if record.test else "Total paid", total(payment.currency, payment.amount), width, True)]
        if booking and booking.due_at_accommodation_amount and booking.due_at_accommodation_amount > 0:
            due = total(booking.due_at_accommodation_currency or booking.currency, booking.due_at_accommodation_amount)
            amounts.append(band("Due at property", due, width))
        story.append(KeepTogether(amounts))
    elif record.quote and not record.review:
        quote = record.quote
        label = "Accepted quote" if quote.accepted else "Quoted amount"
        story.extend([Spacer(1, 14), band(label, total(quote.currency, quote.amount), width),
                      Spacer(1, 6), text("This quote is not proof of payment.", 10, SLATE)])
    if not record.review and not record.application:
        if record.confirmation and record.confirmation.itinerary:
            story.extend([heading("Itinerary"), text(record.confirmation.itinerary, 10, SLATE)])
        elif record.quote and not record.payment:
            story.extend([heading("Quote details"), text(record.quote.details, 10, SLATE)])
    if not record.test:
        story.append(KeepTogether([heading("Next steps"), text(record.instructions, 10, SLATE)]))
    doc.build(story, onFirstPage=stationery, onLaterPages=stationery)
    return output.getvalue()


@endpoint("GET", private=True)
def trip_document(request, data, trip_id):
    trip = Trip.objects.filter(pk=trip_id, owner=request.actor).first()
    if not trip:
        raise Invalid("This document is unavailable.", 404)
    record = record_for(trip)
    return HttpResponse(render_document(record), content_type="application/pdf", headers={
        "Content-Disposition": content_disposition_header(
            as_attachment=request.GET.get("view") != "1", filename=f"{record.ref}-{record.kind}.pdf",
        ),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
    })
