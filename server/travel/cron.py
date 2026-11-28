from hmac import compare_digest

from django.conf import settings
from django.core.management import call_command
from django.core.management.base import CommandError
from django.http import HttpResponse
from django.views.decorators.http import require_GET

from .emailing import smtp_is_configured


def _authorized(request):
    secret = getattr(settings, "CRON_SECRET", "")
    authorization = request.headers.get("Authorization", "")
    expected = f"Bearer {secret}"
    return bool(secret) and len(authorization) <= len(expected) and compare_digest(
        authorization.encode("utf-8"), expected.encode("utf-8")
    )


@require_GET
def mail(request):
    if not _authorized(request):
        return HttpResponse(status=404)
    if not smtp_is_configured():
        return HttpResponse("Mail delivery is not configured.", status=503)

    try:
        call_command("deliver_mail", limit=5, fail_on_delivery=True)
    except CommandError:
        return HttpResponse("One or more emails could not be delivered.", status=503)
    return HttpResponse(status=204)


@require_GET
def prune(request):
    if not _authorized(request):
        return HttpResponse(status=404)

    call_command("prune_travel")
    return HttpResponse(status=204)
