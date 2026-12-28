import json
from datetime import timedelta
from io import BytesIO
from unittest.mock import patch
from uuid import uuid4

from django.contrib import admin as django_admin
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.contrib.auth.models import Group
from django.core.management import call_command
from django.test import Client, RequestFactory, TestCase, override_settings
from django.utils import timezone
from PIL import Image, ImageDraw

from .approval import adult_birth_cutoff
from .models import ApprovalCountry, EgyptApprovalApplication, EgyptApprovalGuardian, EgyptApprovalPrice, FlightTicket, PublishedFlight, Quote, Trip


class ServiceSearchTests(TestCase):
    def setUp(self):
        self.day = timezone.localdate() + timedelta(days=10)
        self.user = get_user_model().objects.create_user(username="traveller")
        self.details = {
            "clientId": str(uuid4()),
            "service": "approval",
            "destination": "Egypt",
            "departure": self.day.isoformat(),
            "travellers": 2,
            "preferredCurrency": "USD",
            "phone": "+256772123456",
        }
        self.query = {
            "mode": "multi",
            "legs": [
                {"from": "LHR", "to": "CAI", "date": str(self.day)},
                {"from": "CAI", "to": "IST", "date": str(self.day + timedelta(days=3))},
            ],
            "cabin": "economy",
            "adults": 2,
            "children": 0,
            "infants": 0,
            "stops": "any",
            "window": "any",
        }

    def post(self, path, data):
        return self.client.post("/api/" + path, data, content_type="application/json")

    def approval_upload(self, country="UG", *, profile=None, details=None, documents=None, guardian=None):
        values = {
            "clientId": self.details["clientId"], "service": "approval", "destination": "Egypt",
            "departure": self.day.isoformat(), "travellers": 1, "preferredCurrency": "USD",
            **(details or {}),
        }
        applicant = {
            "fullName": "Test Traveller", "passport": "TEST6042", "birthDate": "1993-12-01",
            "purpose": "tourism", "priceId": None, **(profile or {}),
        }
        if documents is None:
            documents = {name: self.approval_image(index) for index, name in enumerate(("ticket", "passport", "photo"))}
        return self.client.post("/api/approval", {
            "details": json.dumps(values), "nationality": country, "applicant": json.dumps(applicant),
            **({"guardian": json.dumps(guardian)} if guardian is not None else {}),
            **{name: SimpleUploadedFile(name + ".png", content, content_type="image/png") for name, content in documents.items()},
        })

    @staticmethod
    def approval_image(marker=None, size=256):
        sample = Image.new("RGB", (size, size), "white")
        if marker is not None:
            ImageDraw.Draw(sample).rectangle((4, 4, 24 + marker * 8, 30), fill="black")
        buffer = BytesIO()
        sample.save(buffer, "PNG")
        return buffer.getvalue()

    def test_guest_search_filters_and_itinerary(self):
        for carrier, hour, stops, published in [
            ("A", "09:00", 0, True),
            ("B", "19:00", 1, True),
            ("C", "08:30", 0, False),
        ]:
            PublishedFlight.objects.create(
                origin="LHR",
                destination="CAI",
                date=self.day,
                departure=hour,
                cabin="economy",
                number=carrier,
                airline=carrier,
                stops=stops,
                duration=120,
                published=published,
            )

        def numbers(**filters):
            result = self.post("flight-search", self.query | filters)
            self.assertEqual(result.status_code, 200)
            outbound, second = result.json()["results"]
            self.assertEqual(second, [])
            return [row["number"] for row in outbound]

        self.assertEqual(numbers(), ["A", "B"])
        self.assertEqual(numbers(window="evening"), ["B"])
        self.assertEqual(numbers(stops="direct", window="evening"), [])
        self.assertEqual(numbers(cabin="first"), [])
        self.assertEqual(self.client.get("/api/trips").status_code, 401)
        self.assertEqual(
            self.post(
                "flight-search", self.query | {"legs": self.query["legs"][::-1]}
            ).status_code,
            400,
        )
        self.client.force_login(self.user)
        result = self.post(
            "trips/create",
            self.details | {"service": "flight", "flightSearch": self.query},
        )
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["flightSearch"], self.query)

    def test_egypt_approval_prices_are_published_per_currency(self):
        older_usd = EgyptApprovalPrice.objects.create(amount="90.00", currency="USD")
        gbp = EgyptApprovalPrice.objects.create(amount="72.50", currency="GBP")
        current_usd = EgyptApprovalPrice.objects.create(amount="95.00", currency="USD")

        response = self.client.get("/api/approval-price")

        self.assertEqual(response.status_code, 200)
        prices = response.json()["prices"]
        self.assertEqual(prices["USD"], {
            "id": current_usd.pk,
            "amount": "95.00",
            "currency": "USD",
            "checkout": None,
        })
        self.assertEqual(prices["GBP"], {
            "id": gbp.pk,
            "amount": "72.50",
            "currency": "GBP",
            "checkout": None,
        })
        self.assertNotEqual(prices["USD"]["id"], older_usd.pk)
        self.assertEqual(response.json()["price"]["id"], current_usd.pk)

    @patch("travel.trips.egypt_approval_currency_available", return_value=False)
    def test_egypt_approval_price_supports_the_pre_migration_schema(self, _currency_field):
        current = EgyptApprovalPrice.objects.create(amount="90.00", currency="USD")

        response = self.client.get("/api/approval-price")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["prices"]["USD"]["id"], current.pk)
        self.assertEqual(response.json()["prices"]["USD"]["currency"], "USD")
        self.assertIsNone(response.json()["prices"].get("GBP"))

    def test_guest_explore_requires_matching_published_return_and_cabin(self):
        return_day = self.day + timedelta(days=7)
        fixtures = [
            ("KHX", "EBB", self.day, "economy", 0, True),
            ("KHX", "EBB", self.day, "economy", 1, True),
            ("EBB", "KHX", return_day, "economy", 0, True),
            ("KHX", "NBO", self.day, "economy", 1, True),
            ("NBO", "KHX", return_day, "economy", 0, False),
            ("KHX", "JRO", self.day, "business", 0, True),
            ("KHX", "DAR", return_day, "economy", 0, True),
        ]
        for index, (origin, destination, day, cabin, stops, published) in enumerate(fixtures):
            PublishedFlight.objects.create(
                origin=origin, destination=destination, date=day, departure="08:30",
                cabin=cabin, stops=stops, published=published, duration=90,
                airline="Fixture Air", number=f"QA{index}",
            )
        query = {
            "origin": "KHX", "date": str(self.day), "returnDate": None,
            "cabin": "economy", "stops": "any", "adults": 1, "children": 0, "infants": 0,
        }
        result = self.post("flight-explore", query)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json(), {"destinations": ["EBB", "NBO"]})
        for filters in ({"returnDate": str(return_day)}, {"stops": "direct"}):
            result = self.post("flight-explore", query | filters)
            self.assertEqual(result.json(), {"destinations": ["EBB"]})
        for invalid in ({"origin": "invalid"}, {"returnDate": str(self.day - timedelta(days=1))}, {"adults": 0}):
            self.assertEqual(self.post("flight-explore", query | invalid).status_code, 400)

    def test_explicit_rooms_and_currency(self):
        self.client.force_login(self.user)
        payload = self.details | {"service": "hotel", "rooms": 2}
        self.assertEqual(
            self.post("trips/create", payload | {"rooms": 3}).status_code, 400
        )
        self.assertEqual(
            self.post("trips/create", payload | {"phone": "0772123456"}).status_code,
            400,
        )
        trip = self.post("trips/create", payload)
        self.assertEqual(trip.json()["rooms"], 2)
        self.assertEqual(trip.json()["preferredCurrency"], "USD")
        self.assertEqual(Trip.objects.get(pk=trip.json()["id"]).phone, "+256772123456")

    def test_approval_eligibility_and_mandatory_ticket(self):
        self.assertEqual(
            self.client.get("/api/approval-countries").json()["countries"], []
        )
        self.client.force_login(self.user)
        self.assertEqual(self.post("trips/create", self.details).status_code, 400)
        self.assertEqual(self.approval_upload().status_code, 400)
        ApprovalCountry.objects.create(code="UG")
        self.assertEqual(self.approval_upload(documents={}).status_code, 400)
        self.assertEqual(self.approval_upload(documents={
            "ticket": b"not an image", "passport": self.approval_image(0), "photo": self.approval_image(1),
        }).status_code, 400)
        legacy = self.client.post("/api/approval", {
            "details": json.dumps(self.details), "nationality": "UG",
            "ticket": SimpleUploadedFile("ticket.png", self.approval_image(0), content_type="image/png"),
        })
        self.assertContains(legacy, "Open Cross World Travel in your browser", status_code=400)
        self.assertEqual(Trip.objects.count(), 0)
        accepted = self.approval_upload()
        self.assertEqual(accepted.status_code, 200)
        self.assertEqual(
            self.approval_upload().json()["id"], accepted.json()["id"]
        )
        self.assertEqual(FlightTicket.objects.count(), 1)
        self.assertEqual(Client().get("/api/trips/" + accepted.json()["id"]).status_code, 401)
        self.assertFalse(
            self.client.get("/staff/travel/trip/" + accepted.json()["id"] + "/ticket/")
            .get("Content-Type", "")
            .startswith("image")
        )

    def test_sudan_passport_and_adult_birth_date_are_enforced(self):
        ApprovalCountry.objects.create(code="SD")
        self.client.force_login(self.user)
        cutoff = adult_birth_cutoff(timezone.localdate())
        rules = self.client.get("/api/approval-countries").json()["rules"]
        self.assertEqual(rules["latestAdultBirth"], cutoff.isoformat())
        for value, expected in [
            ({"birthDate": str(cutoff + timedelta(days=1))}, "under 18 need a parent"),
            ({"birthDate": "2000-02-30"}, "valid date of birth"),
            ({"passport": "123456789"}, "leading letter"),
            ({"passport": "P1234ABCD"}, "leading letter"),
            ({"fullName": "Test 17"}, "using letters"),
            ({"purpose": []}, "purpose of travel"),
        ]:
            with self.subTest(value=value):
                result = self.approval_upload("SD", profile={"passport": "P89216042", **value})
                self.assertContains(result, expected, status_code=400)
        self.assertFalse(Trip.objects.exists())
        result = self.approval_upload("SD", profile={
            "birthDate": str(cutoff), "passport": "p٨٩٢١٦٠٤٢", "fullName": "أحمد  محمد",
        })
        self.assertEqual(result.status_code, 200)
        application = EgyptApprovalApplication.objects.get()
        self.assertEqual(application.passport_number, "P89216042")
        self.assertEqual(application.applicant, "أحمد محمد")
        self.assertEqual(FlightTicket.objects.get().nationality, "SD")

    @override_settings(
        PAYMENT_PROVIDER="flutterwave",
        FLUTTERWAVE_ENABLED=True, FLUTTERWAVE_SECRET_KEY="FLWSECK_TEST-qa",
        FLUTTERWAVE_WEBHOOK_SECRET="local-test", FLUTTERWAVE_CURRENCIES={"USD"},
    )
    def test_guardian_submission_requires_an_adult_and_consent_and_can_pay(self):
        ApprovalCountry.objects.create(code="UG")
        self.client.force_login(self.user)
        cutoff = adult_birth_cutoff(timezone.localdate())
        price = EgyptApprovalPrice.objects.create(amount="84.00")
        child = {"fullName": "Test Child", "birthDate": str(cutoff + timedelta(days=1)), "priceId": price.pk}
        guardian = {
            "fullName": "Test Parent", "birthDate": str(cutoff), "relationship": "parent",
            "accompanies": False, "accompanyingAdult": "Test Companion", "confirmed": True,
        }
        for invalid, expected in [
            ({"birthDate": child["birthDate"]}, "must be aged 18 or over"),
            ({"relationship": "sibling"}, "Choose parent or legal guardian"),
            ({"accompanyingAdult": ""}, "accompanying adult"),
            ({"accompanies": "yes"}, "who will accompany"),
            ({"accompanies": True}, "Choose one accompanying adult"),
            ({"confirmed": False}, "Confirm that you are authorised"),
        ]:
            self.assertContains(
                self.approval_upload(profile=child, guardian=guardian | invalid), expected, status_code=400,
            )
        self.assertContains(
            self.approval_upload(profile=child | {"birthDate": str(cutoff)}, guardian=guardian),
            "travellers under 18", status_code=400,
        )
        self.assertFalse(Trip.objects.exists())
        self.assertFalse(EgyptApprovalGuardian.objects.exists())

        response = self.approval_upload(profile=child, guardian=guardian)
        self.assertEqual(response.status_code, 200)
        trip_id = response.json()["id"]
        repeated = self.approval_upload(profile=child, guardian=guardian)
        self.assertEqual(repeated.json()["id"], trip_id)
        self.assertEqual(self.approval_upload(
            profile=child, guardian=guardian | {"accompanyingAdult": "Another Adult"},
        ).status_code, 409)
        saved = EgyptApprovalGuardian.objects.get(application_id=trip_id)
        self.assertEqual(saved.full_name, "Test Parent")
        self.assertEqual(saved.accompanying_adult, "Test Companion")
        self.assertIsNotNone(saved.confirmed_at)
        quote = self.client.get(f"/api/trips/{trip_id}").json()["quote"]
        self.assertEqual(quote["amount"], "84.00")
        self.assertTrue(quote["payment"]["test"])
        self.assertEqual(quote["payment"]["status"], "ready")

    def test_approval_rejects_invalid_travel_fields_and_placeholder_images(self):
        ApprovalCountry.objects.create(code="UG")
        self.client.force_login(self.user)
        for invalid in (
            {"departure": "2025-W10-2"}, {"departure": str(timezone.localdate() - timedelta(days=1))},
            {"travellers": 2}, {"destination": "Other destination"}, {"preferredCurrency": "EUR"},
            {"clientId": "not-a-uuid"},
        ):
            with self.subTest(details=invalid):
                self.assertEqual(self.approval_upload(details=invalid).status_code, 400)
        valid_images = {"passport": self.approval_image(0), "photo": self.approval_image(1)}
        for image, expected in [
            (self.approval_image(0), "separate image"),
            (self.approval_image(), "image appears blank"),
            (self.approval_image(size=32), "at least 160 pixels"),
        ]:
            result = self.approval_upload(documents={**valid_images, "ticket": image})
            self.assertContains(result, expected, status_code=400)
        self.assertFalse(Trip.objects.exists())
    @override_settings(
        PAYMENT_PROVIDER="flutterwave",
        FLUTTERWAVE_ENABLED=True, FLUTTERWAVE_SECRET_KEY="FLWSECK_TEST-qa",
        FLUTTERWAVE_WEBHOOK_SECRET="local-test", FLUTTERWAVE_CURRENCIES={"USD"},
    )
    def test_egypt_application_checks_current_fee_and_saves_private_documents(self):
        ApprovalCountry.objects.create(code="UG")
        call_command("setup_desk")
        desk = get_user_model().objects.create_user("desk", is_staff=True)
        desk.groups.add(Group.objects.get(name="Travel desk"))
        admin = Client()
        admin.force_login(desk)
        price_url = "/staff/travel/egyptapprovalprice/add/"
        self.assertEqual(admin.post(price_url, {"amount": "88.25", "currency": "USD", "_save": "Save"}).status_code, 302)
        self.assertEqual(admin.post(price_url, {"amount": "72.50", "currency": "GBP", "_save": "Save"}).status_code, 302)
        first = self.client.get("/api/approval-price").json()["price"]
        self.assertEqual(first["amount"], "88.25")
        self.assertEqual(self.client.get("/api/approval-price").json()["prices"]["GBP"]["amount"], "72.50")

        self.client.force_login(self.user)

        def apply(price_id, documents=("ticket", "passport", "photo")):
            return self.approval_upload(
                profile={"priceId": price_id},
                documents={name: self.approval_image(index) for index, name in enumerate(documents)},
            )

        self.assertEqual(apply(first["id"], ("passport", "photo")).status_code, 400)
        self.assertEqual(admin.post(price_url, {"amount": "97.40", "currency": "USD", "_save": "Save"}).status_code, 302)
        self.assertEqual(apply(first["id"]).status_code, 409)
        self.assertEqual(Trip.objects.count(), 0)
        self.assertEqual(FlightTicket.objects.count(), 0)

        current = self.client.get("/api/approval-price").json()["price"]
        result = apply(current["id"])
        self.assertEqual(result.status_code, 200)
        self.assertTrue(result.json()["reference"].startswith("EA-"))
        trip_id = result.json()["id"]
        EgyptApprovalPrice.objects.create(amount="105.00")
        self.assertEqual(apply(current["id"]).json()["id"], trip_id)
        self.assertEqual(Quote.objects.count(), 1)
        self.assertEqual(EgyptApprovalApplication.objects.count(), 1)
        confidential = f"/staff/travel/trip/{trip_id}/approval-document/passport/"
        download = admin.get(confidential)
        self.assertEqual(download.status_code, 200)
        self.assertIn("no-store", download["Cache-Control"])
        self.assertNotEqual(self.client.get(confidential).status_code, 200)
        detail = self.client.get(f"/api/trips/{trip_id}").json()
        self.assertEqual(detail["passportLast4"], "6042")
        self.assertNotIn("TEST6042", json.dumps(detail))
        self.assertEqual(detail["quote"]["amount"], "97.40")
        self.assertTrue(detail["quote"]["payment"]["test"])

    @patch("travel.admin.trips.egypt_approval_currency_available", return_value=False)
    def test_egypt_price_admin_uses_legacy_sort_when_currency_column_is_missing(self, _currency_field):
        request = RequestFactory().get("/staff/travel/egyptapprovalprice/")
        price_admin = django_admin.site._registry[EgyptApprovalPrice]
        queryset = price_admin.get_queryset(request)
        self.assertEqual(queryset.query.order_by, ("-id",))

        call_command("setup_desk")
        staff = get_user_model().objects.create_user("legacy-admin", is_staff=True, is_superuser=True)
        admin_client = Client()
        admin_client.force_login(staff)
        response = admin_client.get("/staff/travel/egyptapprovalprice/")

        self.assertEqual(response.status_code, 200)
        self.assertContains(
            response,
            "GBP pricing is paused until the database upgrade is applied. The existing USD fee remains active.",
        )
