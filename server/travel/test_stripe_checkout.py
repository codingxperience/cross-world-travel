import hashlib
import hmac
import json
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
from threading import Barrier
from unittest.mock import patch
from uuid import uuid4

import stripe
from django.contrib.auth import get_user_model
from django.db import close_old_connections, connections
from django.test import Client, TestCase, TransactionTestCase, override_settings, skipUnlessDBFeature
from django.utils import timezone

from . import flight_booking, payments, stays, stripe_checkout
from .models import DuffelFlightBooking, DuffelStayBooking, EmailDelivery, Quote, QuotePayment, Trip

SECRET = "whsec_unit_test_only"
SESSION = "cs_test_example"
LINK = f"https://checkout.stripe.com/c/pay/{SESSION}#test"


def session(row, paid=False):
    amount = int(row.amount * 100)
    result = {
        "object": "checkout.session", "id": row.stripe_session_id or SESSION,
        "url": LINK, "mode": "payment", "livemode": False,
        "metadata": {"reference": row.reference}, "client_reference_id": row.reference,
        "currency": "gbp", "amount_total": amount,
        "payment_status": "unpaid", "status": "open",
    }
    if paid:
        result.update(status="complete", payment_status="paid", payment_intent={
            "id": "pi_confirmed", "metadata": result["metadata"], "status": "succeeded",
            "amount_received": amount, "amount": amount, "currency": "gbp", "livemode": False,
            "latest_charge": {
                "payment_intent": "pi_confirmed", "paid": True, "captured": True,
                "livemode": False, "amount_captured": amount, "currency": "gbp",
                "amount_refunded": 0, "refunded": False, "disputed": False,
            },
        })
    return result


@override_settings(
    PAYMENT_PROVIDER="stripe", STRIPE_MODE="test", STRIPE_SECRET_KEY="sk_test_unit",
    STRIPE_WEBHOOK_SECRET=SECRET, STRIPE_CURRENCIES={"GBP", "USD"}, DUFFEL_ACCESS_TOKEN="duffel_test_unit",
)
class StripeCheckoutTests(TestCase):
    def setUp(self):
        self.user = get_user_model().objects.create_user("guest", email="guest@example.test")
        self.client.force_login(self.user)
        self.date = timezone.localdate() + timedelta(days=12)
        self.trip = Trip.objects.create(
            owner=self.user, client_id=uuid4(), service="hotel", destination="London",
            departure=self.date, travellers=1, rooms=1,
        )
        self.quote = Quote.objects.create(
            trip=self.trip, amount=Decimal("70.63"), currency="GBP", details="One room.",
            valid_until=self.date, accepted=timezone.now(),
        )
        payments.add_online_payment(self.quote)
        self.row = self.quote.payment
        client = stripe.StripeClient("sk_test_unit")
        mock = patch("travel.stripe_checkout.stripe.StripeClient", return_value=client)
        self.sdk = mock.start()
        self.addCleanup(mock.stop)
        service = patch.object(client.v1.checkout, "sessions", autospec=True)
        self.api = service.start()
        self.addCleanup(service.stop)
        self.api.create.return_value = session(self.row)
        self.api.retrieve.return_value = session(self.row)

    def post(self, action="start", **extra):
        payload = {"quoteId": str(self.quote.pk)} if action == "start" else {"transactionId": ""}
        return self.client.post(f"/api/trips/{self.trip.pk}/payment/{action}", payload | extra,
                                content_type="application/json")

    def event(self, obj, kind="checkout.session.completed", age=0, live=False):
        payload = json.dumps({"id": "evt_example", "object": "event", "livemode": live,
                              "type": kind, "data": {"object": obj}})
        timestamp = int(time.time()) - age
        signature = hmac.new(SECRET.encode(), f"{timestamp}.{payload}".encode(), hashlib.sha256).hexdigest()
        return Client(enforce_csrf_checks=True).post(
            "/payments/stripe/webhook", payload, content_type="application/json",
            headers={"Stripe-Signature": f"t={timestamp},v1={signature}"},
        ).status_code

    def test_repeated_start_reuses_stripe_session_and_authoritative_price(self):
        self.assertEqual(self.post(amount=1).status_code, 400)
        for _ in range(2):
            self.assertEqual(self.post().json()["checkoutUrl"], LINK)
        self.api.create.assert_called_once()
        params = self.api.create.call_args.args[0]
        self.assertEqual(params["line_items"][0]["price_data"]["unit_amount"], 7063)
        self.assertEqual(params["payment_method_types"], ["card"])
        self.assertEqual(params["adaptive_pricing"], {"enabled": False})
        self.assertEqual(params["payment_intent_data"]["metadata"]["reference"], self.row.reference)
        self.assertTrue(params["success_url"].endswith(f"/payments/stripe/return/{self.trip.pk}"))
        self.assertIn(self.row.reference, self.api.create.call_args.kwargs["options"]["idempotency_key"])

    def test_forged_and_expired_events_cannot_authorise_payment(self):
        self.post()
        data = session(self.row, True)
        self.assertEqual(self.client.post("/payments/stripe/webhook", {}, content_type="application/json").status_code, 400)
        self.assertEqual(self.event(data, age=700), 400)
        self.assertEqual(self.event(data, live=True), 400)
        self.assertEqual(self.event(data | {"id": "cs_test_another"}), 200)
        self.assertEqual(self.client.get(f"/payments/stripe/return/{self.trip.pk}?status=paid").status_code, 302)
        self.api.retrieve.assert_not_called()
        self.assertEqual(self.event(data), 503)
        self.row.refresh_from_db()
        self.assertIsNone(self.row.paid_at)

    def test_verified_once_even_with_return_and_repeated_webhook_then_refund(self):
        self.post()
        data = session(self.row, True)
        self.api.retrieve.return_value = data
        self.assertEqual(self.event(data), 200)
        self.assertEqual(self.event(data), 200)
        self.assertEqual(self.post("check").json()["result"], "received")
        self.api.retrieve.assert_called_once_with(SESSION, params={"expand": ["payment_intent.latest_charge"]})
        self.row.refresh_from_db()
        self.assertEqual(self.row.stripe_payment_intent, "pi_confirmed")
        self.assertFalse(self.row.checkout_url)
        self.assertEqual(EmailDelivery.objects.filter(purpose="paid", message__trip=self.trip).count(), 1)
        self.assertEqual(self.event({"payment_intent": "pi_confirmed"}, "charge.refunded"), 200)
        self.row.refresh_from_db()
        self.assertEqual(payments.summary(self.row)["status"], "review")
        self.assertIsNotNone(self.row.paid_at)

    def test_decline_cancellation_and_timeout_do_not_issue_another_checkout(self):
        self.post()
        self.api.retrieve.side_effect = stripe.APIConnectionError("timeout")
        self.assertEqual(self.post("check").status_code, 503)
        self.api.retrieve.side_effect = None
        self.assertEqual(self.post("check").json()["result"], "unconfirmed")
        self.assertEqual(self.post().json()["checkoutUrl"], LINK)
        self.api.create.assert_called_once()

    def test_native_payment_requires_bearer_and_returns_to_app(self):
        device = Client(enforce_csrf_checks=True)
        route = f"/mobile/trips/{self.trip.pk}/payment/start"
        data = {"quoteId": str(self.quote.pk)}
        self.assertEqual(device.post(route, data, content_type="application/json").status_code, 401)
        self.user.username = self.user.email
        self.user.set_password("Only-for-device-test-6732")
        self.user.save()
        response = device.post("/mobile/login", {"email": self.user.email, "password": "Only-for-device-test-6732"},
                               content_type="application/json")
        headers = {"Authorization": "Bearer " + response.json()["token"]}
        opened = device.post(route, data, headers=headers, content_type="application/json")
        self.assertEqual(opened.json()["checkoutUrl"], LINK)
        self.assertTrue(self.api.create.call_args.args[0]["success_url"].endswith("/payments/stripe/device-return"))
        self.assertContains(Client().get("/payments/stripe/device-return"), "Return to Cross World Travel")
        self.api.retrieve.return_value = session(self.row, True)
        result = device.post(route.removesuffix("start") + "check", {"transactionId": ""},
                             headers=headers, content_type="application/json")
        self.assertEqual(result.json()["result"], "received")

    def test_old_webhook_cannot_confirm_a_stripe_payment(self):
        self.post()
        with self.settings(FLUTTERWAVE_ENABLED=True, FLUTTERWAVE_SECRET_KEY="FLWSECK_TEST-example",
                           FLUTTERWAVE_WEBHOOK_SECRET="legacy-only"), patch("travel.flutterwave.verify") as legacy:
            response = self.client.post("/payments/flutterwave/webhook", {
                "event": "charge.completed",
                "data": {"status": "successful", "id": 10, "tx_ref": self.row.reference},
            }, content_type="application/json", headers={"verif-hash": "legacy-only"})
        self.assertEqual(response.status_code, 200)
        legacy.assert_not_called()
        self.api.retrieve.assert_not_called()
        self.row.refresh_from_db()
        self.assertEqual(self.row.status, "open")

    def test_rejected_checkout_url(self):
        self.api.create.return_value["url"] = LINK.replace(".com", ".com.invalid")
        self.assertEqual(self.post().json()["payment"]["status"], "review")
        self.assertNotIn("checkoutUrl", self.post().json())

    def test_both_hosted_paths_require_the_correct_origin_and_session(self):
        self.row.started = timezone.now()
        for link in [LINK.replace("/c/pay/", "/g/pay/"), LINK + "-fragment"]:
            self.api.create.return_value["url"] = link
            self.assertEqual(stripe_checkout.checkout(self.row, self.user.email, "https://example.test/"), link)
            self.assertEqual(self.row.stripe_session_id, SESSION)
        for link in ["http://checkout.stripe.com/pay", "https://checkout.stripe.com@bad.example/pay",
                     "https://checkout.stripe.com//bad.example", LINK.replace(SESSION, "cs_test_other"),
                     LINK.replace("/c/pay/", "/redirect/"), "https://checkout.stripe.com/", LINK + "\n"]:
            with self.subTest(link=link), self.assertRaises(stripe_checkout.Unavailable):
                self.api.create.return_value["url"] = link
                stripe_checkout.checkout(self.row, self.user.email, "https://example.test/")

    def test_mismatch_and_refunded_charge_never_release_booking(self):
        self.post()
        for field, value in [
            ("currency", "usd"), ("amount_total", 1), ("livemode", True),
            ("client_reference_id", "other"), ("payment_intent.amount_received", 1),
            ("payment_intent.latest_charge.amount_refunded", 1),
            ("payment_intent.latest_charge.disputed", True), ("payment_intent.status", "processing"),
        ]:
            with self.subTest(field=field):
                QuotePayment.objects.filter(pk=self.row.pk).update(status="open", payment_alert="")
                data = session(self.row, True)
                obj = data
                parts = field.split(".")
                for key in parts[:-1]:
                    obj = obj[key]
                obj[parts[-1]] = value
                self.api.retrieve.return_value = data
                self.assertEqual(self.post("check").json()["result"], "review")
                self.row.refresh_from_db()
                self.assertIsNone(self.row.paid_at)

    def test_minor_units_and_mode_guards(self):
        self.assertEqual(stripe_checkout.units(Decimal("1500"), "UGX"), 150000)
        for amount, code in [("1.001", "GBP"), ("0", "USD"), ("1.20", "UGX"), ("50", "JPY")]:
            with self.assertRaises(stripe_checkout.Unavailable):
                stripe_checkout.units(Decimal(amount), code)
        self.assertIsNone(payments.flight_checkout_mode("GBP", False))
        for override in [{"STRIPE_MODE": "live"}, {"STRIPE_WEBHOOK_SECRET": ""},
                         {"STRIPE_SECRET_KEY": "sk_live_invalid"}, {"STRIPE_MODE": "invalid"}]:
            with self.settings(**override):
                self.assertIsNone(payments.online_payment_mode("GBP"))
                self.assertEqual(self.post().status_code, 503)
        self.sdk.assert_not_called()

    def booking(self, stay=False):
        data = dict(owner=self.user, client_id=uuid4(), processor="stripe", status="open",
                    stripe_session_id=SESSION, amount=Decimal("105"), currency="GBP", test=True,
                    started=timezone.now(), phone="+447700900123")
        if stay:
            return DuffelStayBooking.objects.create(
                **data, search_result_id="srr_example", rate_id="rat_example", quote_id="quo_example",
                accommodation="Test hostel", destination="London", check_in=self.date,
                check_out=self.date + timedelta(days=1), adults=1, rooms=1,
                guest_data=stays._encrypt({"email": self.user.email, "guests": [{"given_name": "Guest"}]}),
            )
        return DuffelFlightBooking.objects.create(
            **data, offer_id="off_example", supplier_amount=Decimal("100"), service_fee=Decimal("5"),
            journey={"legs": [{"from": "LHR", "to": "CAI", "date": str(self.date)}],
                     "adults": 1, "children": 0, "infants": 0},
            passenger_data=flight_booking._encrypt({"passengers": [{"id": "pas_example"}]}),
        )

    @patch("travel.flight_booking._offer", return_value={"total_amount": "100.00", "total_currency": "GBP"})
    @patch("travel.flight_booking._duffel", side_effect=RuntimeError("duffel_unavailable"))
    def test_uncertain_airline_order_is_never_reissued(self, duffel, offer):
        row = self.booking()
        data = session(row, True)
        self.api.retrieve.return_value = data
        for _ in range(2):
            self.assertEqual(self.event(data), 200)
        row.refresh_from_db()
        self.assertEqual(row.status, "review")
        self.assertIsNotNone(row.paid_at)
        duffel.assert_called_once()
        self.assertEqual(duffel.call_args.args[2]["data"]["payments"],
                         [{"type": "balance", "currency": "GBP", "amount": "100.00"}])

    def test_order_errors_do_not_log_personal_details(self):
        with patch("travel.flight_booking.requests.request") as request:
            response = request.return_value
            response.status_code = 422
            response.json.return_value = {"errors": [{"code": "invalid_phone_number",
                "source": {"pointer": "/passengers/0/phone_number"}, "message": "private phone number"}]}
            with self.assertLogs("travel.flight_booking", level="WARNING") as logs:
                flight_booking._log_order_error(response)
        self.assertIn("invalid_phone_number", logs.output[0])
        self.assertIn("/passengers/0/phone_number", logs.output[0])
        self.assertNotIn("private phone number", logs.output[0])

    @patch("travel.stays._duffel", return_value={"id": "bok_example", "status": "confirmed", "reference": "TEST"})
    def test_webhook_and_poll_produce_one_hotel_order(self, duffel):
        row = self.booking(stay=True)
        data = session(row, True)
        self.api.retrieve.return_value = data
        self.assertEqual(self.event(data), 200)
        response = self.client.post(f"/api/stays/bookings/{row.pk}/check", {"transactionId": ""},
                                    content_type="application/json")
        self.assertEqual(response.json()["booking"]["status"], "booked")
        self.assertEqual(self.event(data), 200)
        duffel.assert_called_once()
        self.assertTrue(response.json()["booking"]["documentAvailable"])
        self.assertEqual(EmailDelivery.objects.filter(purpose="booked", message__trip__owner=self.user).count(), 1)

    @patch("travel.stays._duffel")
    def test_expired_hotel_session_erases_guests(self, duffel):
        row = self.booking(stay=True)
        data = session(row) | {"status": "expired"}
        self.api.retrieve.return_value = data
        self.assertEqual(self.event(data, "checkout.session.expired"), 200)
        row.refresh_from_db()
        self.assertEqual(row.status, "expired")
        self.assertFalse(row.guest_data)
        duffel.assert_not_called()


@override_settings(
    PAYMENT_PROVIDER="stripe", STRIPE_MODE="test", STRIPE_SECRET_KEY="sk_test_unit",
    STRIPE_WEBHOOK_SECRET=SECRET, DUFFEL_ACCESS_TOKEN="duffel_test_unit",
)
class ConcurrentStripeTests(TransactionTestCase):
    @skipUnlessDBFeature("has_select_for_update")
    @patch("travel.stays._duffel", return_value={"id": "bok_example", "status": "confirmed", "reference": "TEST"})
    @patch("travel.stripe_checkout.sessions")
    def test_concurrent_delivery_claims_only_one_order(self, sessions, duffel):
        user = get_user_model().objects.create_user("concurrent", email="qa@example.test")
        day = timezone.localdate() + timedelta(days=8)
        row = DuffelStayBooking.objects.create(
            owner=user, client_id=uuid4(), processor="stripe", status="open",
            stripe_session_id=SESSION, amount=Decimal("105"), currency="GBP", test=True,
            started=timezone.now(), phone="+447700900123",
            search_result_id="srr_example", rate_id="rat_example", quote_id="quo_example",
            accommodation="Test hostel", destination="London", check_in=day,
            check_out=day + timedelta(days=1), adults=1, rooms=1,
            guest_data=stays._encrypt({"email": user.email, "guests": [{"given_name": "Guest"}]}),
        )
        data = session(row, True)
        ready = Barrier(3, timeout=30)

        def retrieve(*args, **kwargs):
            ready.wait()
            return data

        sessions.return_value.retrieve.side_effect = retrieve

        def worker(_):
            close_old_connections()
            try:
                return stripe_checkout.reconcile("checkout.session.completed", data)
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=3) as pool:
            self.assertEqual(list(pool.map(worker, range(3))), [200, 200, 200])
        duffel.assert_called_once()
        row.refresh_from_db()
        self.assertEqual(row.status, "booked")
        self.assertEqual(row.stripe_payment_intent, "pi_confirmed")
