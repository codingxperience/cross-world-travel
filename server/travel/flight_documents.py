"""Private flight confirmations and invoices issued from the verified order."""
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape

import arabic_reshaper
from bidi import get_display
from django.http import HttpResponse
from django.utils.http import content_disposition_header
from reportlab.lib.colors import HexColor, white
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Flowable, KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from .api import Invalid, endpoint
from .itinerary import flight_segments
from .models import DuffelFlightBooking
from .request_status import reference as trip_reference


pdfmetrics.registerFont(TTFont("DejaVuSans", str(Path(__file__).parent / "fonts" / "DejaVuSans.ttf")))
NAVY = HexColor("#102646")
SLATE = HexColor("#4a6079")
LINE = HexColor("#d5dfec")
ORANGE = HexColor("#f36a2e")
WASH = HexColor("#eef4fb")
ROOT = Path(__file__).resolve().parents[2]
LOGO = next((path for folder in ("dist", "public")
             if (path := ROOT / folder / "apple-touch-icon.png").is_file()), None)


def text(value, size=10, colour=NAVY, bold=False, right=False):
    value = str(value).replace("→", " to ")
    font = "Helvetica-Bold" if bold else "Helvetica"
    try:
        value.encode("cp1252")
    except UnicodeEncodeError:
        font = "DejaVuSans"
        value = get_display(arabic_reshaper.reshape(value))
    return Paragraph(escape(value), ParagraphStyle(
        "value", fontName=font, fontSize=size,
        leading=size * 1.36, textColor=colour, alignment=TA_RIGHT if right else 0,
    ))


def heading(value):
    return Paragraph(value, ParagraphStyle(
        "heading", fontName="Times-Bold", fontSize=21, leading=24, textColor=NAVY,
        spaceBefore=14, spaceAfter=8, keepWithNext=True,
    ))


def stamp(at):
    return at.astimezone(timezone.utc).strftime("%d %b %Y, %H:%M UTC")


class FlightLeg(Flowable):
    """One indivisible route strip. The times belong to the two local airports."""
    def __init__(self, segment, supplier):
        super().__init__()
        self.segment = segment
        self.carrier = text(segment["carrier"] or supplier or "Flight", 10, bold=True)

    def wrap(self, available, height):
        self.width = available
        _, self.caption_height = self.carrier.wrap(available - 160, height)
        self.height = 83 + self.caption_height
        return self.width, self.height

    def draw(self):
        c, w, h = self.canv, self.width, self.height
        c.setFillColor(WASH)
        c.roundRect(0, 0, w, h, 9, fill=1, stroke=0)
        self.carrier.drawOn(c, 16, h - self.caption_height - 9)
        c.setFont("Helvetica", 9)
        c.setFillColor(SLATE)
        c.drawRightString(w - 16, h - 19, "Local airport times")
        for key, moment, pos, draw in (
            ("from", "departure", 16, c.drawString), ("to", "arrival", w - 16, c.drawRightString),
        ):
            when = datetime.fromisoformat(self.segment[moment])
            c.setFont("Helvetica-Bold", 25)
            c.setFillColor(NAVY)
            draw(pos, 36, self.segment[key])
            c.setFont("Helvetica", 10)
            c.setFillColor(SLATE)
            draw(pos, 16, when.strftime("%H:%M   /   %d %b %Y"))
        c.saveState()
        c.translate(w / 2, 44)
        c.setStrokeColor(HexColor("#829bb6"))
        c.setDash(3, 3)
        for side in (-1, 1):
            c.line(19 * side, 0, (w / 2 - 92) * side, 0)
        c.setFillColor(ORANGE)
        plane = c.beginPath()
        plane.moveTo(12, 0)
        for point in [(9, 2), (2, 2), (-5, 11), (-8, 11), (-4, 2), (-10, 1),
                      (-12, 4), (-14, 4), (-13, 0), (-14, -4), (-12, -4), (-10, -1),
                      (-4, -2), (-8, -11), (-5, -11), (2, -2), (9, -2)]:
            plane.lineTo(*point)
        plane.close()
        c.drawPath(plane, fill=1, stroke=0)
        c.restoreState()


def letterhead(trip_id, label="TRIP REFERENCE"):
    def draw(c, page):
        w, h = A4
        c.setFillColor(NAVY)
        c.rect(0, h - 78, w, 78, fill=1, stroke=0)
        c.setFillColor(ORANGE)
        c.rect(0, h - 81, w, 3, fill=1, stroke=0)
        if LOGO:
            c.drawImage(str(LOGO), 46, h - 60, 42, 42, mask="auto")
        left = 99 if LOGO else 46
        c.setFillColor(white)
        c.setFont("Helvetica-Bold", 16)
        c.drawString(left, h - 36, "Cross World")
        c.setFont("Helvetica", 10)
        c.drawString(left, h - 51, "Travel & Tourism")
        c.setFont("Helvetica-Bold", 8)
        c.setFillColor(HexColor("#ffb88b"))
        c.drawRightString(w - 46, h - 32, label)
        c.setFillColor(white)
        c.setFont("Helvetica-Bold", 12)
        c.drawRightString(w - 46, h - 51, trip_id)
        c.setStrokeColor(LINE)
        c.line(46, 67, w - 46, 67)
        c.setFillColor(NAVY)
        c.setFont("Helvetica-Bold", 9.5)
        c.drawString(46, 49, "Travel desk")
        c.setFont("Helvetica", 9.5)
        c.drawString(112, 49, "info@crossworldtravel.com    /    +44 7869 684826")
        c.setFillColor(SLATE)
        c.setFont("Helvetica", 8.5)
        c.drawString(46, 31, "Cross World Travel and Tourism    /    UK company no. 16634218")
        c.drawRightString(w - 46, 31, f"Page {page.page}")
    return draw


def render_confirmation(booking):
    output = BytesIO()
    doc = SimpleDocTemplate(output, pagesize=A4, leftMargin=40, rightMargin=40,
                            topMargin=94, bottomMargin=82, title="Flight confirmation and invoice",
                            author="Cross World Travel")
    width = doc.width - 12  # SimpleDocTemplate's frame has 6 pt inner margins.
    trip_id = trip_reference(booking.trip)
    invoice_id = booking.reference.upper()

    stationery = letterhead(trip_id, "TEST BOOKING" if booking.test else "TRIP REFERENCE")

    story = [Paragraph("Flight confirmation", ParagraphStyle(
        "title", fontName="Times-Bold", fontSize=30, leading=35, textColor=NAVY))]
    if booking.test:
        story.append(text("Test booking only. No funds collected or ticket issued.", 10, HexColor("#9a400e"), True))
    story.extend([Spacer(1, 6), text(f"Confirmed {stamp(booking.booked_at)}", 10, SLATE), Spacer(1, 15)])
    ref = booking.booking_reference
    if not ref or ref.lower().startswith("ord_"):
        ref = "Contact the travel desk"
    info = Table([
        [text(label, 8, SLATE, True) for label in ("AIRLINE", "AIRLINE REFERENCE", "TRAVELLERS")],
        [text(booking.supplier or "See itinerary", 12, bold=True), text(ref, 12, bold=True),
         text(booking.trip.travellers, 12, bold=True)],
    ], colWidths=[width * .42, width * .39, width * .19])
    info.setStyle(TableStyle([
        ("LEFTPADDING", (0, 0), (-1, -1), 0), ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LINEABOVE", (0, 0), (-1, 0), .75, LINE), ("TOPPADDING", (0, 0), (-1, 0), 10),
    ]))
    story.extend([info, heading("Itinerary")])
    segments = flight_segments(booking.itinerary)
    if segments:
        for segment in segments:
            story.extend([FlightLeg(segment, booking.supplier), Spacer(1, 6)])
    else:
        for leg in booking.journey.get("legs", []):
            story.append(text(f"{leg.get('date', '')}   {leg.get('from', '')} to {leg.get('to', '')}", 11, bold=True))
        for line in booking.itinerary.splitlines():
            story.append(text(line, 10, SLATE))

    def amount(value):
        digits = max(2, -value.normalize().as_tuple().exponent)
        return f"{booking.currency} {value:,.{digits}f}"

    rows = [
        [text("Airline fare", 11), text(amount(booking.supplier_amount), 11, right=True)],
        [text("Cross World service fee", 11), text(amount(booking.service_fee), 11, right=True)],
        [text("Test total" if booking.test else "Total paid", 12, white, True),
         text(amount(booking.amount), 13, white, True, True)],
    ]
    table = Table(rows, colWidths=[width * .55, width * .45])
    table.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("LEFTPADDING", (0, 0), (-1, -1), 14), ("RIGHTPADDING", (0, 0), (-1, -1), 14),
        ("TOPPADDING", (0, 0), (-1, -1), 9), ("BOTTOMPADDING", (0, 0), (-1, -1), 9),
        ("LINEABOVE", (0, 0), (-1, 1), .65, LINE),
        ("BACKGROUND", (0, -1), (-1, -1), NAVY),
        ("LINEBEFORE", (0, -1), (0, -1), 3, ORANGE),
    ]))
    story.append(KeepTogether([
        heading("Sample invoice" if booking.test else "Paid invoice"),
        text(f"Invoice number   {invoice_id}", 9, SLATE),
        text(f"Payment recorded   {stamp(booking.paid_at)}", 9, SLATE),
        Spacer(1, 11), table, Spacer(1, 16),
        text("Keep this sample for testing only." if booking.test else
             "Check in with your airline using the airline reference and your surname. "
             "You will need a boarding pass to travel.", 9.5, SLATE),
    ]))
    doc.build(story, onFirstPage=stationery, onLaterPages=stationery)
    return output.getvalue()


@endpoint("GET", private=True)
def confirmation_pdf(request, data, trip_id):
    booking = DuffelFlightBooking.objects.select_related("trip").filter(
        trip_id=trip_id, trip__owner=request.actor, owner=request.actor,
        status=DuffelFlightBooking.Status.BOOKED, paid_at__isnull=False, booked_at__isnull=False, payment_alert="",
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
