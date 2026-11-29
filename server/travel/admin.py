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
    FlightTicket,
    Message,
    MessageMedia,
    PublishedFlight,
    Quote,
    QuotePayment,
    Trip,
)
from .payments import enabled as payments_enabled, installed as payments_installed, quote_payment, test_mode

admin.site.site_header = "Cross World · Travel desk"
admin.site.site_title = "Travel desk"


class QuoteForm(forms.ModelForm):
    collect_online = forms.BooleanField(
        required=False,
        label="Collect this total through Flutterwave",
        help_text="Include what is covered and the cancellation and refund terms in the quote details.",
    )

    class Meta:
        model = Quote
        fields = ["trip", "amount", "currency", "valid_until", "details", "collect_online"]

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        field = self.fields["collect_online"]
        if not payments_enabled() or self.instance.pk and not self.instance._state.adding:
            field.disabled = True
            field.widget = forms.HiddenInput()
        elif test_mode():
            field.label = "Enable Flutterwave test checkout"
            field.help_text = "Use a test request. No money will be collected or booking confirmed."

    def clean(self):
        values = super().clean()
        trip = values.get("trip")
        if trip:
            Trip.objects.select_for_update().get(pk=trip.pk)
            if trip.quotes.filter(accepted__isnull=False).exists():
                raise forms.ValidationError("This traveller already accepted a quote.")
        if values.get("valid_until") and values["valid_until"] < timezone.localdate():
            raise forms.ValidationError("Choose a current or future expiry date.")
        if values.get("collect_online") and values.get("currency") not in settings.FLUTTERWAVE_CURRENCIES:
            self.add_error("currency", "Choose a currency enabled for Flutterwave.")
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

    def save_model(self, request, obj, form, change):
        super().save_model(request, obj, form, change)
        if not change and form.cleaned_data.get("collect_online"):
            QuotePayment.objects.create(quote=obj, amount=obj.amount, currency=obj.currency, test=test_mode())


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
        return super().get_queryset(request).select_related("media").defer("media__content")

    def get_fields(self, request, obj=None):
        return ["trip", "body", "media_preview"] if obj else ["trip", "body"]

    @admin.display(description="Message")
    def preview(self, obj):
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


@admin.register(Trip)
class TripAdmin(admin.ModelAdmin):
    list_display = ["destination", "service", "owner", "departure", "created"]
    list_filter = ["service", "attachment_requested"]
    search_fields = ["destination", "owner__email", "=id"]
    fields = [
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
        "ticket_link",
        "attachment_requested",
        "attachment_link",
    ]
    readonly_fields = [f for f in fields if f != "attachment_requested"]

    def has_add_permission(self, request):
        return False

    def get_urls(self):
        return [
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
