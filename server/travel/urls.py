from django.conf import settings
from django.contrib import admin
from django.http import HttpResponse
from django.urls import include, path
from django.utils.html import escape
from django.views.decorators.csrf import csrf_exempt

from . import (
    api,
    cron,
    feedback,
    flight_booking,
    flight_documents,
    trip_documents,
    google_sign_in,
    offers,
    payments,
    profile,
    search,
    discovery,
    stays,
    stripe_checkout,
    trips,
)
from .deployment import redirect_legacy_page


def shell(request):
    redirect = redirect_legacy_page(request)
    if redirect:
        return redirect
    index = settings.DIST / "index.html"
    if not index.is_file():
        return HttpResponse("Build the mobile client to serve this page.", status=503)
    html = index.read_text(encoding="utf-8").replace(
        "__TRAVEL_PUBLIC_ORIGIN__", escape(settings.PUBLIC_ORIGIN)
    ).replace("__TRAVEL_PAGE_URL__", escape(settings.PUBLIC_ORIGIN + request.path))
    response = HttpResponse(html, content_type="text/html; charset=utf-8")
    response["Cache-Control"] = "no-store"
    return response


endpoints = [
    ("destinations", discovery.destinations),
    ("flight-display-rate", discovery.display_rate),
    ("flight-search", search.flights),
    ("flight-explore", search.flight_explore),
    ("flight-bookings/start", flight_booking.start),
    ("flight-bookings/<uuid:booking_id>/check", flight_booking.check),
    ("stays/suggestions", stays.suggestions),
    ("stays/search", stays.search),
    ("stays/rates", stays.rates),
    ("stays/bookings/start", stays.start),
    ("stays/bookings/<uuid:booking_id>/check", stays.check),
    ("approval-countries", search.approval_countries),
    ("approval-price", trips.approval_price),
    ("approval", trips.create_approval),
    ("session", api.session),
    ("login", api.sign_in),
    ("activate", api.activate_invite),
    ("google/exchange", google_sign_in.exchange_device_grant),
    ("logout", api.sign_out),
    ("email", api.send_link),
    ("password", api.set_password),
    ("delete", api.delete_account),
    ("profile", profile.details),
    ("profile/update", profile.update_details),
    ("profile/password", profile.change_password),
    ("profile/payments", profile.payments),
    ("profile/photo", profile.photo),
    ("profile/photo/update", profile.update_photo),
    ("profile/photo/remove", profile.remove_photo),
    ("offers", offers.published),
    ("feedback", feedback.current),
    ("feedback/save", feedback.save),
    ("trips", trips.list_trips),
    ("trips/create", trips.create_trip),
    ("trips/create-with-passport", trips.create_trip_with_passport),
    ("trips/<uuid:trip_id>", trips.detail),
    ("trips/<uuid:trip_id>/document/email", trips.email_document),
    ("trips/<uuid:trip_id>/document", trip_documents.trip_document),
    ("trips/<uuid:trip_id>/document.pdf", trip_documents.trip_document),
    ("trips/<uuid:trip_id>/flight-document", flight_documents.confirmation_pdf),
    ("trips/<uuid:trip_id>/flight-document.pdf", flight_documents.confirmation_pdf),
    ("trips/<uuid:trip_id>/accept", trips.accept),
    ("trips/<uuid:trip_id>/payment/start", payments.begin),
    ("trips/<uuid:trip_id>/payment/check", payments.check),
    ("trips/<uuid:trip_id>/messages", trips.message),
    ("trips/<uuid:trip_id>/messages/media", trips.send_message_media),
    ("trips/<uuid:trip_id>/messages/<int:message_id>/media", trips.get_message_media),
    ("trips/<uuid:trip_id>/history", trips.history),
    ("trips/<uuid:trip_id>/attachment", trips.attach),
]

# Device requests reject cookies and authenticate with an explicitly attached bearer token.
web = [path(route, view) for route, view in endpoints]
device = [path(route, csrf_exempt(view)) for route, view in endpoints]
urlpatterns = [
    path("auth/google/start", google_sign_in.begin),
    path("auth/google/callback", google_sign_in.callback),
    path("auth/google/finish", google_sign_in.finish),
    path("payments/stripe/return/<uuid:trip_id>", payments.return_to_trip, name="stripe-return"),
    path("payments/stripe/flight-return/<uuid:booking_id>", flight_booking.return_to_booking, name="stripe-flight-return"),
    path("payments/stripe/stay-return/<uuid:booking_id>", stays.return_to_stay, name="stripe-stay-return"),
    path("payments/stripe/device-return", stripe_checkout.device_return, name="stripe-device-return"),
    path("payments/stripe/webhook", stripe_checkout.webhook),
    path("payments/flutterwave/return/<uuid:trip_id>", payments.return_to_trip, name="flutterwave-return"),
    path("payments/flutterwave/flight-return/<uuid:booking_id>", flight_booking.return_to_booking, name="flutterwave-flight-return"),
    path("payments/flutterwave/stay-return/<uuid:booking_id>", stays.return_to_stay, name="flutterwave-stay-return"),
    path("payments/flutterwave/webhook", payments.webhook),
    path("internal/cron/mail", cron.mail),
    path("internal/cron/prune", cron.prune),
    path("staff/", admin.site.urls),
    path("api/", include(web)),
    path("mobile/", include(device)),
] + [path(route, shell) for route in ("", "delete-account", "privacy", "terms")]
