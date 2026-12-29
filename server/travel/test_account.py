import secrets
from io import BytesIO

from pypdf import PdfReader
from datetime import timedelta
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.management import call_command
from django.test import Client, TestCase
from django.utils import timezone

from .models import (
    AppRating,
    Confirmation,
    DuffelFlightBooking,
    DuffelStayBooking,
    EmailLink,
    GoogleIdentity,
    Quote,
    QuotePayment,
    TravellerProfile,
    TravelOffer,
    Trip,
)
from .security import digest


class AccountTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.secret = secrets.token_urlsafe(24)
        users = get_user_model().objects
        cls.user = users.create_user("traveller@example.test", "traveller@example.test", cls.secret)
        TravellerProfile.objects.create(
            user=cls.user, full_name="Amina Nansubuga", phone="+256772123456",
            terms_accepted_at=timezone.now(),
        )
        cls.other = users.create_user("other@example.test", "other@example.test", cls.secret)

    def setUp(self):
        self.client.force_login(self.user)
        self.today = timezone.localdate()

    def post(self, route, values, client=None, **kw):
        return (client or self.client).post(route, values, content_type="application/json", **kw)

    def device_token(self, user=None):
        response = self.post(
            "/mobile/login", {"email": (user or self.user).email, "password": self.secret}, Client()
        )
        self.assertEqual(response.status_code, 200, response.content)
        return "Bearer " + response.json()["token"]

    def trip(self, owner=None, **values):
        defaults = {
            "client_id": uuid4(), "service": "holiday", "destination": "Zanzibar",
            "departure": self.today + timedelta(days=30), "travellers": 2,
        }
        return Trip.objects.create(owner=owner or self.user, **(defaults | values))

    def quote(self, trip):
        return Quote.objects.create(
            trip=trip, amount="900.00", currency="GBP", details="Seven nights",
            valid_until=self.today + timedelta(days=5),
        )

    def flight_booking(self, **values):
        defaults = {
            "owner": self.user, "client_id": uuid4(), "offer_id": "off_0000ABC123",
            "amount": "525.00", "supplier_amount": "500.00", "service_fee": "25.00",
            "currency": "GBP", "passenger_data": "",
            "journey": {"legs": [{"from": "LHR", "to": "CAI", "date": str(self.today + timedelta(days=20))}],
                        "adults": 1, "children": 0, "infants": 0},
            "status": DuffelFlightBooking.Status.BOOKED,
        }
        return DuffelFlightBooking.objects.create(**(defaults | values))

    # Personal details

    def test_personal_details_are_private_and_complete(self):
        self.assertEqual(Client().get("/api/profile").status_code, 401)
        details = self.client.get("/api/profile").json()
        self.assertEqual(details, {
            "fullName": "Amina Nansubuga",
            "email": "traveller@example.test",
            "phone": "+256772123456",
            "memberSince": self.user.date_joined.date().isoformat(),
            "passwordSignIn": True,
            "googleSignIn": False,
        })
        token = self.device_token()
        device = Client().get("/mobile/profile", HTTP_AUTHORIZATION=token)
        self.assertEqual(device.json()["email"], "traveller@example.test")

    def test_google_account_without_a_profile_can_save_details(self):
        user = get_user_model().objects.create_user(
            "google@example.test", "google@example.test", first_name="Sam", last_name="Okello"
        )
        GoogleIdentity.objects.create(subject="google-subject-1", user=user)
        browser = Client()
        browser.force_login(user)
        details = browser.get("/api/profile").json()
        self.assertEqual(details["fullName"], "Sam Okello")
        self.assertEqual(details["phone"], "")
        self.assertFalse(details["passwordSignIn"])
        self.assertTrue(details["googleSignIn"])

        saved = self.post("/api/profile/update", {"fullName": "Samuel Okello", "phone": ""}, browser)
        self.assertEqual(saved.status_code, 200, saved.content)
        self.assertEqual(saved.json()["fullName"], "Samuel Okello")
        profile = TravellerProfile.objects.get(user=user)
        self.assertIsNone(profile.terms_accepted_at)
        self.assertEqual(browser.get("/api/session").json()["fullName"], "Samuel Okello")

    def test_details_update_validates_every_field(self):
        cases = [
            ({"fullName": "Amina", "phone": "", "email": "new@example.test"}, "Check the fields and try again."),
            ({"fullName": "A", "phone": ""}, "Enter your full name."),
            ({"fullName": "Amina\nNansubuga", "phone": ""}, "Enter your full name."),
            ({"fullName": 7, "phone": ""}, "Enter your full name."),
            ({"fullName": "Amina", "phone": "0772123456"}, "Enter a valid mobile number with its country calling code."),
            ({"fullName": "Amina", "phone": 256772123456}, "Enter a valid mobile number with its country calling code."),
        ]
        for values, message in cases:
            with self.subTest(values=values):
                response = self.post("/api/profile/update", values)
                self.assertEqual(response.status_code, 400)
                self.assertEqual(response.json()["error"], message)
        self.assertEqual(TravellerProfile.objects.get(user=self.user).full_name, "Amina Nansubuga")

        saved = self.post("/api/profile/update", {"fullName": "  Amina N. Okot ", "phone": "+447700900123"})
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.json()["fullName"], "Amina N. Okot")
        self.assertEqual(saved.json()["phone"], "+447700900123")
        cleared = self.post("/api/profile/update", {"fullName": "Amina N. Okot", "phone": ""})
        self.assertEqual(cleared.json()["phone"], "")
        self.assertEqual(self.post("/api/profile/update", {"fullName": "Amina", "phone": ""}, Client()).status_code, 401)

    # Password

    def test_password_change_keeps_this_browser_and_ends_other_sessions(self):
        other_browser = Client()
        self.post("/api/login", {"email": self.user.email, "password": self.secret}, other_browser)
        token = self.device_token()
        chosen = secrets.token_urlsafe(24)

        response = self.post("/api/profile/password", {"currentPassword": self.secret, "newPassword": chosen})

        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(self.client.get("/api/profile").status_code, 200)
        self.assertEqual(other_browser.get("/api/profile").status_code, 401)
        self.assertEqual(Client().get("/mobile/profile", HTTP_AUTHORIZATION=token).status_code, 401)
        old = self.post("/api/login", {"email": self.user.email, "password": self.secret}, Client())
        new = self.post("/api/login", {"email": self.user.email, "password": chosen}, Client())
        self.assertEqual((old.status_code, new.status_code), (401, 200))

    def test_password_change_from_a_device_keeps_that_device_signed_in(self):
        current, other = self.device_token(), self.device_token()
        response = self.post(
            "/mobile/profile/password",
            {"currentPassword": self.secret, "newPassword": secrets.token_urlsafe(24)},
            Client(),
            HTTP_AUTHORIZATION=current,
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(Client().get("/mobile/profile", HTTP_AUTHORIZATION=current).status_code, 200)
        self.assertEqual(Client().get("/mobile/profile", HTTP_AUTHORIZATION=other).status_code, 401)
        self.assertEqual(self.client.get("/api/profile").status_code, 401)

    def test_password_change_rejects_wrong_weak_and_unchanged_passwords(self):
        cases = [
            ({"currentPassword": "not-my-password", "newPassword": secrets.token_urlsafe(24)}, 403,
             "Check your current password."),
            ({"currentPassword": self.secret, "newPassword": "short"}, 400,
             "Use at least 12 characters for your password."),
            ({"currentPassword": self.secret, "newPassword": self.secret}, 400,
             "Choose a new password that is different from your current one."),
            ({"currentPassword": self.secret, "newPassword": ["list"]}, 400,
             "Password must be at most 256 characters."),
            ({"currentPassword": self.secret}, 400, "Check the fields and try again."),
        ]
        for values, status, message in cases:
            with self.subTest(values=values):
                response = self.post("/api/profile/password", values)
                self.assertEqual(response.status_code, status)
                self.assertEqual(response.json()["error"], message)
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(self.secret))

    def test_password_change_is_rate_limited(self):
        attempt = {"currentPassword": "wrong-password", "newPassword": secrets.token_urlsafe(24)}
        for _ in range(5):
            self.assertEqual(self.post("/api/profile/password", attempt).status_code, 403)
        self.assertEqual(self.post("/api/profile/password", attempt).status_code, 429)

    def test_google_only_account_is_directed_to_a_password_email(self):
        user = get_user_model().objects.create_user("only-google@example.test", "only-google@example.test")
        browser = Client()
        browser.force_login(user)
        response = self.post(
            "/api/profile/password", {"currentPassword": "", "newPassword": secrets.token_urlsafe(24)}, browser
        )
        self.assertEqual(response.status_code, 409)

    def test_password_change_invalidates_outstanding_reset_links(self):
        EmailLink.objects.create(
            email=self.user.email, purpose="reset", digest=digest("reset-token-value"),
            expires=timezone.now() + timedelta(minutes=30),
        )
        self.post("/api/profile/password", {"currentPassword": self.secret, "newPassword": secrets.token_urlsafe(24)})
        self.assertFalse(EmailLink.objects.filter(email=self.user.email).exists())

    # Payments

    def test_payment_history_lists_only_the_travellers_verified_activity(self):
        now = timezone.now()
        paid_trip = self.trip()
        QuotePayment.objects.create(
            quote=self.quote(paid_trip), amount="900.00", currency="GBP", status="paid",
            paid_at=now - timedelta(days=2), provider_id=101,
        )
        QuotePayment.objects.create(quote=self.quote(self.trip()), amount="900.00", currency="GBP")
        flight = self.flight_booking(paid_at=now - timedelta(hours=1), provider_id=202)
        self.flight_booking(status=DuffelFlightBooking.Status.EXPIRED)
        DuffelStayBooking.objects.create(
            owner=self.other, client_id=uuid4(), search_result_id="srr_1", rate_id="rat_1", quote_id="quo_1",
            accommodation="Other Hostel", destination="London", check_in=self.today, check_out=self.today,
            adults=1, rooms=1, amount="80.00", currency="GBP", phone="+447700900123", guest_data="",
            status=DuffelStayBooking.Status.BOOKED, paid_at=now, provider_id=303,
        )

        rows = self.client.get("/api/profile/payments").json()["payments"]

        self.assertEqual([row["kind"] for row in rows], ["flight", "quote"])
        self.assertEqual(rows[0]["reference"], flight.reference)
        self.assertEqual(rows[0]["description"], "LHR → CAI")
        self.assertEqual(rows[1]["tripId"], str(paid_trip.pk))
        self.assertEqual({row["status"] for row in rows}, {"paid"})
        other = Client()
        other.force_login(self.other)
        self.assertEqual([row["kind"] for row in other.get("/api/profile/payments").json()["payments"]], ["stay"])
        self.assertEqual(Client().get("/api/profile/payments").status_code, 401)

    def test_payment_history_names_return_flights_by_their_outbound_route(self):
        legs = [
            {"from": "LHR", "to": "CAI", "date": str(self.today + timedelta(days=20))},
            {"from": "CAI", "to": "LHR", "date": str(self.today + timedelta(days=27))},
        ]
        self.flight_booking(journey={"legs": legs, "adults": 1, "children": 0, "infants": 0}, paid_at=timezone.now(), provider_id=404)
        multi = [*legs[:1], {"from": "CAI", "to": "DXB", "date": str(self.today + timedelta(days=24))}]
        self.flight_booking(journey={"legs": multi, "adults": 1, "children": 0, "infants": 0}, paid_at=timezone.now(), provider_id=405)
        routes = {row["description"] for row in self.client.get("/api/profile/payments").json()["payments"]}
        self.assertEqual(routes, {"LHR → CAI", "LHR → DXB"})

    def test_payment_history_never_shows_an_empty_route(self):
        self.flight_booking(journey={}, supplier="EgyptAir", paid_at=timezone.now(), provider_id=406)
        self.flight_booking(journey={"legs": [{"date": str(self.today)}]}, paid_at=timezone.now(), provider_id=407)
        descriptions = sorted(row["description"] for row in self.client.get("/api/profile/payments").json()["payments"])
        self.assertEqual(descriptions, ["", "EgyptAir"])

    # Trips

    def test_trip_list_marks_quoted_and_confirmed_requests(self):
        waiting, quoted, confirmed = self.trip(), self.trip(), self.trip()
        self.quote(quoted)
        self.quote(confirmed)
        Confirmation.objects.create(trip=confirmed, supplier="Zanzibar Villas", reference="ZV-1", itinerary="7 nights")

        rows = {row["id"]: row for row in self.client.get("/api/trips?period=upcoming").json()["trips"]}

        self.assertEqual((rows[str(waiting.pk)]["quoted"], rows[str(waiting.pk)]["confirmed"]), (False, False))
        self.assertEqual((rows[str(quoted.pk)]["quoted"], rows[str(quoted.pk)]["confirmed"]), (True, False))
        self.assertEqual((rows[str(confirmed.pk)]["quoted"], rows[str(confirmed.pk)]["confirmed"]), (True, True))

    def test_flight_detail_shares_the_airline_reference_for_check_in(self):
        trip = self.trip(service="flight", destination="LHR → CAI")
        self.flight_booking(trip=trip, supplier="EgyptAir", booking_reference="ABC123")
        detail = self.client.get(f"/api/trips/{trip.pk}").json()
        self.assertEqual(detail["flightBooking"], {"airline": "EgyptAir", "reference": "ABC123", "documentAvailable": False})
        self.assertIsNone(detail["stayBooking"])

        pending = self.trip(service="flight", destination="LHR → DXB")
        self.flight_booking(trip=pending, status=DuffelFlightBooking.Status.REVIEW, supplier="Emirates")
        self.assertIsNone(self.client.get(f"/api/trips/{pending.pk}").json()["flightBooking"])
        other = Client()
        other.force_login(self.other)
        self.assertEqual(other.get(f"/api/trips/{trip.pk}").status_code, 404)

    def test_direct_booking_milestones_come_from_checkout_not_the_trip_or_a_quote(self):
        trip = self.trip(service="flight")
        start = trip.created.replace(microsecond=0) - timedelta(minutes=5)
        booking = self.flight_booking(
            trip=trip, test=True, started=start, paid_at=start + timedelta(minutes=1),
            booking_started=start + timedelta(minutes=2), booked_at=start + timedelta(minutes=3),
        )
        route = f"/api/trips/{trip.pk}"
        detail = self.client.get(route).json()
        self.assertIsNone(detail["quote"])
        self.assertEqual(detail["bookingProgress"], {
            "test": True, "needsReview": False,
            "startedAt": start.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "paidAt": booking.paid_at.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "bookingStartedAt": booking.booking_started.strftime("%Y-%m-%dT%H:%M:%SZ"),
            "bookedAt": booking.booked_at.strftime("%Y-%m-%dT%H:%M:%SZ"),
        })
        booking.status = DuffelFlightBooking.Status.REVIEW
        booking.save()
        review = self.client.get(route).json()
        self.assertTrue(review["bookingProgress"]["needsReview"])
        self.assertIsNone(review["bookingProgress"]["bookedAt"])
        self.assertIsNone(review["flightBooking"])
        booking.owner = self.other
        booking.save()
        self.assertIsNone(self.client.get(route).json()["bookingProgress"])
        desk = self.trip(service="flight")
        self.quote(desk)
        self.assertIsNone(self.client.get(f"/api/trips/{desk.pk}").json()["bookingProgress"])

    def test_flight_document_requires_verified_payment_and_a_confirmed_order(self):
        trip = self.trip(service="flight")
        booking = self.flight_booking(trip=trip, supplier="EgyptAir", booking_reference="ABC123",
                                      supplier_amount=100, service_fee=5, amount=105, currency="GBP",
                                      itinerary="LHR → CAI · EgyptAir · MS778")
        route = f"/api/trips/{trip.pk}/flight-document"
        download = route + ".pdf"
        preview = download + "?view=1"
        self.assertEqual(self.client.get(route).status_code, 404)
        self.assertEqual(self.client.get(preview).status_code, 404)
        booking.paid_at = booking.booked_at = timezone.now()
        booking.status = DuffelFlightBooking.Status.REVIEW
        booking.save()
        self.assertEqual(self.client.get(route).status_code, 404)
        self.assertEqual(self.client.get(download).status_code, 404)
        self.assertEqual(self.client.get(preview).status_code, 404)
        booking.status = DuffelFlightBooking.Status.BOOKED
        for test in (True, False):
            booking.test = test
            booking.save()
            response = self.client.get(route)
            self.assertEqual(response["Content-Type"], "application/pdf")
            self.assertIn("no-store", response["Cache-Control"])
            text = " ".join(page.extract_text() for page in PdfReader(BytesIO(response.content)).pages)
            for value in ("ABC123", "MS778", "GBP 100.00", "GBP 5.00", "GBP 105.00", booking.reference.upper()):
                self.assertIn(value, text)
            self.assertEqual("Sample invoice" in text, test)
            self.assertEqual("Paid invoice" in text, not test)
            for url, mode in ((route, "attachment"), (download, "attachment"), (preview, "inline")):
                pdf = self.client.get(url)
                self.assertEqual(pdf.status_code, 200)
                self.assertEqual(pdf["Content-Disposition"], f'{mode}; filename="{booking.reference}-confirmation.pdf"')
                self.assertEqual(pdf["Content-Type"], "application/pdf")
                self.assertIn("no-store", pdf["Cache-Control"])
                self.assertEqual(pdf["X-Content-Type-Options"], "nosniff")
                self.assertTrue(pdf.content.startswith(b"%PDF-"))
                self.assertEqual(" ".join(page.extract_text() for page in PdfReader(BytesIO(pdf.content)).pages), text)
        other = Client()
        other.force_login(self.other)
        for url in (route, download, preview):
            self.assertEqual(other.get(url).status_code, 404)
            self.assertEqual(Client().get(url).status_code, 401)
        native_route = route.replace("/api/", "/mobile/")
        self.assertEqual(self.client.get(native_route).status_code, 403)
        self.assertEqual(Client().get(native_route).status_code, 401)
        self.assertEqual(Client().get(native_route, HTTP_AUTHORIZATION=self.device_token()).status_code, 200)
        native_record = f"/mobile/trips/{trip.pk}/document"
        self.assertEqual(self.client.get(native_record).status_code, 403)
        self.assertEqual(Client().get(native_record, HTTP_AUTHORIZATION=self.device_token()).status_code, 200)

    def test_flight_schedule_and_invoice_retain_local_times_and_all_legs(self):
        trip = self.trip(service="flight")
        segment = "LHR → EDI · Duffel Airways · 9477 · 2027-01-19 23:56:00 / 2027-01-20 01:13:00"
        booking = self.flight_booking(
            trip=trip, supplier="Duffel Airways", booking_reference="ABC123", test=True,
            itinerary=segment, paid_at=timezone.now(), booked_at=timezone.now(),
            supplier_amount="46.48", service_fee="5", amount="51.48",
        )
        route = f"/api/trips/{trip.pk}"
        details = self.client.get(route).json()
        self.assertEqual(details["flightSegments"], [{
            "from": "LHR", "to": "EDI", "carrier": "Duffel Airways · 9477",
            "departure": "2027-01-19T23:56", "arrival": "2027-01-20T01:13",
        }])
        self.assertEqual(details["flightTotal"], {"amount": "51.4800", "currency": "GBP"})
        booking.itinerary = "\n".join([segment] * 9)
        booking.save()
        pdf = self.client.get(route + "/flight-document.pdf?view=1")
        pages = [page.extract_text() for page in PdfReader(BytesIO(pdf.content)).pages]
        self.assertGreater(len(pages), 1)
        for page in pages:
            self.assertIn("TEST BOOKING", page)
            self.assertIn(details["reference"], page)
        content = " ".join(pages)
        for item in ["19 Jan 2027", "20 Jan 2027", "23:56", "01:13", "9477"]:
            self.assertEqual(content.count(item), 9)
        self.assertEqual(content.count("GBP 51.48"), 1)
        self.assertNotIn("Total paid", content)
        booking.itinerary = segment + "\nPlease contact the travel desk."
        booking.save()
        self.assertEqual(self.client.get(route).json()["flightSegments"], [])
        fallback = self.client.get(route + "/flight-document.pdf")
        self.assertIn("Please contact the travel desk.", PdfReader(BytesIO(fallback.content)).pages[0].extract_text())

    def test_hotel_detail_shares_arrival_details(self):
        trip = self.trip(service="hotel", destination="Stone Town Lodge", rooms=1)
        DuffelStayBooking.objects.create(
            owner=self.user, trip=trip, client_id=uuid4(), search_result_id="srr_2", rate_id="rat_2",
            quote_id="quo_2", accommodation="Stone Town Lodge", destination="Zanzibar",
            check_in=self.today + timedelta(days=30), check_out=self.today + timedelta(days=33),
            adults=2, rooms=1, amount="300.00", currency="USD", phone="+447700900123", guest_data="",
            check_in_information={"check_in_after_time": "14:00", "check_out_before_time": "11:00"},
            key_collection_instructions="Collect your key at reception.", booking_reference="HTL123",
            status=DuffelStayBooking.Status.BOOKED, started=timezone.now(), paid_at=timezone.now(),
            booking_started=timezone.now(), booked_at=timezone.now(),
        )
        detail = self.client.get(f"/api/trips/{trip.pk}").json()
        for key in ("startedAt", "paidAt", "bookingStartedAt", "bookedAt"):
            self.assertIsNotNone(detail["bookingProgress"][key])
        self.assertEqual(detail["stayBooking"], {
            "accommodation": "Stone Town Lodge",
            "checkIn": str(self.today + timedelta(days=30)),
            "checkOut": str(self.today + timedelta(days=33)),
            "checkInAfter": "14:00",
            "checkInBefore": None,
            "checkOutBefore": "11:00",
            "keyCollection": "Collect your key at reception.",
            "reference": "HTL123",
        })

    # Offers

    def test_only_published_current_offers_are_shown_in_order(self):
        TravelOffer.objects.create(title="Second", summary="Later", destination="Dubai", published=True, position=2)
        TravelOffer.objects.create(
            title="First", title_ar="الأول", summary="Sooner", summary_ar="قريباً", label="Early booking",
            destination="Zanzibar", service="holiday", image="zanzibar", price_from="689.00", currency="USD",
            valid_until=self.today, published=True, position=1,
        )
        TravelOffer.objects.create(title="Draft", summary="Hidden", destination="Cairo", position=0)
        TravelOffer.objects.create(
            title="Expired", summary="Gone", destination="Cairo", published=True,
            valid_until=self.today - timedelta(days=1),
        )

        offers = Client().get("/api/offers").json()["offers"]

        self.assertEqual([offer["title"] for offer in offers], ["First", "Second"])
        self.assertEqual(offers[0] | {"id": None}, {
            "id": None, "title": "First", "titleAr": "الأول", "summary": "Sooner", "summaryAr": "قريباً",
            "label": "Early booking", "labelAr": None, "destination": "Zanzibar", "service": "holiday",
            "image": "zanzibar", "priceFrom": "689.00", "currency": "USD", "validUntil": str(self.today),
        })
        self.assertIsNone(offers[1]["priceFrom"])
        self.assertEqual(len(Client().get("/mobile/offers").json()["offers"]), 2)

    # Ratings

    def test_app_rating_is_private_validated_and_kept_once_per_traveller(self):
        self.assertEqual(Client().get("/api/feedback").status_code, 401)
        self.assertEqual(self.post("/api/feedback/save", {"rating": 5, "comment": "", "platform": "web"}, Client()).status_code, 401)
        self.assertIsNone(self.client.get("/api/feedback").json()["rating"])

        invalid = [
            {"rating": 0, "comment": "", "platform": "web"},
            {"rating": 6, "comment": "", "platform": "web"},
            {"rating": True, "comment": "", "platform": "web"},
            {"rating": "5", "comment": "", "platform": "web"},
            {"rating": 5, "comment": "", "platform": "desktop"},
            {"rating": 5, "comment": 7, "platform": "web"},
            {"rating": 5, "comment": "x" * 1001, "platform": "web"},
        ]
        for values in invalid:
            with self.subTest(values=values):
                self.assertEqual(self.post("/api/feedback/save", values).status_code, 400)

        saved = self.post("/api/feedback/save", {"rating": 4, "comment": " Smooth booking ", "platform": "web"})
        self.assertEqual(saved.status_code, 200, saved.content)
        self.assertEqual(saved.json()["rating"]["comment"], "Smooth booking")
        self.post("/api/feedback/save", {"rating": 5, "comment": "", "platform": "android"})
        rating = AppRating.objects.get()
        self.assertEqual((rating.user, rating.rating, rating.comment, rating.platform), (self.user, 5, "", "android"))
        self.assertEqual(self.client.get("/api/feedback").json()["rating"]["rating"], 5)

        self.assertEqual(self.post("/api/delete", {"password": self.secret}).status_code, 200)
        self.assertFalse(AppRating.objects.exists())

    # Staff

    def test_desk_operators_can_publish_offers_and_read_ratings(self):
        call_command("setup_desk")
        operator = get_user_model().objects.create_user(
            "desk@example.test", "desk@example.test", self.secret, is_staff=True
        )
        operator.groups.add(Group.objects.get(name="Travel desk"))
        AppRating.objects.create(user=self.user, rating=5, comment="Lovely", platform="ios")
        staff = Client()
        staff.force_login(operator)

        self.assertEqual(staff.get("/staff/travel/traveloffer/").status_code, 200)
        self.assertEqual(staff.get("/staff/travel/traveloffer/add/").status_code, 200)
        self.assertContains(staff.get("/staff/travel/apprating/"), "★★★★★")
        self.assertEqual(staff.get("/staff/travel/apprating/add/").status_code, 403)
        home = staff.get("/staff/")
        self.assertContains(home, 'href="/staff/travel/traveloffer/"')
        self.assertNotContains(home, 'href="/staff/auth/group/"')
