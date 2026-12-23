import logging
import secrets
from datetime import timedelta
from smtplib import SMTPException
from threading import BoundedSemaphore, Thread
from uuid import uuid4

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import EmailMultiAlternatives
from django.db import connection, connections, transaction
from django.urls import reverse
from django.utils import timezone

from travel.emailing import account_email, support_email
from travel.models import EmailDelivery, EmailLink, Message
from travel.request_status import reference
from travel.security import digest

log = logging.getLogger(__name__)
immediate_slots = BoundedSemaphore(2)


def start_account_delivery(job_id):
    """Try delivery after commit. The scheduled worker can recover any unclaimed or expired job."""
    if not immediate_slots.acquire(blocking=False):
        return

    def send():
        try:
            job = claim(job_id)
            if job:
                deliver(job)
        except Exception:
            log.exception("Immediate account email delivery failed.")
        finally:
            connections.close_all()
            immediate_slots.release()

    try:
        Thread(target=send, name="account-email", daemon=True).start()
    except RuntimeError:
        immediate_slots.release()
        log.warning("Account email will be sent by the scheduled worker.")


def claim(job_id=None):
    now = timezone.now()
    with transaction.atomic():
        pending = EmailDelivery.objects.select_for_update(
            skip_locked=connection.features.has_select_for_update_skip_locked
        )
        pending = pending.filter(due__lte=now)
        if job_id is not None:
            pending = pending.filter(pk=job_id)
        job = pending.order_by("due", "pk").first()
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
            subject, plain, html = support_email(
                reference(message.trip), message.trip.get_service_display(), message.trip.destination, body, link
            )
            sender = settings.DEFAULT_FROM_EMAIL
            reply_to = None
        else:
            subject, plain, html, sender = account_email(job.purpose, token)
            reply_to = [settings.TRAVEL_DESK_EMAIL]
        email = EmailMultiAlternatives(subject, plain, sender, [job.email], reply_to=reply_to)
        email.attach_alternative(html, "text/html")
        email.send()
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
