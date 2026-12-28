import json
from datetime import timedelta
from uuid import uuid4
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import SimpleTestCase, TestCase, override_settings
from django.utils import timezone

from .api import Invalid
from .models import DuffelStayBooking
from .stays import _balance_payable, _coordinates, _create_booking, _currency, _encrypt, _group, _safe_amount


class StayBookingValidationTests(SimpleTestCase):
    def test_coordinates_are_rounded_and_validated(self):
        self.assertEqual(
            _coordinates({"latitude": 0.12345678, "longitude": -12.12345678}),
            {"latitude": 0.123457, "longitude": -12.123457},
        )
        for invalid in (
            {"latitude": True, "longitude": 0},
            {"latitude": 91, "longitude": 0},
            {"latitude": 0, "longitude": 181},
            {"latitude": 0, "longitude": 0, "city": "Kampala"},
        ):
            with self.subTest(invalid=invalid), self.assertRaises(Invalid):
                _coordinates(invalid)

    def test_guest_and_room_counts_must_be_consistent(self):
        _group(2, 2)
        for adults, rooms in ((0, 1), (10, 1), (1, 2), (2, 0), (True, 1)):
            with self.subTest(adults=adults, rooms=rooms), self.assertRaises(Invalid):
                _group(adults, rooms)

    def test_only_rates_with_explicit_duffel_balance_support_are_payable(self):
        self.assertTrue(_balance_payable({"available_payment_methods": ["balance"]}))
        self.assertTrue(_balance_payable({"available_payment_methods": [["balance"]]}))
        self.assertTrue(_balance_payable({"payment_method": "balance"}))
        self.assertFalse(_balance_payable({"available_payment_methods": ["card"]}))
        self.assertFalse(_balance_payable({}))

    def test_price_and_currency_are_strictly_normalized(self):
        self.assertEqual(str(_safe_amount("125.5000")), "125.5000")
        self.assertEqual(_currency("UGX"), "UGX")
        for invalid in ("NaN", "-1", "1.12345", True, 1.2):
            with self.subTest(amount=invalid), self.assertRaises(Invalid):
                _safe_amount(invalid)
        for invalid in ("usd", "US", "US1", None):
            with self.subTest(currency=invalid), self.assertRaises(Invalid):
                _currency(invalid)


@override_settings(
    LOCAL=True,
    DUFFEL_ACCESS_TOKEN="duffel_test_stays_token",
    PAYMENT_PROVIDER="flutterwave",
    FLUTTERWAVE_ENABLED=True,
    FLUTTERWAVE_SECRET_KEY="FLWSECK_TEST-example",
    FLUTTERWAVE_WEBHOOK_SECRET="local-test-webhook-secret",
    FLUTTERWAVE_CURRENCIES=frozenset({"USD"}),
)
class StayApiTests(TestCase):
    search_id = "srr_0000ASVBuJVLdmqtZDJ4ca"
    rate_id = "rat_0000BTVRuKZTavzrZDJ4cb"
    quote_id = "quo_0000AS0NZdKjjnnHZmSUbI"
    accommodation_id = "acc_0000AWr2VsUNIF1Vl91xg0"

    @classmethod
    def setUpTestData(cls):
        cls.user = get_user_model().objects.create_user(
            username="stay-guest@example.test",
            email="stay-guest@example.test",
            password="Safe-test-password-2026!",
        )

    def setUp(self):
        self.client.force_login(self.user)
        self.today = timezone.localdate()

    def post(self, path, data):
        return self.client.post(path, json.dumps(data), content_type="application/json")

    def date_range(self):
        return {
            "checkIn": (self.today + timedelta(days=30)).isoformat(),
            "checkOut": (self.today + timedelta(days=32)).isoformat(),
        }

    def accommodation(self, rates=None):
        return {
            "id": self.accommodation_id,
            "type": "hostel",
            "name": "Test Hostel",
            "location": {
                "geographic_coordinates": {"latitude": 51.5071, "longitude": -0.1416},
                "address": {"city_name": "London", "country_code": "GB"},
            },
            "rooms": [{"name": "Shared room", "rates": rates or []}],
        }

    def rate(self, amount="120.00", methods=None):
        return {
            "id": self.rate_id,
            "name": "Flexible rate",
            "total_amount": amount,
            "total_currency": "USD",
            "available_payment_methods": methods if methods is not None else [["balance"]],
            "due_at_accommodation_amount": "0.00",
            "due_at_accommodation_currency": "USD",
        }

    def test_search_sends_supported_stays_and_instant_payment_filters(self):
        with patch("travel.stays._duffel") as duffel:
            duffel.return_value = {"results": [{
                "id": self.search_id,
                "cheapest_rate_total_amount": "120.00",
                "cheapest_rate_currency": "USD",
                "accommodation": self.accommodation(),
            }]}
            result = self.post("/api/stays/search", {
                "destination": "London",
                "location": {"latitude": 51.5071, "longitude": -0.1416},
                **self.date_range(),
                "adults": 1,
                "rooms": 1,
            })

        self.assertEqual(result.status_code, 200, result.content)
        payload = duffel.call_args.args[2]["data"]
        self.assertCountEqual(payload["accommodation_type_includes"], ["hotel", "apartment", "hostel", "resort"])
        self.assertTrue(payload["instant_payment"])
        self.assertEqual([stay["type"] for stay in result.json()["stays"]], ["hostel"])

    def test_rates_only_show_explicit_balance_rates(self):
        card_rate = self.rate(methods=[["card"]]) | {"id": "rat_0000BTVRuKZTavzrZDJ4cd"}
        with patch("travel.stays._duffel", return_value={
            "accommodation": self.accommodation([self.rate(), card_rate]),
        }):
            result = self.post("/api/stays/rates", {"searchResultId": self.search_id})

        self.assertEqual(result.status_code, 200, result.content)
        self.assertEqual([rate["id"] for rate in result.json()["rates"]], [self.rate_id])

    def booking_data(self, **overrides):
        return {
            "clientId": str(uuid4()),
            "searchResultId": self.search_id,
            "rateId": self.rate_id,
            "expectedAmount": "120.00",
            "expectedCurrency": "USD",
            "destination": "London",
            **self.date_range(),
            "adults": 1,
            "rooms": 1,
            "phone": "+447700900123",
            "contactEmail": self.user.email,
            "guests": [{"givenName": "Sam", "familyName": "Traveller"}],
            "consent": True,
            **overrides,
        }

    @patch("travel.stays.flutterwave.checkout", return_value="https://checkout.flutterwave.com/v3/hosted/pay/test")
    @patch("travel.stays._duffel")
    def test_booking_creates_hidden_quote_then_flutterwave_checkout(self, duffel, checkout):
        duffel.side_effect = [
            {"accommodation": self.accommodation([self.rate()])},
            {"id": self.quote_id, "total_amount": "120.00", "total_currency": "USD"},
        ]

        result = self.post("/api/stays/bookings/start", self.booking_data())

        self.assertEqual(result.status_code, 200, result.content)
        self.assertEqual(result.json()["booking"]["status"], DuffelStayBooking.Status.OPEN)
        self.assertEqual(result.json()["booking"]["amount"], "120.0000")
        self.assertEqual(duffel.call_count, 2)
        self.assertEqual(duffel.call_args_list[1].args[1], "/stays/quotes")
        checkout.assert_called_once()
        self.assertEqual(DuffelStayBooking.objects.count(), 1)

    @patch("travel.stays.flutterwave.checkout")
    @patch("travel.stays._duffel")
    def test_changed_rate_stops_before_quote_and_payment(self, duffel, checkout):
        duffel.return_value = {"accommodation": self.accommodation([self.rate("130.00")])}

        result = self.post("/api/stays/bookings/start", self.booking_data())

        self.assertEqual(result.status_code, 409, result.content)
        self.assertIn("price changed", result.json()["error"].lower())
        duffel.assert_called_once()
        checkout.assert_not_called()
        self.assertEqual(DuffelStayBooking.objects.count(), 0)

    @patch("travel.stays._duffel", return_value={
        "id": "bok_0000BTVRuKZTavzrZDJ4cb",
        "status": "confirmed",
        "reference": "HTL12345",
        "accommodation": {
            "key_collection": {"instructions": "Collect the key at reception."},
            "check_in_information": {
                "check_in_after_time": "14:00",
                "check_out_before_time": "11:00",
                "unknown": "do not store",
            },
        },
    })
    def test_confirmed_stay_uses_duffel_balance_and_links_trip(self, duffel):
        booking = DuffelStayBooking.objects.create(
            owner=self.user,
            client_id=uuid4(),
            search_result_id=self.search_id,
            rate_id=self.rate_id,
            quote_id=self.quote_id,
            accommodation="Test Hostel",
            destination="London",
            check_in=self.today + timedelta(days=30),
            check_out=self.today + timedelta(days=32),
            adults=1,
            rooms=1,
            amount="120.00",
            currency="USD",
            phone="+447700900123",
            guest_data=_encrypt({"email": self.user.email, "guests": [{"given_name": "Sam", "family_name": "Traveller"}]}),
            test=True,
            status=DuffelStayBooking.Status.PAID,
        )

        booked = _create_booking(booking)

        self.assertEqual(booked.status, DuffelStayBooking.Status.BOOKED)
        self.assertEqual(booked.booking_reference, "HTL12345")
        self.assertEqual(booked.key_collection_instructions, "Collect the key at reception.")
        self.assertEqual(booked.check_in_information, {
            "check_in_after_time": "14:00", "check_out_before_time": "11:00"
        })
        payload = duffel.call_args.args[2]["data"]
        self.assertEqual(payload["quote_id"], self.quote_id)
        self.assertNotIn("payment", payload)
        self.assertEqual(booked.trip.service, "hotel")
        self.assertEqual(booked.trip.confirmation.reference, "HTL12345")
        self.assertIn("Collect the key at reception.", booked.trip.confirmation.itinerary)
