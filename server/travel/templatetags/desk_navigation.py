from django import template
from django.contrib import admin
from django.urls import reverse
from django.utils import timezone

from travel.models import DuffelFlightBooking, DuffelStayBooking, QuotePayment, Trip

register = template.Library()


@register.inclusion_tag("admin/desk_overview.html", takes_context=True)
def desk_overview(context):
    request = context["request"]
    queues = []
    for model, label in (
        (DuffelFlightBooking, "Flight orders"),
        (DuffelStayBooking, "Stay orders"),
        (QuotePayment, "Quote payments"),
    ):
        tool = admin.site.get_model_admin(model)
        if tool.has_module_permission(request) and tool.has_view_permission(request):
            rows = tool.get_queryset(request).filter(status=model.Status.REVIEW)
            url = reverse(f"admin:travel_{model._meta.model_name}_changelist")
            queues.append({"label": label, "count": rows.count(), "url": f"{url}?status__exact=review"})

    trips = admin.site.get_model_admin(Trip)
    can_view_trips = trips.has_module_permission(request) and trips.has_view_permission(request)
    recent = (
        trips.get_queryset(request).only("id", "destination", "departure", "service")
        .order_by("-created", "-id")[:4] if can_view_trips else ()
    )
    return {"today": timezone.localdate(), "queues": queues, "recent": recent, "can_view_trips": can_view_trips}

# Django supplies only models and actions available to the signed-in staff member.
SECTIONS = (
    ("Bookings and requests", "Follow a traveller’s request from enquiry to confirmation.", {
        "Trip": "Traveller requests", "Quote": "Travel quotes",
        "Confirmation": "Supplier confirmations",
    }),
    ("Traveller support", "Reply to travellers and read their feedback.", {
        "Message": "Conversation inbox", "AppRating": "Traveller reviews",
    }),
    ("Payments and orders", "Check payments, airline orders and accommodation bookings.", {
        "QuotePayment": "Quote payments", "DuffelFlightBooking": "Flight orders",
        "DuffelStayBooking": "Stay orders",
    }),
    ("Services and pricing", "Update the services and prices shown to travellers.", {
        "EgyptApprovalPrice": "Egypt approval fees", "ApprovalCountry": "Eligible passport countries",
        "PublishedFlight": "Published flights", "TravelOffer": "Travel offers",
    }),
    ("Staff and access", "Manage accounts and their permissions.", {
        "User": "Users", "Group": "Permission groups",
    }),
)


@register.simple_tag
def desk_sections(app_list):
    models = {(app["app_label"], model["object_name"]): model
              for app in app_list for model in app["models"]}
    sections = []
    for title, description, names in SECTIONS:
        entries = []
        for name, label in names.items():
            app = "auth" if name in ("Group", "User") else "travel"
            model = models.pop((app, name), None)
            if model:
                entries.append((label, model))
        if entries:
            sections.append((title, description, entries))
    for app in app_list:
        remaining = [(model["name"], model) for (label, _), model in models.items()
                     if label == app["app_label"]]
        if remaining:
            sections.append((app["name"], "", remaining))
    return sections
