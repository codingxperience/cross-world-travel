import json
import secrets
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from pathlib import Path
from unittest.mock import patch
from uuid import uuid4

from django.contrib.admin.models import LogEntry
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.contrib.sessions.models import Session
from django.core import mail
from django.core.management import call_command
from django.db import close_old_connections, connections
from django.test import (
    Client,
    TestCase,
    TransactionTestCase,
    override_settings,
    skipUnlessDBFeature,
)
from django.utils import timezone

from .emailing import outbound_sender
from .models import DeviceSession, EmailDelivery, EmailLink, Message, Quote, Trip, Window
from .mail_delivery import claim, deliver, start_account_delivery
from .security import allowance


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class OperationsTests(TestCase):
    @override_settings(
        EMAIL_BACKEND="django.core.mail.backends.smtp.EmailBackend",
        EMAIL_HOST_USER="info@crossworldtravel.com",
        DEFAULT_FROM_EMAIL="cwt@crossworldtravelagency.com",
    )
    def test_smtp_sender_matches_authenticated_mailbox(self):
        self.assertEqual(
            outbound_sender(),
            "Cross World Travel <info@crossworldtravel.com>",
        )

    def test_account_delivery_finishes_attempt_before_returning(self):
        job = EmailDelivery(
            email="mail@example.test",
            purpose="reset",
            due=timezone.now(),
        )
        with (
            patch("travel.mail_delivery.claim", return_value=job) as claim_job,
            patch("travel.mail_delivery.deliver", return_value=True) as send,
        ):
            self.assertTrue(start_account_delivery(job.pk))
        claim_job.assert_called_once_with(job.pk)
        send.assert_called_once_with(job)

    @override_settings(VERCEL=True, INVITE_ONLY=False)
    def test_account_email_schedules_only_its_queued_job_after_commit(self):
        existing = "existing@example.test"
        get_user_model().objects.create_user(existing, email=existing)
        earlier = EmailDelivery.objects.create(email="older@example.test", purpose="register", due=timezone.now())
        for email, purpose in (("new@example.test", "register"), (existing, "reset")):
            with self.subTest(purpose=purpose), patch("travel.api.start_account_delivery") as start:
                with self.captureOnCommitCallbacks(execute=True):
                    result = self.client.post(
                        "/api/email", {"email": email, "purpose": purpose},
                        content_type="application/json", HTTP_X_VERCEL_FORWARDED_FOR="203.0.113.7",
                    )
                    self.assertEqual(result.status_code, 200)
                    start.assert_not_called()
                job = EmailDelivery.objects.get(email=email)
                start.assert_called_once_with(job.pk)
                self.assertTrue(deliver(claim(job.pk)))
                self.assertEqual(mail.outbox[-1].to, [email])
                self.assertEqual(mail.outbox[-1].reply_to, ["info@crossworldtravel.com"])
                self.assertIn("info@crossworldtravel.com", mail.outbox[-1].body)
                self.assertIn('href="mailto:info@crossworldtravel.com"', mail.outbox[-1].alternatives[0].content)
        self.assertEqual(EmailDelivery.objects.get().pk, earlier.pk)

    def test_operator_quote_and_traveller_acceptance(self):
        operator = get_user_model().objects.create_user("desk", is_staff=True)
        guest = get_user_model().objects.create_user("guest")
        trip = Trip.objects.create(
            owner=guest,
            client_id=uuid4(),
            service="flight",
            destination="Giza",
            departure=timezone.localdate(),
            travellers=2,
        )
        self.client.force_login(operator)
        values = {
            "trip": str(trip.pk),
            "amount": "890.00",
            "currency": "USD",
            "details": "Two return fares including taxes",
            "valid_until": str(timezone.localdate() + timedelta(days=2)),
            "_save": "Save",
        }
        self.assertEqual(
            self.client.post("/staff/travel/quote/add/", values).status_code, 403
        )
        call_command("setup_desk")
        operator.groups.add(Group.objects.get(name="Travel desk"))
        self.assertEqual(
            self.client.post("/staff/travel/quote/add/", values).status_code, 302
        )
        quote = Quote.objects.get(trip=trip)
        client = Client()
        client.force_login(guest)
        r = client.get(f"/api/trips/{trip.pk}").json()
        self.assertEqual(r["quote"]["amount"], "890.00")
        client.post(
            f"/api/trips/{trip.pk}/accept",
            {"quoteId": str(quote.pk)},
            content_type="application/json",
        )
        quote.refresh_from_db()
        self.assertIsNotNone(quote.accepted)
        self.assertEqual(
            self.client.post("/staff/travel/quote/add/", values).status_code, 200
        )
        self.assertEqual(trip.quotes.count(), 1)
        issued = {
            "trip": str(trip.pk),
            "supplier": "Test supplier",
            "reference": "QA-001",
            "itinerary": "Customer approved itinerary.",
            "_save": "Save",
        }
        self.assertEqual(
            self.client.post("/staff/travel/confirmation/add/", issued).status_code, 302
        )
        detail = client.get(f"/api/trips/{trip.pk}").json()
        self.assertEqual(detail["confirmation"]["reference"], "QA-001")
        self.assertEqual(self.client.get("/staff/auth/user/").status_code, 403)
        self.assertTrue(LogEntry.objects.filter(object_id=str(quote.pk)).exists())
        password = secrets.token_urlsafe(24)
        guest.set_password(password)
        guest.save()
        client.force_login(guest)
        self.assertEqual(
            client.post(
                "/api/delete", {"password": password}, content_type="application/json"
            ).status_code,
            200,
        )
        self.assertFalse(LogEntry.objects.filter(object_id=str(quote.pk)).exists())

    def test_failed_mail_retries_without_storing_raw_link(self):
        row = EmailDelivery.objects.create(
            email="mail@example.test", purpose="register", due=timezone.now()
        )
        with patch(
            "travel.mail_delivery.EmailMultiAlternatives.send", side_effect=OSError
        ):
            call_command("deliver_mail")
        row.refresh_from_db()
        self.assertEqual(row.attempts, 1)
        self.assertGreater(row.due, timezone.now())
        self.assertEqual(EmailLink.objects.count(), 0)
        row.due = timezone.now()
        row.save()
        call_command("deliver_mail")
        self.assertEqual(EmailDelivery.objects.count(), 0)
        self.assertEqual(len(mail.outbox), 1)

    @override_settings(INVITE_ONLY=True)
    def test_support_notification_is_sent_to_cwt_with_a_private_console_link(self):
        user = get_user_model().objects.create_user(
            "traveller@example.test", email="traveller@example.test"
        )
        trip = Trip.objects.create(
            owner=user,
            client_id=uuid4(),
            service="holiday",
            destination="Cairo",
            departure=timezone.localdate(),
            travellers=2,
        )
        message = Message.objects.create(trip=trip, body="Please call me tomorrow.")
        EmailDelivery.objects.create(
            email="info@crossworldtravel.com",
            purpose="support",
            message=message,
            due=timezone.now(),
        )

        call_command("deliver_mail")

        self.assertEqual(len(mail.outbox), 1)
        notification = mail.outbox[0]
        self.assertEqual(notification.to, ["info@crossworldtravel.com"])
        self.assertIn("Please call me tomorrow.", notification.body)
        self.assertIn("Open support conversation", notification.alternatives[0].content)
        self.assertIn(f'/staff/travel/message/{message.pk}/change/"', notification.alternatives[0].content)
        self.assertIn(
            f"/staff/travel/message/{message.pk}/change/", notification.body
        )
        self.assertEqual(EmailDelivery.objects.count(), 0)

    def test_failed_support_notification_remains_queued_for_later_retry(self):
        user = get_user_model().objects.create_user(
            "traveller@example.test", email="traveller@example.test"
        )
        trip = Trip.objects.create(
            owner=user,
            client_id=uuid4(),
            service="holiday",
            destination="Cairo",
            departure=timezone.localdate(),
            travellers=2,
        )
        message = Message.objects.create(trip=trip, body="Please call me tomorrow.")
        job = EmailDelivery.objects.create(
            email="info@crossworldtravel.com",
            purpose="support",
            message=message,
            due=timezone.now(),
            attempts=3,
        )
        with patch(
            "travel.mail_delivery.EmailMultiAlternatives.send", side_effect=OSError
        ):
            call_command("deliver_mail")

        job.refresh_from_db()
        self.assertEqual(job.attempts, 4)
        self.assertIsNone(job.lease)
        self.assertGreater(job.due, timezone.now() + timedelta(hours=5))

    @override_settings(
        EMAIL_BACKEND="django.core.mail.backends.smtp.EmailBackend",
        EMAIL_HOST="",
        EMAIL_HOST_USER="",
        EMAIL_HOST_PASSWORD="",
        DEFAULT_FROM_EMAIL="",
    )
    def test_mail_worker_leaves_jobs_queued_until_smtp_is_configured(self):
        row = EmailDelivery.objects.create(
            email="traveller@example.test", purpose="reset", due=timezone.now()
        )

        call_command("deliver_mail")

        row.refresh_from_db()
        self.assertEqual(row.attempts, 0)
        self.assertIsNone(row.lease)
        self.assertTrue(EmailDelivery.objects.filter(pk=row.pk).exists())


class MailCronConfigTests(TestCase):
    def test_vercel_schedules_account_and_support_mail_dispatch(self):
        config_path = Path(__file__).resolve().parents[2] / "vercel.json"
        config = json.loads(config_path.read_text(encoding="utf-8"))
        schedules = {job["path"]: job["schedule"] for job in config["crons"]}

        self.assertEqual(schedules["/internal/cron/mail"], "*/5 * * * *")


class MailCronTests(TestCase):
    @override_settings(CRON_SECRET="c" * 48)
    def test_cron_rejects_missing_and_incorrect_bearer_credentials(self):
        job = EmailDelivery.objects.create(
            email="mail@example.test", purpose="register", due=timezone.now()
        )

        for authorization in ("", "Bearer incorrect"):
            with self.subTest(authorization=authorization):
                response = self.client.get(
                    "/internal/cron/mail", HTTP_AUTHORIZATION=authorization
                )
                self.assertEqual(response.status_code, 404)

        job.refresh_from_db()
        self.assertEqual(job.attempts, 0)

    @override_settings(
        CRON_SECRET="c" * 48,
        EMAIL_BACKEND="django.core.mail.backends.smtp.EmailBackend",
        EMAIL_HOST="",
        EMAIL_HOST_USER="",
        EMAIL_HOST_PASSWORD="",
        DEFAULT_FROM_EMAIL="",
    )
    def test_authorized_mail_cron_reports_missing_smtp_instead_of_success(self):
        response = self.client.get(
            "/internal/cron/mail",
            HTTP_AUTHORIZATION=f"Bearer {'c' * 48}",
        )

        self.assertEqual(response.status_code, 503)

    @override_settings(
        CRON_SECRET="c" * 48,
        EMAIL_BACKEND="django.core.mail.backends.smtp.EmailBackend",
        EMAIL_HOST="smtp.example.test",
        EMAIL_HOST_USER="desk@example.test",
        EMAIL_HOST_PASSWORD="test-password",
        DEFAULT_FROM_EMAIL="desk@example.test",
    )
    def test_authorized_mail_cron_reports_provider_failure_and_keeps_retry(self):
        email = "traveller@example.test"
        get_user_model().objects.create_user(
            username=email, email=email, password="test-password"
        )
        job = EmailDelivery.objects.create(
            email=email, purpose="reset", due=timezone.now()
        )

        with patch(
            "travel.mail_delivery.EmailMultiAlternatives.send",
            side_effect=OSError("temporary provider failure"),
        ):
            response = self.client.get(
                "/internal/cron/mail",
                HTTP_AUTHORIZATION=f"Bearer {'c' * 48}",
            )

        job.refresh_from_db()
        self.assertEqual(response.status_code, 503)
        self.assertEqual(job.attempts, 1)
        self.assertIsNone(job.lease)
        self.assertGreater(job.due, timezone.now())

    @override_settings(CRON_SECRET="c" * 48)
    def test_authorized_cron_processes_at_most_five_mail_jobs(self):
        due = timezone.now()
        EmailDelivery.objects.bulk_create(
            [
                EmailDelivery(
                    email=f"mail-{index}@example.test",
                    purpose="register",
                    due=due,
                )
                for index in range(7)
            ]
        )

        with patch("travel.management.commands.deliver_mail.deliver") as deliver:
            response = self.client.get(
                "/internal/cron/mail",
                HTTP_AUTHORIZATION=f"Bearer {'c' * 48}",
            )

        self.assertEqual(response.status_code, 204)
        self.assertEqual(deliver.call_count, 5)
        self.assertEqual(EmailDelivery.objects.filter(attempts=1).count(), 5)
        self.assertEqual(EmailDelivery.objects.filter(attempts=0).count(), 2)

    @override_settings(CRON_SECRET="c" * 48)
    def test_authorized_prune_cron_removes_expired_security_records(self):
        expired = timezone.now() - timedelta(seconds=1)
        user = get_user_model().objects.create_user("expired-session")
        DeviceSession.objects.create(
            digest="d" * 64,
            user=user,
            auth_hash="old-auth-hash",
            expires=expired,
        )
        EmailLink.objects.create(
            digest="e" * 64,
            email="expired@example.test",
            purpose="register",
            expires=expired,
        )
        Window.objects.create(key="w" * 64, expires=expired)
        Session.objects.create(
            session_key="expired-session-key",
            session_data="",
            expire_date=expired,
        )

        response = self.client.get(
            "/internal/cron/prune",
            HTTP_AUTHORIZATION=f"Bearer {'c' * 48}",
        )

        self.assertEqual(response.status_code, 204)
        self.assertEqual(DeviceSession.objects.count(), 0)
        self.assertEqual(EmailLink.objects.count(), 0)
        self.assertEqual(Window.objects.count(), 0)
        self.assertEqual(Session.objects.count(), 0)


class ConcurrentWrites(TransactionTestCase):
    @skipUnlessDBFeature("has_select_for_update")
    def test_shared_window_is_atomic(self):
        def worker(_):
            close_old_connections()
            try:
                return allowance("concurrent", "one", 4, 86400)
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=8) as executor:
            self.assertEqual(sum(executor.map(worker, range(12))), 4)

    @skipUnlessDBFeature("has_select_for_update")
    def test_concurrent_submission_uses_one_trip(self):
        user = get_user_model().objects.create_user("traveller")
        payload = {
            "clientId": str(uuid4()),
            "service": "flight",
            "departure": str(timezone.localdate()),
            "destination": "Nairobi",
            "travellers": 1,
        }

        def submit(_):
            close_old_connections()
            try:
                c = Client()
                c.force_login(user)
                r = c.post(
                    "/api/trips/create", payload, content_type="application/json"
                )
                return r.json()["id"]
            finally:
                connections.close_all()

        with ThreadPoolExecutor(max_workers=4) as executor:
            self.assertEqual(len(set(executor.map(submit, range(4)))), 1)
        self.assertEqual(Trip.objects.count(), 1)
