from datetime import timedelta
from decimal import Decimal
from io import BytesIO
from unittest.mock import patch
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.core import mail
from django.test import Client, TestCase, override_settings
from django.utils import timezone
from pypdf import PdfReader

from .mail_delivery import claim, deliver
from .models import Confirmation, DuffelStayBooking, EmailDelivery, Message, Quote, QuotePayment, Trip, TripStatusUpdate
from .traveller_mail import notify


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
                   PUBLIC_ORIGIN="https://www.crossworldtravel.com")
class TripDocumentTests(TestCase):
    def setUp(self):
        self.owner = get_user_model().objects.create_user("owner", email="owner@example.test", first_name="Ali <A>")
        self.client.force_login(self.owner)
        self.date = timezone.localdate() + timedelta(days=10)

    def trip(self, service="holiday"):
        return Trip.objects.create(owner=self.owner, service=service, departure=self.date,
                                   destination="Cairo", travellers=2, client_id=uuid4())

    def pdf(self, trip):
        response = self.client.get(f"/api/trips/{trip.pk}/document.pdf")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/pdf")
        self.assertIn("no-store", response["Cache-Control"])
        self.assertIn("attachment;", response["Content-Disposition"])
        return " ".join(page.extract_text() for page in PdfReader(BytesIO(response.content)).pages)

    def test_private_download_and_preview_for_every_service(self):
        other = Client()
        other.force_login(get_user_model().objects.create_user("other"))
        for service, _ in Trip.SERVICES:
            with self.subTest(service=service):
                trip = self.trip(service)
                trip.destination = "القاهرة"
                trip.save()
                text = self.pdf(trip)
                self.assertNotIn("Booking confirmed", text)
                self.assertNotIn("Total paid", text)
                self.assertIn("Application received" if service in ("approval", "visa") else "Request received", text)
                path = f"/api/trips/{trip.pk}/document.pdf?view=1"
                self.assertIn("inline;", self.client.get(path)["Content-Disposition"])
                self.assertEqual(other.get(path).status_code, 404)
                self.assertEqual(Client().get(path).status_code, 401)

    def test_submit_replay_emails_owner_once_with_secure_link(self):
        data = {"clientId": str(uuid4()), "destination": "Giza", "service": "egypt",
                "departure": str(self.date), "travellers": 1}
        with self.captureOnCommitCallbacks(execute=True):
            for _ in range(2):
                response = self.client.post("/api/trips/create", data, content_type="application/json")
                self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(len(mail.outbox), 1)
        message = mail.outbox[0]
        self.assertEqual(message.to, [self.owner.email])
        self.assertEqual(message.reply_to, ["info@crossworldtravel.com"])
        self.assertIn("Cross World Travel", message.from_email)
        self.assertIn("Request received", message.subject)
        self.assertFalse(message.attachments)
        html = message.alternatives[0][0]
        self.assertIn("Ali &lt;A&gt;", html)
        self.assertIn("https://www.crossworldtravel.com/#trip/" + response.json()["id"], html)
        self.assertIn("download your PDF", message.body)
        self.assertFalse(EmailDelivery.objects.exists())

    def test_self_service_copy_is_private_rate_limited_and_never_changes_an_application(self):
        trip = self.trip("approval")
        path = f"/api/trips/{trip.pk}/document/email"
        other = Client()
        other.force_login(get_user_model().objects.create_user("other"))
        self.assertEqual(other.post(path, {}, content_type="application/json").status_code, 404)
        self.assertEqual(self.client.post(path, {"to": "wrong@example.test"}, content_type="application/json").status_code, 400)
        self.assertFalse(mail.outbox)
        result = self.client.post(path, {}, content_type="application/json")
        self.assertEqual(result.json(), {"sent": True})
        self.assertEqual(self.client.post(path, {}, content_type="application/json").status_code, 429)
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(mail.outbox[0].to, [self.owner.email])
        self.assertIn("Application summary", mail.outbox[0].subject)
        self.assertIn(f"/#trip/{trip.pk}", mail.outbox[0].body)
        self.assertFalse(trip.messages.exists())
        self.assertFalse(trip.quotes.exists())

    def test_hotel_test_total_and_property_balance_are_separate(self):
        trip = self.trip("hotel")
        now = timezone.now()
        stay = DuffelStayBooking.objects.create(
            owner=self.owner, trip=trip, client_id=uuid4(), accommodation="Grand Hotel", destination="Cairo",
            check_in=self.date, check_out=self.date + timedelta(days=4), adults=2, rooms=1,
            status="booked", test=True, amount=Decimal("270"), currency="GBP", booking_reference="ABC123",
            due_at_accommodation_amount=Decimal("48.20"), due_at_accommodation_currency="EUR",
            guest_data="PRIVATE", paid_at=now, booked_at=now,
        )
        text = self.pdf(trip)
        for expected in ("Grand Hotel", "Test total", "GBP 270.00", "Due at property", "EUR 48.20"):
            self.assertIn(expected, text)
        self.assertNotIn("PRIVATE", text)
        with self.captureOnCommitCallbacks(execute=True):
            notify(trip, "booked", test=True)
        self.assertIn("Test", mail.outbox[0].subject)
        self.assertIn("No real payment", mail.outbox[0].body)
        self.assertIn("Grand Hotel", mail.outbox[0].body)
        self.assertIn("Due at property  EUR 48.20", mail.outbox[0].body)
        stay.payment_alert = "charge.refunded"
        stay.save()
        self.assertNotIn("GBP 270", self.pdf(trip))
        notify(trip, "booked", test=True)
        self.assertIsNone(deliver(claim()))
        self.assertEqual(len(mail.outbox), 1)

    def test_paid_fee_does_not_grant_approval_or_expose_documents(self):
        trip = self.trip("approval")
        quote = Quote.objects.create(trip=trip, amount="70.00", currency="GBP", valid_until=self.date,
                                     details="PRIVATE", accepted=timezone.now())
        payment = QuotePayment.objects.create(quote=quote, amount="70.00", currency="GBP", status="paid",
                                              paid_at=timezone.now(), processor="stripe",
                                              stripe_session_id="cs_test_sample", stripe_payment_intent="pi_sample")
        notify(trip, "paid")
        self.assertTrue(deliver(claim()))
        self.assertIn("Payment received", mail.outbox[0].subject)
        text = self.pdf(trip)
        self.assertIn("GBP 70.00", text)
        self.assertNotIn("Approved", text)
        self.assertNotIn("PRIVATE", text)
        message = Message.objects.create(trip=trip, staff=True, body="PRIVATE")
        TripStatusUpdate.objects.create(message=message, stage="approved")
        notify(trip, "decision", message=message)
        self.assertTrue(deliver(claim()))
        self.assertNotIn("PRIVATE", mail.outbox[1].body)
        self.assertIn("Approved", self.pdf(trip))
        payment.payment_alert = "refund"
        payment.save()
        self.assertNotIn("Total paid", self.pdf(trip))

    def test_mail_outage_retries_and_changed_email_is_never_used(self):
        trip = self.trip()
        Confirmation.objects.create(trip=trip, supplier="Travel partner", reference="A123", itinerary="Hotel and transfer")
        self.assertIn("Booking confirmed", self.pdf(trip))
        self.assertNotIn("Total paid", self.pdf(trip))
        notify(trip, "booked")
        with patch("travel.mail_delivery.EmailMultiAlternatives.send", return_value=0), self.assertLogs("travel.mail_delivery"):
            self.assertFalse(deliver(claim()))
        job = EmailDelivery.objects.get()
        self.assertEqual(job.attempts, 1)
        self.assertIsNone(claim())
        EmailDelivery.objects.update(due=timezone.now())
        self.assertTrue(deliver(claim()))
        self.assertEqual(len(mail.outbox), 1)
        self.assertIn("Booking confirmed", mail.outbox[0].subject)
        notify(trip, "booked")
        self.owner.email = "changed@example.test"
        self.owner.save()
        self.assertIsNone(deliver(claim()))
        self.assertEqual(len(mail.outbox), 1)
