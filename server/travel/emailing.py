import logging
from email.utils import formataddr, parseaddr

from django.conf import settings
from django.template.loader import render_to_string


log = logging.getLogger(__name__)


def outbound_sender():
    """Keep Hostinger's authenticated mailbox and the From address aligned."""
    configured_name, configured_email = parseaddr(settings.DEFAULT_FROM_EMAIL)
    smtp_user = settings.EMAIL_HOST_USER.strip()
    is_smtp = settings.EMAIL_BACKEND == "django.core.mail.backends.smtp.EmailBackend"
    if is_smtp and smtp_user and configured_email.casefold() != smtp_user.casefold():
        log.warning("MAIL_FROM does not match SMTP_USER; using the authenticated mailbox as sender.")
        return formataddr((configured_name or "Cross World Travel", smtp_user))
    return settings.DEFAULT_FROM_EMAIL


def account_email(purpose, token):
    if purpose == "reset":
        subject = "Reset your Cross World Travel password"
        title = "Reset your password"
        intro = "We received a request to reset the password for your Cross World Travel account."
        action = "Reset password"
    else:
        subject = "Finish setting up your Cross World Travel account"
        title = "Your travel account is almost ready"
        intro = "Choose a password to finish setting up your Cross World Travel account."
        action = "Choose a password"

    origin = settings.PUBLIC_ORIGIN
    url = f"{origin}/#setup={token}"
    minutes = settings.PASSWORD_RESET_TIMEOUT // 60
    expiry = f"This link expires in {minutes} minutes and can only be used once."
    notice = "If you didn’t request this email, you can ignore it."
    plain = (
        f"Cross World Travel\n\n{title}\n\n{intro}\n\n{action}:\n{url}\n\n{expiry}\n{notice}\n"
        f"\nNeed help? Contact {settings.TRAVEL_DESK_EMAIL}\n"
    )
    html = render_to_string(
        "travel/email/account.html",
        {
            "subject": subject,
            "title": title,
            "intro": intro,
            "action": action,
            "url": url,
            "expiry": expiry,
            "notice": notice,
            "contact_email": settings.TRAVEL_DESK_EMAIL,
            "logo_url": f"{origin}/favicon.png",
        },
    )
    sender = outbound_sender()
    return subject, plain, html, sender


def smtp_is_configured():
    if settings.EMAIL_BACKEND != "django.core.mail.backends.smtp.EmailBackend":
        return True
    return all(
        (
            settings.EMAIL_HOST,
            settings.EMAIL_HOST_USER,
            settings.EMAIL_HOST_PASSWORD,
            settings.DEFAULT_FROM_EMAIL,
        )
    )


def support_email(reference, service, destination, body, url):
    subject = f"New support message · {reference}"
    plain = (
        f"{service} · {destination}\n{reference}\n\n{body}\n\n"
        f"Open the support conversation after signing in with your staff account:\n{url}\n"
    )
    html = render_to_string("travel/email/support.html", {
        "reference": reference, "service": service, "destination": destination, "body": body, "url": url,
    })
    return subject, plain, html
