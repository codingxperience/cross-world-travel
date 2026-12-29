import hashlib
from uuid import uuid4

from django import forms
from django.conf import settings
from django.contrib import admin, messages
from django.http import Http404, HttpResponse
from django.templatetags.static import static
from django.urls import path, reverse
from django.utils import timezone
from django.utils.html import format_html

from . import trips
from .api import Invalid
from .traveller_mail import notify
from .media import message_media_response, read_approval_pdf
from .models import (
    AppRating,
    ApprovalCountry,
    Attachment,
    Confirmation,
    DuffelFlightBooking,
    DuffelStayBooking,
    EgyptApprovalApplication,
    EgyptApprovalPrice,
    FlightTicket,
    Message,
    MessageMedia,
    PublishedFlight,
    Quote,
    QuotePayment,
    TravelOffer,
    Trip,
    TripPassportPhoto,
    TripStatusUpdate,
)
from .payments import add_online_payment, currencies as payment_currencies, enabled as payments_enabled, installed as payments_installed, quote_payment, test_mode
from .request_status import APPLICATION_SERVICES, reference, reference_prefix, stage_choices

admin.site.site_header = "Cross World · Travel desk"
admin.site.site_title = "Travel desk"


class QuoteForm(forms.ModelForm):
    class Meta:
        model = Quote
        fields = ["trip", "amount", "currency", "valid_until", "details"]
        help_texts = {"details": "Include what is covered and the cancellation and refund terms."}

    def clean(self):
        values = super().clean()
        trip = values.get("trip")
        if trip:
            Trip.objects.select_for_update().get(pk=trip.pk)
            if trip.quotes.filter(accepted__isnull=False).exists():
                raise forms.ValidationError("This traveller already accepted a quote.")
        if values.get("valid_until") and values["valid_until"] < timezone.localdate():
            raise forms.ValidationError("Choose a current or future expiry date.")
        return values


class ImmutableAdmin(admin.ModelAdmin):
    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Quote)
class QuoteAdmin(ImmutableAdmin):
    form = QuoteForm
    list_display = ["trip", "amount", "currency", "valid_until", "accepted"]
    autocomplete_fields = ["trip"]
    readonly_fields = ["checkout_information"]
    fields = [*QuoteForm.Meta.fields, "checkout_information"]

    @admin.display(description="Payment")
    def checkout_information(self, quote):
        if quote and not quote._state.adding:
            payment = quote_payment(quote)
            if payment:
                processor = settings.PAYMENT_PROVIDER if payment.status == "ready" else payment.processor
                return processor.title() + (" test checkout" if payment.test else " checkout")
            return "Arranged through the travel desk"
        if payments_enabled():
            currencies = ", ".join(sorted(payment_currencies()))
            if test_mode():
                return f"New {currencies} quotes automatically include {settings.PAYMENT_PROVIDER.title()} test checkout. Use a test request. No money is collected."
            return f"New {currencies} quotes automatically include {settings.PAYMENT_PROVIDER.title()} checkout. Other currencies are arranged through the desk."
        return "Arranged through the travel desk"

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        if not change:
            add_online_payment(obj)


@admin.register(EgyptApprovalPrice)
class EgyptApprovalPriceAdmin(ImmutableAdmin):
    list_display = ["current_fee", "currency", "published"]
    fields = ["amount", "currency"]
    list_display_links = None

    def get_list_display(self, request):
        if trips.egypt_approval_currency_available():
            return self.list_display
        return ["current_fee", "published"]

    def get_fields(self, request, obj=None):
        if trips.egypt_approval_currency_available():
            return self.fields
        return ["amount"]

    def get_queryset(self, request):
        rows = super().get_queryset(request)
        if trips.egypt_approval_currency_available():
            return rows
        # The rolling release may run against the old USD-only table. Deferring
        # the new field is not enough: Meta.ordering still mentions currency.
        return rows.defer("currency").order_by("-id")

    def changelist_view(self, request, extra_context=None):
        if not trips.egypt_approval_currency_available():
            self.message_user(
                request,
                "GBP pricing is paused until the database upgrade is applied. The existing USD fee remains active.",
                level=messages.WARNING,
            )
        return super().changelist_view(request, extra_context)

    def has_add_permission(self, request):
        return trips.egypt_approval_currency_available() and super().has_add_permission(request)

    @admin.display(description="Service fee")
    def current_fee(self, obj):
        return f"{obj.amount} {obj.currency if trips.egypt_approval_currency_available() else 'USD'}"

    def get_form(self, request, obj=None, **kwargs):
        form = super().get_form(request, obj, **kwargs)
        if "amount" in form.base_fields:
            form.base_fields["amount"].help_text = "Publish a fee for the selected currency. Add a separate price for each currency. The newest price for that currency applies to new applications."
        return form


@admin.register(QuotePayment)
class PaymentAdmin(ImmutableAdmin):
    list_display = ["reference", "processor", "payment_alert", "travel_request", "amount", "currency", "test", "status", "paid_at"]
    list_filter = ["processor", "test", "status", "payment_alert", "currency"]
    readonly_fields = ["reference", "processor", "stripe_session_id", "payment_alert", "quote", "amount", "currency", "test", "status", "provider_id", "stripe_payment_intent", "created", "started", "paid_at"]
    fields = readonly_fields
    search_fields = ["=id", "=stripe_session_id", "=stripe_payment_intent", "quote__trip__owner__email", "quote__trip__destination"]
    list_select_related = ["quote__trip"]

    @admin.display(description="Travel request")
    def travel_request(self, payment):
        return payment.quote.trip if payment.quote_id else "Account deleted"

    def get_search_results(self, request, queryset, search_term):
        return super().get_search_results(request, queryset, search_term.removeprefix("cwt-"))

    def has_view_permission(self, request, obj=None):
        return payments_installed() and request.user.has_perm("travel.view_quote")

    def has_add_permission(self, request):
        return False

    def has_module_permission(self, request):
        return self.has_view_permission(request)


@admin.register(DuffelFlightBooking)
class DuffelFlightBookingAdmin(ImmutableAdmin):
    list_display = ["reference", "processor", "payment_alert", "traveller", "route", "customer_total", "supplier_cost", "agency_fee", "currency", "test", "status", "provider_id", "stripe_payment_intent", "duffel_order_id", "booking_reference", "created"]
    list_filter = ["processor", "test", "status", "payment_alert", "currency"]
    readonly_fields = [
        "reference", "processor", "stripe_session_id", "payment_alert", "traveller", "trip", "offer_id", "amount", "supplier_amount", "service_fee", "currency", "test",
        "status", "provider_id", "stripe_payment_intent", "duffel_order_id", "booking_reference", "supplier",
        "itinerary", "failure_reason", "created", "started", "paid_at", "booked_at",
    ]
    fields = readonly_fields
    search_fields = ["=id", "=stripe_session_id", "=stripe_payment_intent", "=provider_id", "owner__email", "trip__destination", "booking_reference", "duffel_order_id"]
    list_select_related = ["owner", "trip"]

    @admin.display(description="Reference")
    def reference(self, booking):
        return booking.reference

    @admin.display(description="Traveller")
    def traveller(self, booking):
        return booking.owner.email if booking.owner_id else "Account deleted"

    @admin.display(description="Route")
    def route(self, booking):
        legs = booking.journey.get("legs", []) if isinstance(booking.journey, dict) else []
        if legs:
            return " → ".join([legs[0].get("from", ""), legs[-1].get("to", "")])
        return booking.trip.destination if booking.trip_id else "—"

    @admin.display(description="Customer total", ordering="amount")
    def customer_total(self, booking):
        return booking.amount

    @admin.display(description="Duffel fare", ordering="supplier_amount")
    def supplier_cost(self, booking):
        return booking.supplier_amount

    @admin.display(description="CWT fee", ordering="service_fee")
    def agency_fee(self, booking):
        return booking.service_fee

    def get_search_results(self, request, queryset, search_term):
        return super().get_search_results(request, queryset, search_term.removeprefix("cwtf-"))

    def has_add_permission(self, request):
        return False


@admin.register(DuffelStayBooking)
class DuffelStayBookingAdmin(ImmutableAdmin):
    list_display = ["reference", "processor", "payment_alert", "traveller", "accommodation", "customer_total", "due_at_property", "currency", "test", "status", "provider_id", "stripe_payment_intent", "duffel_booking_id", "booking_reference", "created"]
    list_filter = ["processor", "test", "status", "payment_alert", "currency"]
    readonly_fields = [
        "reference", "processor", "stripe_session_id", "payment_alert", "traveller", "trip", "search_result_id", "rate_id", "quote_id",
        "accommodation", "destination", "check_in", "check_out", "adults", "rooms",
        "amount", "due_at_accommodation_amount", "due_at_accommodation_currency", "currency",
        "check_in_information", "key_collection_instructions",
        "test", "status", "provider_id", "stripe_payment_intent", "duffel_booking_id", "booking_reference",
        "failure_reason", "created", "started", "paid_at", "booked_at",
    ]
    fields = readonly_fields
    search_fields = ["=id", "=stripe_session_id", "=stripe_payment_intent", "=provider_id", "owner__email", "trip__destination", "accommodation", "booking_reference", "duffel_booking_id"]
    list_select_related = ["owner", "trip"]

    @admin.display(description="Payment reference")
    def reference(self, booking):
        return booking.reference

    @admin.display(description="Traveller")
    def traveller(self, booking):
        return booking.owner.email if booking.owner_id else "Account deleted"

    @admin.display(description="Customer total", ordering="amount")
    def customer_total(self, booking):
        return booking.amount

    @admin.display(description="Due at property", ordering="due_at_accommodation_amount")
    def due_at_property(self, booking):
        if booking.due_at_accommodation_amount is None:
            return "Not provided"
        return f"{booking.due_at_accommodation_currency} {booking.due_at_accommodation_amount}"

    def get_search_results(self, request, queryset, search_term):
        return super().get_search_results(request, queryset, search_term.removeprefix("cwts-"))

    def has_add_permission(self, request):
        return False


@admin.register(Message)
class MessageAdmin(ImmutableAdmin):
    list_display = ["trip", "preview", "staff", "created"]
    list_filter = ["staff", "created"]
    search_fields = ["body", "trip__destination", "trip__owner__email"]
    list_per_page = 30
    autocomplete_fields = ["trip"]
    readonly_fields = ["media_preview"]

    def get_queryset(self, request):
        return super().get_queryset(request).select_related("media", "status_update").defer("media__content")

    def get_fields(self, request, obj=None):
        return ["trip", "body", "media_preview"] if obj else ["trip", "body"]

    @admin.display(description="Message")
    def preview(self, obj):
        if hasattr(obj, "status_update"):
            return obj.status_update.get_stage_display()
        return obj.media.get_kind_display() if hasattr(obj, "media") else obj.body[:90]

    @admin.display(description="Attachment")
    def media_preview(self, obj):
        if not hasattr(obj, "media"):
            return "—"
        url = reverse("admin:travel_message_media", args=[obj.pk])
        if obj.media.kind == "voice":
            return format_html('<audio controls preload="none" src="{}"></audio>', url)
        if obj.media.kind == "pdf":
            return format_html('<a href="{}">Download PDF</a>', url)
        return format_html('<a href="{}" target="_blank" rel="noreferrer">Open photo</a>', url)

    def get_urls(self):
        return [
            path(
                "<int:message_id>/media/",
                self.admin_site.admin_view(self.serve_media),
                name="travel_message_media",
            )
        ] + super().get_urls()

    def serve_media(self, request, message_id):
        if not self.has_view_permission(request):
            raise Http404
        media = MessageMedia.objects.filter(pk=message_id).first()
        if not media:
            raise Http404
        return message_media_response(media.kind, media.content)

    def save_model(self, request, obj, form, change):
        obj.staff = True
        super().save_model(request, obj, form, change)


class TripStatusForm(forms.ModelForm):
    update_stage = forms.ChoiceField(required=False, label="Update status")
    update_note = forms.CharField(
        required=False, max_length=1000, label="Note to traveller",
        widget=forms.Textarea(attrs={"rows": 3}),
        help_text="Optional. Send this note with a status update or an approval PDF in Support.",
    )
    approval_pdf = forms.FileField(
        required=False, label="Send PDF to traveller",
        widget=forms.ClearableFileInput(attrs={"accept": "application/pdf,.pdf"}),
        help_text="Choose an Egypt approval PDF up to 3 MB. Saving sends it to this traveller’s Support conversation.",
    )

    class Meta:
        model = Trip
        fields = ["attachment_requested"]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["update_stage"].choices = [("", "Keep current status"), *stage_choices(self.instance.service)]

    def clean_approval_pdf(self):
        source = self.cleaned_data.get("approval_pdf")
        if not source:
            return None
        if self.instance.service != "approval":
            raise forms.ValidationError("A PDF can only be sent on an Egypt security approval request.")
        try:
            content = read_approval_pdf(source)
        except Invalid as error:
            raise forms.ValidationError(error.message) from None
        return content, hashlib.sha256(content).hexdigest()

    def clean(self):
        values = super().clean()
        stage = values.get("update_stage")
        pdf = values.get("approval_pdf")
        if values.get("update_note") and not stage and not pdf:
            self.add_error("update_stage", "Choose the status to send with this note.")
        if stage or pdf:
            Trip.objects.select_for_update().get(pk=self.instance.pk)
        if self.instance.service == "approval" and stage in ("review", "approved"):
            updates = TripStatusUpdate.objects.filter(message__trip=self.instance)
            verified = updates.filter(stage="documents").order_by("message_id").values_list("message_id", flat=True).first()
            if not verified:
                self.add_error("update_stage", "Record Documents verified before moving this application forward.")
            elif stage == "approved" and not updates.filter(stage="review", message_id__gt=verified).exists():
                self.add_error("update_stage", "Record Under review with the authority before marking this application approved.")
            elif stage == "approved" and not pdf and not MessageMedia.objects.filter(
                message__trip=self.instance, message__staff=True, kind="pdf",
            ).exists():
                self.add_error("update_stage", "Attach the authority’s approval PDF before marking this application approved.")
        if stage and self.instance.service not in APPLICATION_SERVICES and Confirmation.objects.filter(trip=self.instance).exists():
            self.add_error("update_stage", "This booking is confirmed. Send further details through Messages.")
        if pdf and MessageMedia.objects.filter(
            message__trip=self.instance, message__staff=True, kind="pdf", digest=pdf[1],
        ).exists():
            self.add_error("approval_pdf", "This PDF is already in the traveller’s conversation.")
        return values


@admin.register(Trip)
class TripAdmin(admin.ModelAdmin):
    form = TripStatusForm
    list_display = ["destination", "service", "owner", "departure", "created"]
    list_filter = ["service", "attachment_requested"]
    search_fields = ["destination", "owner__email", "=id"]
    fields = [
        "request_reference",
        "last_desk_update",
        "update_stage",
        "update_note",
        "approval_pdf",
        "last_approval_pdf",
        "quote_link",
        "id",
        "owner",
        "service",
        "destination",
        "travellers",
        "departure",
        "rooms",
        "phone",
        "preferred_currency",
        "flight_search",
        "approval_applicant",
        "ticket_link",
        "passport_photo_link",
        "attachment_requested",
        "attachment_link",
    ]
    readonly_fields = [f for f in fields if f not in {"attachment_requested", "update_stage", "update_note", "approval_pdf"}]

    @admin.display(description="Request reference")
    def request_reference(self, trip):
        return reference(trip)

    @admin.display(description="Last desk update")
    def last_desk_update(self, trip):
        latest = TripStatusUpdate.objects.filter(message__trip=trip).order_by("-message_id").first()
        return latest.get_stage_display() if latest else "Request received"

    @admin.display(description="Quote")
    def quote_link(self, trip):
        accepted = trip.quotes.filter(accepted__isnull=False).first()
        if accepted:
            return format_html('<a href="{}">View accepted quote</a>', reverse("admin:travel_quote_change", args=[accepted.pk]))
        return format_html('<a href="{}?trip={}">Create quote</a>', reverse("admin:travel_quote_add"), trip.pk)

    def get_search_results(self, request, queryset, search_term):
        prefix = reference_prefix(search_term.strip())
        if prefix:
            return queryset.filter(id__istartswith=prefix), False
        return super().get_search_results(request, queryset, search_term)

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        stage = form.cleaned_data.get("update_stage")
        pdf = form.cleaned_data.get("approval_pdf")
        if not stage and not pdf:
            return
        note = form.cleaned_data["update_note"]
        if stage and not pdf and not note and TripStatusUpdate.objects.filter(
            message__trip=obj,
        ).order_by("-message_id").values_list("stage", flat=True).first() == stage:
            return
        message = Message.objects.create(trip=obj, body=note, staff=True)
        if stage:
            TripStatusUpdate.objects.create(message=message, stage=stage, updated_by=request.user)
        if pdf:
            content, checksum = pdf
            MessageMedia.objects.create(
                message=message, kind="pdf", client_id=uuid4(), digest=checksum, content=content,
            )
        if stage in (TripStatusUpdate.Stage.APPROVED, TripStatusUpdate.Stage.DECLINED):
            notify(obj, "decision", message=message)
        elif pdf:
            notify(obj, "document", message=message)

    def has_add_permission(self, request):
        return False

    def get_fields(self, request, obj=None):
        fields = super().get_fields(request, obj)
        excluded = set()
        if not obj or obj.service != "approval":
            excluded.update({"approval_applicant", "ticket_link", "approval_pdf", "last_approval_pdf"})
        if not request.user.has_perm("travel.view_flightticket"):
            excluded.update({"approval_applicant", "ticket_link"})
        if not request.user.has_perm("travel.view_trippassportphoto"):
            excluded.add("passport_photo_link")
        if not request.user.has_perm("travel.view_message"):
            excluded.add("last_approval_pdf")
        return [field for field in fields if field not in excluded]

    def get_urls(self):
        return [
            path(
                "<uuid:trip_id>/approval-document/<str:kind>/",
                self.admin_site.admin_view(self.approval_document),
                name="travel_approval_document",
            ),
            path(
                "<uuid:trip_id>/ticket/",
                self.admin_site.admin_view(self.ticket),
                name="travel_ticket",
            ),
            path(
                "<uuid:trip_id>/photo/",
                self.admin_site.admin_view(self.photo),
                name="travel_photo",
            ),
            path(
                "<uuid:trip_id>/passport-photo/",
                self.admin_site.admin_view(self.passport_photo),
                name="travel_passport_photo",
            ),
        ] + super().get_urls()

    @admin.display(description="Latest PDF sent")
    def last_approval_pdf(self, trip):
        message = trip.messages.filter(staff=True, media__kind="pdf").order_by("-id").values("id", "created").first()
        if not message:
            return "—"
        return format_html(
            '<a href="{}">Download sent PDF</a> · {}',
            reverse("admin:travel_message_media", args=[message["id"]]), timezone.localtime(message["created"]),
        )

    @admin.display(description="Passport photo")
    def passport_photo_link(self, trip):
        if not TripPassportPhoto.objects.filter(trip=trip).exists():
            return "—"
        return format_html('<a href="{}">Download passport photo</a>', reverse("admin:travel_passport_photo", args=[trip.pk]))

    def passport_photo(self, request, trip_id):
        if not self.has_view_permission(request) or not request.user.has_perm("travel.view_trippassportphoto"):
            raise Http404
        image = TripPassportPhoto.objects.filter(trip_id=trip_id).values_list("image", flat=True).first()
        if image is None:
            raise Http404
        return HttpResponse(
            bytes(image), content_type="image/jpeg",
            headers={"Cache-Control": "private, no-store", "Content-Disposition": 'attachment; filename="passport-photo.jpg"'},
        )

    @admin.display(description="Egypt approval applicant")
    def approval_applicant(self, trip):
        applicant = (
            EgyptApprovalApplication.objects.select_related("guardian")
            .defer("passport_scan", "personal_photo").filter(trip=trip).first()
        )
        if not applicant:
            return "—"
        summary = format_html(
            '{} · {} · {} · {}<br><a href="{}">Passport scan</a> · <a href="{}">Personal photo</a>',
            applicant.applicant, applicant.passport_number, applicant.birth_date,
            applicant.get_purpose_display(),
            reverse("admin:travel_approval_document", args=[trip.pk, "passport"]),
            reverse("admin:travel_approval_document", args=[trip.pk, "photo"]),
        )
        guardian = getattr(applicant, "guardian", None)
        if not guardian:
            return summary
        return format_html(
            '{}<br><strong>{}</strong><br>{} · {} · {}<br>{} {}<br>{} {}',
            summary, "Submitted for an accompanied child",
            guardian.full_name, guardian.get_relationship_display(), guardian.birth_date,
            "Accompanying adult:", guardian.accompanying_adult or guardian.full_name,
            "Declaration confirmed:", timezone.localtime(guardian.confirmed_at),
        )

    def approval_document(self, request, trip_id, kind):
        if not self.has_view_permission(request) or not request.user.has_perm("travel.view_flightticket"):
            raise Http404
        field = {"passport": "passport_scan", "photo": "personal_photo"}.get(kind)
        if not field:
            raise Http404
        image = EgyptApprovalApplication.objects.filter(trip_id=trip_id).values_list(field, flat=True).first()
        if not image:
            raise Http404
        response = HttpResponse(bytes(image), content_type="image/jpeg")
        response["Content-Disposition"] = f'attachment; filename="egypt-approval-{kind}.jpg"'
        response["Cache-Control"] = "private, no-store"
        return response

    def ticket_link(self, obj):
        ticket = FlightTicket.objects.filter(trip=obj).only("nationality").first()
        return (
            format_html(
                '<a href="{}">Flight ticket · {}</a>',
                reverse("admin:travel_ticket", args=[obj.pk]),
                ticket.nationality,
            )
            if ticket
            else "—"
        )

    def ticket(self, request, trip_id):
        if not self.has_view_permission(request) or not request.user.has_perm(
            "travel.view_flightticket"
        ):
            raise Http404
        ticket = FlightTicket.objects.filter(trip_id=trip_id).first()
        if not ticket:
            raise Http404
        response = HttpResponse(bytes(ticket.image), content_type="image/jpeg")
        response["Content-Disposition"] = 'attachment; filename="flight-ticket.jpg"'
        response["Cache-Control"] = "private, no-store"
        return response

    def attachment_link(self, obj):
        if obj and Attachment.objects.filter(trip=obj).exists():
            return format_html(
                '<a href="{}">Download submitted image</a>',
                reverse("admin:travel_photo", args=[obj.pk]),
            )
        return "No image submitted"

    def photo(self, request, trip_id):
        if not self.has_view_permission(request) or not request.user.has_perm(
            "travel.view_attachment"
        ):
            raise Http404
        attachment = Attachment.objects.filter(trip_id=trip_id).first()
        if not attachment:
            raise Http404
        response = HttpResponse(bytes(attachment.image), content_type="image/jpeg")
        response["Content-Disposition"] = 'attachment; filename="travel-image.jpg"'
        return response


class ConfirmationForm(forms.ModelForm):
    class Meta:
        model = Confirmation
        fields = ["trip", "supplier", "reference", "itinerary"]

    def clean_trip(self):
        trip = self.cleaned_data["trip"]
        Trip.objects.select_for_update().get(pk=trip.pk)
        quote = trip.quotes.filter(accepted__isnull=False).first()
        if not quote:
            raise forms.ValidationError(
                "Record a supplier confirmation after the traveller accepts a quote."
            )
        payment = quote_payment(quote)
        if payment and payment.test:
            raise forms.ValidationError("A test payment cannot confirm a supplier booking.")
        if payment and (payment.status != QuotePayment.Status.PAID or payment.payment_alert):
            raise forms.ValidationError("Verify payment and resolve any payment alerts before recording the confirmation.")
        return trip


@admin.register(Confirmation)
class ConfirmationAdmin(ImmutableAdmin):
    form = ConfirmationForm
    autocomplete_fields = ["trip"]
    list_display = ["trip", "supplier", "created"]

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        if not change:
            notify(obj.trip, "booked")


admin.site.register(ApprovalCountry)


@admin.register(PublishedFlight)
class FlightAdmin(admin.ModelAdmin):
    list_display = [
        "number",
        "origin",
        "destination",
        "date",
        "departure",
        "cabin",
        "stops",
        "published",
    ]
    list_filter = ["published", "cabin", "date"]


class TravelOfferPhotoWidget(forms.RadioSelect):
    template_name = "admin/widgets/travel_offer_photo_select.html"
    photo_files = {
        "cairo": "cairo.webp",
        "makkah": "makkah.webp",
        "madinah": "madinah.webp",
        "zanzibar": "zanzibar.webp",
        "istanbul": "istanbul.webp",
        "dubai": "dubai.webp",
        "marrakech": "marrakech.webp",
        "capetown": "capetown.webp",
        "sharm": "sharm.webp",
        "nile": "nile.webp",
        "maldives": "maldives.webp",
    }

    def get_context(self, name, value, attrs):
        context = super().get_context(name, value, attrs)
        for _group_name, options, _group_index in context["widget"]["optgroups"]:
            for option in options:
                choice = option["value"]
                choice = getattr(choice, "value", choice)
                filename = self.photo_files.get(str(choice))
                option["image_url"] = static(f"travel/admin/offers/{filename}") if filename else ""
        return context


class TravelOfferForm(forms.ModelForm):
    class Meta:
        model = TravelOffer
        fields = "__all__"
        widgets = {
            "image": TravelOfferPhotoWidget,
            "summary": forms.Textarea(attrs={"rows": 4}),
            "summary_ar": forms.Textarea(attrs={"rows": 4}),
        }


@admin.register(TravelOffer)
class TravelOfferAdmin(admin.ModelAdmin):
    form = TravelOfferForm
    change_list_template = "admin/travel/traveloffer/change_list.html"
    change_form_template = "admin/travel/traveloffer/change_form.html"
    list_display = ["title", "destination", "service", "guide_price", "valid_until", "published", "position"]
    list_editable = ["published", "position"]
    list_per_page = 12
    list_filter = ["published", "service"]
    search_fields = ["title", "destination"]
    fieldsets = [
        ("Offer details", {"fields": ["image", "title", "destination", "service", "label", "summary"]}),
        (
            "Arabic",
            {
                "fields": ["title_ar", "summary_ar", "label_ar"],
                "description": "Optional. Arabic-speaking travellers see the English text when these are empty.",
            },
        ),
        ("Price and visibility", {"fields": ["price_from", "currency", "valid_until", "position", "published"]}),
    ]

    @admin.display(description="Guide price", ordering="price_from")
    def guide_price(self, offer):
        return f"{offer.currency} {offer.price_from}" if offer.price_from is not None else "On request"

    def changelist_view(self, request, extra_context=None):
        response = super().changelist_view(request, extra_context=extra_context)
        if hasattr(response, "context_data") and response.context_data:
            change_list = response.context_data.get("cl")
            if change_list:
                gallery = []
                today = timezone.localdate()
                for offer in change_list.result_list:
                    image = TravelOfferPhotoWidget.photo_files.get(offer.image)
                    is_live = offer.published and (offer.valid_until is None or offer.valid_until >= today)
                    status = "Live" if is_live else "Ended" if offer.published and offer.valid_until and offer.valid_until < today else "Draft"
                    gallery.append({
                        "offer": offer,
                        "image_url": static(f"travel/admin/offers/{image}") if image else "",
                        "change_url": reverse("admin:travel_traveloffer_change", args=[offer.pk]),
                        "is_live": is_live,
                        "status": status,
                    })
                response.context_data["offer_gallery"] = gallery
        return response


@admin.register(AppRating)
class AppRatingAdmin(ImmutableAdmin):
    list_display = ["traveller", "stars", "platform", "updated", "short_comment"]
    list_filter = ["rating", "platform"]
    search_fields = ["user__email", "comment"]
    list_select_related = ["user"]
    fields = readonly_fields = ["traveller", "rating", "comment", "platform", "updated"]

    @admin.display(description="Traveller", ordering="user__email")
    def traveller(self, rating):
        return rating.user.email

    @admin.display(description="Rating", ordering="rating")
    def stars(self, rating):
        return "★" * rating.rating + "☆" * (5 - rating.rating)

    @admin.display(description="Comment")
    def short_comment(self, rating):
        return rating.comment if len(rating.comment) <= 80 else rating.comment[:79] + "…"

    def has_add_permission(self, request):
        return False
