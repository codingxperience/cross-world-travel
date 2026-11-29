from django import forms
from django.conf import settings
from django.contrib import admin
from django.http import Http404, HttpResponse
from django.urls import path, reverse
from django.utils import timezone
from django.utils.html import format_html

from .media import message_media_response
from .models import (
    ApprovalCountry,
    Attachment,
    Confirmation,
    EgyptApprovalApplication,
    EgyptApprovalPrice,
    FlightTicket,
    Message,
    MessageMedia,
    PublishedFlight,
    Quote,
    QuotePayment,
    Trip,
    TripStatusUpdate,
)
from .payments import add_online_payment, enabled as payments_enabled, installed as payments_installed, quote_payment, test_mode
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
                return "Flutterwave test checkout" if payment.test else "Flutterwave checkout"
            return "Arranged through the travel desk"
        if payments_enabled():
            currencies = ", ".join(sorted(settings.FLUTTERWAVE_CURRENCIES))
            if test_mode():
                return f"New {currencies} quotes automatically include Flutterwave test checkout. Use a test request. No money is collected."
            return f"New {currencies} quotes automatically include Flutterwave checkout. Other currencies are arranged through the desk."
        return "Arranged through the travel desk"

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        if not change:
            add_online_payment(obj)


@admin.register(EgyptApprovalPrice)
class EgyptApprovalPriceAdmin(ImmutableAdmin):
    list_display = ["current_fee", "published"]
    fields = ["amount"]
    list_display_links = None

    @admin.display(description="Service fee (USD)")
    def current_fee(self, obj):
        return obj.amount

    def get_form(self, request, obj=None, **kwargs):
        form = super().get_form(request, obj, **kwargs)
        if "amount" in form.base_fields:
            form.base_fields["amount"].help_text = "Publish the current fee in USD. The newest price applies to new applications."
        return form


@admin.register(QuotePayment)
class PaymentAdmin(ImmutableAdmin):
    list_display = ["reference", "travel_request", "amount", "currency", "test", "status", "paid_at"]
    list_filter = ["test", "status", "currency"]
    readonly_fields = ["reference", "quote", "amount", "currency", "test", "status", "provider_id", "created", "started", "paid_at"]
    fields = readonly_fields
    search_fields = ["=id", "quote__trip__owner__email", "quote__trip__destination"]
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
        help_text="Optional. The selected status and this note will appear in the traveller’s Support conversation.",
    )

    class Meta:
        model = Trip
        fields = ["attachment_requested"]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.fields["update_stage"].choices = [("", "Keep current status"), *stage_choices(self.instance.service)]

    def clean(self):
        values = super().clean()
        stage = values.get("update_stage")
        if values.get("update_note") and not stage:
            self.add_error("update_stage", "Choose the status to send with this note.")
        if stage:
            Trip.objects.select_for_update().get(pk=self.instance.pk)
            if self.instance.service not in APPLICATION_SERVICES and Confirmation.objects.filter(trip=self.instance).exists():
                self.add_error("update_stage", "This booking is confirmed. Send further details through Messages.")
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
        "attachment_requested",
        "attachment_link",
    ]
    readonly_fields = [f for f in fields if f not in {"attachment_requested", "update_stage", "update_note"}]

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
        if stage:
            note = form.cleaned_data["update_note"]
            latest = TripStatusUpdate.objects.filter(message__trip=obj).order_by("-message_id").first()
            if note or not latest or latest.stage != stage:
                message = Message.objects.create(trip=obj, body=note, staff=True)
                TripStatusUpdate.objects.create(message=message, stage=stage, updated_by=request.user)

    def has_add_permission(self, request):
        return False

    def get_fields(self, request, obj=None):
        fields = super().get_fields(request, obj)
        if obj and obj.service == "approval" and request.user.has_perm("travel.view_flightticket"):
            return fields
        return [field for field in fields if field not in {"approval_applicant", "ticket_link"}]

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
        ] + super().get_urls()

    @admin.display(description="Egypt approval applicant")
    def approval_applicant(self, trip):
        applicant = EgyptApprovalApplication.objects.defer("passport_scan", "personal_photo").filter(trip=trip).first()
        if not applicant:
            return "—"
        return format_html(
            '{} · {} · {} · {}<br><a href="{}">Passport scan</a> · <a href="{}">Personal photo</a>',
            applicant.applicant, applicant.passport_number, applicant.birth_date,
            applicant.get_purpose_display(),
            reverse("admin:travel_approval_document", args=[trip.pk, "passport"]),
            reverse("admin:travel_approval_document", args=[trip.pk, "photo"]),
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
        if payment and payment.status != QuotePayment.Status.PAID:
            raise forms.ValidationError("Wait for Flutterwave to verify payment before recording the confirmation.")
        return trip


@admin.register(Confirmation)
class ConfirmationAdmin(ImmutableAdmin):
    form = ConfirmationForm
    autocomplete_fields = ["trip"]
    list_display = ["trip", "supplier", "created"]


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
