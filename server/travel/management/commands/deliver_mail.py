import logging

from django.core.management.base import BaseCommand, CommandError

from travel.emailing import smtp_is_configured
from travel.mail_delivery import claim, deliver

log = logging.getLogger(__name__)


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
