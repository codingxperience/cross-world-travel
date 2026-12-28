from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from . import flutterwave
from .admin import ConfirmationForm
from .models import Quote, QuotePayment, Trip
from .payments import flight_checkout_mode, flight_checkout_unavailable_reason


CHECKOUT = "https://checkout.flutterwave.com/v3/hosted/pay/testing-only"


@override_settings(
    PAYMENT_PROVIDER="flutterwave",
    FLUTTERWAVE_ENABLED=True,
    FLUTTERWAVE_SECRET_KEY="FLWSECK_TEST-example",
    FLUTTERWAVE_WEBHOOK_SECRET="webhook-test-only",
    FLUTTERWAVE_CURRENCIES={"USD"},
)
class CheckoutTests(TestCase):
    def setUp(self):
        self.traveller = get_user_model().objects.create_user("traveller", email="guest@example.test")
        self.trip = Trip.objects.create(
            owner=self.traveller, client_id=uuid4(), service="hotel", destination="Cairo",
            departure=timezone.localdate() + timedelta(days=8), travellers=2, rooms=1,
        )
        self.quote = Quote.objects.create(
            trip=self.trip, amount=Decimal("125.50"), currency="USD", details="One room. Terms in this quote.",
            valid_until=timezone.localdate() + timedelta(days=2), accepted=timezone.now(),
        )
        self.payment = QuotePayment.objects.create(quote=self.quote, amount=self.quote.amount, currency="USD", test=True)
        self.client.force_login(self.traveller)

    def post(self, action, data):
        return self.client.post(f"/api/trips/{self.trip.pk}/payment/{action}", data, content_type="application/json")

    def checkout_open(self):
        self.payment.status = QuotePayment.Status.OPEN
        self.payment.started = timezone.now()
        self.payment.checkout_url = CHECKOUT
        self.payment.save(update_fields=["status", "started", "checkout_url"])

    def transaction(self, **fields):
        return {"id": 5321, "tx_ref": self.payment.reference, "amount": "125.50", "currency": "USD", "status": "successful", **fields}

    def webhook(self, transaction, secret="webhook-test-only"):
        return Client(enforce_csrf_checks=True).post(
            "/payments/flutterwave/webhook", {"event": "charge.completed", "data": transaction},
            content_type="application/json", headers={"verif-hash": secret},
        )

    def test_flight_checkout_explains_currency_and_supplier_mode_gates(self):
        self.assertEqual(flight_checkout_mode("USD", True), "test")
        self.assertIsNone(flight_checkout_unavailable_reason("USD", True))
        self.assertIsNone(flight_checkout_mode("GBP", True))
        self.assertEqual(flight_checkout_unavailable_reason("GBP", True), "currency")
        self.assertIsNone(flight_checkout_mode("USD", False))
        self.assertEqual(flight_checkout_unavailable_reason("USD", False), "mode")

    @patch("travel.flutterwave.call")
    def test_checkout_uses_server_quote_and_reuses_existing_link(self, call):
        call.side_effect = [{"link": CHECKOUT}, None]
        payload = {"quoteId": str(self.quote.pk)}
        rejected = self.post("start", {**payload, "amount": "0.01"})
        self.assertEqual(rejected.status_code, 400)
        first, second = self.post("start", payload), self.post("start", payload)
        self.assertEqual(first.json()["checkoutUrl"], CHECKOUT)
        self.assertEqual(second.json()["checkoutUrl"], CHECKOUT)
        self.assertEqual(call.call_count, 2)
        path = call.call_args_list[0]
        self.assertEqual(path.args, ("payments",))
        sent = path.kwargs["payload"]
        self.assertEqual((sent["amount"], sent["currency"], sent["tx_ref"]), ("125.50", "USD", self.payment.reference))
        self.assertEqual(sent["customer"], {"email": "guest@example.test"})
        self.assertTrue(sent["redirect_url"].endswith(f"/payments/flutterwave/return/{self.trip.pk}"))
        self.assertEqual(call.call_args.args, ("transactions/verify_by_reference",))

    @patch("travel.flutterwave.call")
    def test_unauthorized_unaccepted_expired_and_cross_origin_requests_cannot_start(self, call):
        payload = {"quoteId": str(self.quote.pk)}
        self.client.force_login(get_user_model().objects.create_user("someone-else"))
        self.assertEqual(self.post("start", payload).status_code, 404)
        self.client.force_login(self.traveller)
        verified_csrf = Client(enforce_csrf_checks=True)
        verified_csrf.force_login(self.traveller)
        self.assertEqual(verified_csrf.post(
            f"/api/trips/{self.trip.pk}/payment/start", payload, content_type="application/json",
        ).status_code, 403)
        self.quote.accepted = None
        self.quote.save(update_fields=["accepted"])
        self.assertEqual(self.post("start", payload).status_code, 409)
        self.quote.accepted = timezone.now()
        self.quote.valid_until = timezone.localdate() - timedelta(days=1)
        self.quote.save(update_fields=["accepted", "valid_until"])
        self.assertEqual(self.post("start", payload).status_code, 409)
        call.assert_not_called()

    @patch("travel.flutterwave.call")
    def test_failed_checkout_does_not_issue_another_link_and_rejects_untrusted_host(self, call):
        call.return_value = {"link": "https://checkout.flutterwave.com.invalid/v3/hosted/pay/token"}
        payload = {"quoteId": str(self.quote.pk)}
        for _ in range(2):
            self.assertEqual(self.post("start", payload).json()["payment"]["status"], "review")
        call.assert_called_once()

    @patch("travel.flutterwave.call")
    def test_flutterwave_sandbox_checkout_origin_is_only_accepted_for_test_payments(self, call):
        link = "https://checkout-v2.dev-flutterwave.com/v3/hosted/pay/sandbox-fixture"
        call.return_value = {"link": link}
        self.assertEqual(flutterwave.checkout(self.payment, self.traveller.email, "https://example.test/return"), link)
        self.payment.test = False
        with self.assertRaises(flutterwave.Unavailable):
            flutterwave.checkout(self.payment, self.traveller.email, "https://example.test/return")

    @patch("travel.flutterwave.verify")
    def test_pending_charge_blocks_resume_and_can_be_verified_later(self, verify):
        self.checkout_open()
        verify.return_value = self.transaction(status="pending")
        self.assertEqual(self.post("check", {"transactionId": "5321"}).json()["result"], "pending")
        reply = self.post("start", {"quoteId": str(self.quote.pk)}).json()
        self.assertNotIn("checkoutUrl", reply)
        self.assertEqual(reply["payment"]["status"], "pending")
        verify.return_value = self.transaction()
        response = self.post("check", {"transactionId": ""}).json()
        self.assertEqual(response["payment"]["status"], "paid")
        self.assertTrue(response["payment"]["test"])

    @patch("travel.flutterwave.verify")
    def test_only_verified_exact_payment_credits_quote_and_webhook_replay_is_idempotent(self, verify):
        self.checkout_open()
        update = self.transaction()
        self.assertEqual(self.webhook(update, secret="incorrect").status_code, 401)
        verify.assert_not_called()
        verify.return_value = self.transaction(amount="125.49")
        self.assertEqual(self.webhook(update).status_code, 200)
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.status, QuotePayment.Status.REVIEW)
        self.assertIsNone(self.payment.provider_id)
        verify.return_value = self.transaction()
        self.assertEqual(self.webhook(update).status_code, 200)
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.provider_id, 5321)
        paid_at = self.payment.paid_at
        self.assertEqual(self.webhook(update).status_code, 200)
        self.payment.refresh_from_db()
        self.assertEqual(self.payment.paid_at, paid_at)
        self.assertEqual(verify.call_count, 2)

    @patch("travel.flutterwave.verify")
    def test_provider_return_redirect_is_not_payment_proof(self, verify):
        self.checkout_open()
        response = Client().get(f"/payments/flutterwave/return/{self.trip.pk}", {"status": "successful", "transaction_id": "5321"})
        self.assertEqual(response.status_code, 302)
        self.assertTrue(response["Location"].endswith(f"/#trip/{self.trip.pk}?payment=return&transaction=5321"))
        verify.assert_not_called()
        verify.return_value = self.transaction(tx_ref=f"cwt-{uuid4().hex}")
        self.assertEqual(self.post("check", {"transactionId": "5321"}).json()["result"], "unconfirmed")
        self.payment.refresh_from_db()
        self.assertIsNone(self.payment.paid_at)

    def test_test_payment_is_preserved_without_account_but_cannot_confirm_booking(self):
        self.payment.status = QuotePayment.Status.PAID
        self.payment.paid_at = timezone.now()
        self.payment.provider_id = 5321
        self.payment.save()
        with override_settings(FLUTTERWAVE_SECRET_KEY="FLWSECK-live-placeholder"):
            self.assertEqual(self.post("start", {"quoteId": str(self.quote.pk)}).status_code, 409)
            form = ConfirmationForm(data={"trip": self.trip.pk, "supplier": "Hotel", "reference": "TEST", "itinerary": "Cairo"})
            self.assertFalse(form.is_valid())
            self.assertIn("A test payment cannot confirm", str(form.errors["trip"]))
        self.traveller.delete()
        self.payment.refresh_from_db()
        self.assertIsNone(self.payment.quote_id)
        self.assertEqual(self.payment.provider_id, 5321)
