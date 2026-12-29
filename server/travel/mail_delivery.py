import logging
import secrets
from datetime import timedelta
from smtplib import SMTPException
from uuid import uuid4

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.mail import EmailMultiAlternatives
from django.db import connection, transaction
from django.urls import reverse
from django.utils import timezone

from travel.emailing import account_email, outbound_sender, support_email
from travel.models import EmailDelivery, EmailLink, Message
from travel.request_status import reference
from travel.security import digest
from travel.traveller_mail import PURPOSES, sender_address, traveller_email

log = logging.getLogger(__name__)


def start_delivery(job_id):
    """Attempt delivery in the request; the scheduled worker retries failures."""
    try:
        job = claim(job_id)
        if job:
            return deliver(job)
    except Exception:
        log.exception("Immediate email delivery failed.")
        return False
    return None


start_account_delivery = start_delivery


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
        if job.purpose == "support" or job.purpose in PURPOSES:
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
    sender = settings.DEFAULT_FROM_EMAIL
    try:
        if job.purpose in PURPOSES:
            content = traveller_email(job, message)
            if not content:
                current.delete()
                return None
            subject, plain, html = content
            sender = sender_address()
            reply_to = [settings.TRAVEL_DESK_EMAIL]
        elif message:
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
            sender = outbound_sender()
            reply_to = None
        else:
            subject, plain, html, sender = account_email(job.purpose, token)
            reply_to = [settings.TRAVEL_DESK_EMAIL]
        email = EmailMultiAlternatives(subject, plain, sender, [job.email], reply_to=reply_to)
        email.attach_alternative(html, "text/html")
        if email.send() != 1:
            raise SMTPException("SMTP backend did not accept the message")
    except (OSError, SMTPException):
        if token:
            EmailLink.objects.filter(digest=digest(token)).delete()
        log.warning(
            "Email delivery failed for %s (attempt %d; SMTP host=%s, authenticated user=%s, sender=%s).",
            job.purpose,
            job.attempts,
            settings.EMAIL_HOST,
            settings.EMAIL_HOST_USER,
            sender,
            exc_info=True,
        )
        if job.attempts >= 4 and (job.purpose == "support" or job.purpose in PURPOSES):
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
