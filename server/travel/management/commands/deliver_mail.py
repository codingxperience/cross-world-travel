import logging
import secrets
from datetime import timedelta
from smtplib import SMTPException
from uuid import uuid4

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import send_mail
from django.core.management.base import BaseCommand, CommandError
from django.db import connection, transaction
from django.urls import reverse
from django.utils import timezone

from travel.emailing import smtp_is_configured
from travel.models import EmailDelivery, EmailLink, Message
from travel.security import digest

log = logging.getLogger(__name__)


def claim():
    now = timezone.now()
    with transaction.atomic():
        pending = EmailDelivery.objects.select_for_update(
            skip_locked=connection.features.has_select_for_update_skip_locked
        )
        job = pending.filter(due__lte=now).order_by("due", "pk").first()
        if job:
            job.lease, job.due = uuid4(), now + timedelta(minutes=2)
            job.attempts += 1
            job.save(update_fields=["lease", "due", "attempts"])
        return job


def deliver(job):
    current = EmailDelivery.objects.filter(pk=job.pk, lease=job.lease)
    message = None
    token = None
    with transaction.atomic():
        if not current.select_for_update().exists():
            return None
        if settings.INVITE_ONLY and job.purpose == "register":
            current.delete()
            return None
        if job.purpose == "support":
            message = (
                Message.objects.select_related("trip__owner")
                .filter(pk=job.message_id)
                .first()
            )
            if not message:
                current.delete()
                return None
        elif job.purpose in ("register", "reset"):
            exists = get_user_model().objects.filter(
                username=job.email, is_active=True
            ).exists()
            if (
                (job.purpose == "reset") != exists
                or job.created < timezone.now() - timedelta(minutes=30)
            ):
                current.delete()
                return None
            token = secrets.token_urlsafe(32)
            EmailLink.objects.update_or_create(
                email=job.email,
                defaults={
                    "purpose": job.purpose,
                    "digest": digest(token),
                    "expires": timezone.now()
                    + timedelta(seconds=settings.PASSWORD_RESET_TIMEOUT),
                },
            )
        else:
            current.delete()
            return None
    try:
        if message:
            media_kind = getattr(message, "media", None)
            body = message.body or (
                f"The traveller attached a {media_kind.get_kind_display().lower()}."
                if media_kind
                else "The traveller sent an attachment. Open the staff conversation to view it."
            )
            link = settings.PUBLIC_ORIGIN + reverse(
                "admin:travel_message_change", args=[message.pk]
            )
            content = (
                "A traveller sent a message through the Cross World Travel app.\n\n"
                f"Traveller: {message.trip.owner.email}\n"
                f"Service: {message.trip.get_service_display()}\n"
                f"Destination: {message.trip.destination}\n\n"
                f"Message: {body}\n\n"
                f"Open the staff conversation after signing in:\n{link}\n"
            )
            subject = "New Cross World Travel support message"
        else:
            content = (
                f"Open this link in your browser within 30 minutes:\n"
                f"{settings.PUBLIC_ORIGIN}/#setup={token}\n"
                "If you did not request this, ignore this email."
            )
            subject = "Choose your Cross World Travel password"
        send_mail(subject, content, settings.DEFAULT_FROM_EMAIL, [job.email])
    except (OSError, SMTPException):
        if token:
            EmailLink.objects.filter(digest=digest(token)).delete()
        log.warning("Email delivery failed for %s (attempt %d).", job.purpose, job.attempts)
        if job.attempts >= 4 and job.purpose == "support":
            current.update(due=timezone.now() + timedelta(hours=6), lease=None)
        elif job.attempts >= 4:
            current.delete()
        else:
            current.update(
                due=timezone.now() + timedelta(minutes=2**job.attempts), lease=None
            )
        return False
    else:
        current.delete()
        return True


class Command(BaseCommand):
    help = "Deliver a bounded batch of pending account and support emails."

    def add_arguments(self, parser):
        parser.add_argument(
            "--limit",
            type=int,
            default=100,
            help="Maximum number of pending emails to process (1–100).",
        )
        parser.add_argument(
            "--fail-on-delivery",
            action="store_true",
            help="Raise an error if an email could not be sent to the provider.",
        )

    def handle(self, *args, **options):
        limit = options["limit"]
        if not 1 <= limit <= 100:
            raise CommandError("The email batch limit must be between 1 and 100.")

        if not smtp_is_configured():
            log.warning("Account and support email delivery is paused until SMTP is configured.")
            return

        failed = False
        for _ in range(limit):
            job = claim()
            if not job:
                break
            if deliver(job) is False:
                failed = True
        if failed and options["fail_on_delivery"]:
            raise CommandError("One or more emails could not be delivered.")
