from datetime import timedelta

from django import template
from django.contrib import admin
from django.db.models import Count, Q
from django.db.models.functions import TruncDate
from django.urls import reverse
from django.utils import formats, timezone

from travel.models import (
    Confirmation,
    DuffelFlightBooking,
    DuffelStayBooking,
    QuotePayment,
    TravelOffer,
    TravellerProfile,
    Trip,
)

register = template.Library()


def _staff_display_name(user):
    profile_name = TravellerProfile.objects.filter(user=user).values_list("full_name", flat=True).first()
    for value in (profile_name, user.get_full_name(), user.get_short_name()):
        if value and value.strip():
            return value.strip()
    username = user.get_username().strip()
    return username if username and "@" not in username else "Staff member"


@register.simple_tag
def desk_staff_name(user):
    return _staff_display_name(user)


@register.inclusion_tag("admin/desk_overview.html", takes_context=True)
def desk_overview(context):
    request = context["request"]
    today = timezone.localdate()
    since = today - timedelta(days=6)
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
    metrics = []
    recent = ()
    activity = []
    if can_view_trips:
        records = trips.get_queryset(request)
        url = reverse("admin:travel_trip_changelist")
        recent = records.only("id", "destination", "departure", "service").order_by("-created", "-id")[:5]
        counts = dict(
            records.filter(created__date__range=(since, today))
            .annotate(day=TruncDate("created")).values("day")
            .annotate(total=Count("pk")).values_list("day", "total")
        )
        peak = max(counts.values(), default=1)
        for offset in range(7):
            day = since + timedelta(days=offset)
            count = counts.get(day, 0)
            level = min(5, (5 * count + peak - 1) // peak) if count else 0
            activity.append({"day": day, "count": count, "label": formats.date_format(day, "D j M"), "level": level})
        destinations = list(
            records.values("destination")
            .annotate(total=Count("pk"))
            .order_by("-total", "destination")[:5]
        )
        destination_peak = destinations[0]["total"] if destinations else 1
        for destination in destinations:
            destination["level"] = min(5, (5 * destination["total"] + destination_peak - 1) // destination_peak)
        repeat_requesters = (
            records.values("owner_id")
            .annotate(request_count=Count("pk"))
            .filter(request_count__gt=1)
            .count()
        )
        metrics.extend([
            {"label": "New requests", "count": sum(counts.values()), "caption": "Last 7 days", "url": url},
            {"label": "Repeat requesters", "count": repeat_requesters,
             "caption": "More than one travel request", "url": url},
        ])
        confirmed_sources = (
            (Confirmation, {"confirmation__created__date__range": (since, today)}),
            (DuffelFlightBooking, {
                "flight_booking__status": DuffelFlightBooking.Status.BOOKED,
                "flight_booking__booked_at__date__range": (since, today),
            }),
            (DuffelStayBooking, {
                "stay_booking__status": DuffelStayBooking.Status.BOOKED,
                "stay_booking__booked_at__date__range": (since, today),
            }),
        )
        confirmed_query = Q(pk__in=[])
        can_view_confirmation_source = False
        for model, filters in confirmed_sources:
            tool = admin.site.get_model_admin(model)
            if tool.has_module_permission(request) and tool.has_view_permission(request):
                confirmed_query |= Q(**filters)
                can_view_confirmation_source = True
        if can_view_confirmation_source:
            metrics.append({
                "label": "Confirmed bookings",
                "count": records.filter(confirmed_query).distinct().count(),
                "caption": "Last 7 days",
                "url": url,
            })
    offers = admin.site.get_model_admin(TravelOffer)
    if offers.has_module_permission(request) and offers.has_view_permission(request):
        published = offers.get_queryset(request).filter(published=True)
        active = published.exclude(valid_until__lt=today).count()
        metrics.append({"label": "Live travel offers", "count": active, "caption": "Currently visible to travellers",
                        "url": reverse("admin:travel_traveloffer_changelist") + "?published__exact=1"})
    return {"request": request, "today": today, "queues": queues, "recent": recent, "can_view_trips": can_view_trips,
            "metrics": metrics, "activity": activity,
            "destinations": destinations if can_view_trips else []}


@register.simple_tag
def desk_tabs(app_list, path):
    entries = {item["object_name"]: item for app in app_list for item in app["models"]}
    tabs = []
    for name, model_names in (
        ("Bookings", ("Trip", "Confirmation", "Quote")),
        ("Offers", ("TravelOffer",)),
        ("Payments", ("DuffelFlightBooking", "DuffelStayBooking", "QuotePayment")),
        ("Support", ("Message", "AppRating")),
    ):
        links = [entries[model]["admin_url"] for model in model_names if model in entries and entries[model]["admin_url"]]
        if links:
            tabs.append({"name": name, "url": links[0], "active": any(path.startswith(link) for link in links)})
    return tabs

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
