"""Traveller copies of verified flight orders, rendered from the retained booking record."""
from datetime import timezone
from io import BytesIO
from xml.sax.saxutils import escape

from django.http import HttpResponse
from django.utils.http import content_disposition_header
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from .api import Invalid, endpoint
from .models import DuffelFlightBooking


def render_confirmation(booking):
    output = BytesIO()
    navy = colors.HexColor("#112b4a")
    slate = colors.HexColor("#52677c")
    document = SimpleDocTemplate(output, pagesize=A4, leftMargin=48, rightMargin=48,
                                 topMargin=54, bottomMargin=54,
                                 title="Flight confirmation and invoice", author="Cross World Travel")
    body = ParagraphStyle("body", fontName="Helvetica", fontSize=10.5, leading=16, textColor=navy)
    title = ParagraphStyle("title", parent=body, fontName="Helvetica-Bold", fontSize=25, leading=31)
    heading = ParagraphStyle("heading", parent=body, fontName="Helvetica-Bold", fontSize=15,
                             leading=20, spaceBefore=15, spaceAfter=5)
    small = ParagraphStyle("small", parent=body, textColor=slate, fontSize=9, leading=14)

    def line(value, style=body):
        return Paragraph(escape(str(value)).replace("→", " to "), style)

    def timestamp(value):
        return value.astimezone(timezone.utc).strftime("%d %b %Y, %H:%M UTC")

    story = [line("CROSS WORLD   /   TRAVEL & TOURISM", small), Spacer(1, 12),
             line("Flight confirmation", title)]
    if booking.test:
        story += [Spacer(1, 6), line("TEST BOOKING   /   Sample invoice. No funds collected or ticket issued.")]
    story += [line("Booking details", heading), line(f"Airline: {booking.supplier or 'See itinerary'}")]
    if booking.booking_reference:
        story.append(line(f"Airline booking reference: {booking.booking_reference}"))
    story += [line(f"Confirmed: {timestamp(booking.booked_at)}"),
              line(f"Travellers: {booking.trip.travellers}"), line("Itinerary", heading)]
    for leg in booking.journey.get("legs", []):
        story.append(line(f"{leg.get('date', '')}   {leg.get('from', '')} to {leg.get('to', '')}"))
    for segment in booking.itinerary.splitlines():
        story.append(line(segment, small))

    story += [line("Sample invoice" if booking.test else "Paid invoice", heading),
              line(f"Invoice number: {booking.reference.upper()}", small),
              line(f"Payment recorded: {timestamp(booking.paid_at)}", small), Spacer(1, 8)]

    def amount(value):
        digits = max(2, -value.normalize().as_tuple().exponent)
        return f"{booking.currency} {value:,.{digits}f}"

    rows = [["Airline fare", amount(booking.supplier_amount)],
            ["Service fee", amount(booking.service_fee)],
            ["Test total" if booking.test else "Total paid", amount(booking.amount)]]
    table = Table(rows, colWidths=[document.width * .62, document.width * .38], hAlign="LEFT")
    table.setStyle(TableStyle([
        ("TEXTCOLOR", (0, 0), (-1, -1), navy), ("ALIGN", (1, 0), (1, -1), "RIGHT"),
        ("TOPPADDING", (0, 0), (-1, -1), 9), ("BOTTOMPADDING", (0, 0), (-1, -1), 9),
        ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
        ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#edf3f7")),
        ("LINEABOVE", (0, -1), (-1, -1), .7, slate)]))
    story += [table, Spacer(1, 18), line("For booking assistance, open Support in your Cross World Travel account.", small)]

    def footer(canvas, doc):
        canvas.setStrokeColor(colors.HexColor("#f36324"))
        canvas.line(48, 37, A4[0] - 48, 37)
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(slate)
        canvas.drawString(48, 24, "Cross World Travel and Tourism  |  UK company no. 16634218")
        canvas.drawRightString(A4[0] - 48, 24, str(doc.page))

    document.build(story, onFirstPage=footer, onLaterPages=footer)
    return output.getvalue()


@endpoint("GET", private=True)
def confirmation_pdf(request, data, trip_id):
    booking = DuffelFlightBooking.objects.select_related("trip").filter(
        trip_id=trip_id, trip__owner=request.actor, owner=request.actor,
        status=DuffelFlightBooking.Status.BOOKED, paid_at__isnull=False, booked_at__isnull=False,
    ).first()
    if not booking:
        raise Invalid("This flight document is unavailable.", 404)
    return HttpResponse(render_confirmation(booking), content_type="application/pdf", headers={
        "Content-Disposition": content_disposition_header(
            as_attachment=request.GET.get("view") != "1", filename=f"{booking.reference}-confirmation.pdf",
        ),
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
    })
