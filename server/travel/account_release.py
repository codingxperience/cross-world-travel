"""One-release, fixed-target migration using the authenticated production scheduler."""
import os
from copy import deepcopy
from urllib.parse import urlsplit, urlunsplit

from django.conf import settings
from django.contrib.auth.models import Group, Permission
from django.core.management import call_command
from django.db import connections
from django.db.migrations.executor import MigrationExecutor
from django.db.migrations.recorder import MigrationRecorder
from django.http import HttpResponse
from django.views.decorators.http import require_GET

from .cron import _authorized
from .database import database_config_from_url

TARGET = ("travel", "0019_account_offers_ratings")
PREVIOUS = ("travel", "0018_egypt_approval_price_currency")
ALIAS = "account_release"
PERMS = {"view_traveloffer", "add_traveloffer", "change_traveloffer",
         "delete_traveloffer", "view_apprating"}


def ready(alias):
    return (
        TARGET in MigrationRecorder(connections[alias]).applied_migrations()
        and Group.objects.using(alias).filter(name="Travel desk").exists()
        and set(Permission.objects.using(alias).filter(
            group__name="Travel desk", content_type__app_label="travel",
            codename__in=PERMS).values_list("codename", flat=True)) == PERMS
    )


@require_GET
def readiness(request):
    if not settings.VERCEL or settings.VERCEL_ENV != "production":
        return HttpResponse(status=404)
    return HttpResponse(status=204 if ready("default") else 503,
                        headers={"Cache-Control": "no-store"})


@require_GET
def run(request):
    if not settings.VERCEL or settings.VERCEL_ENV != "production" or not _authorized(request):
        return HttpResponse(status=404)
    if ready("default"):
        return HttpResponse(status=204)
    url = os.environ.get("DIRECT_URL", "").strip()
    if not url:
        source = urlsplit(os.environ["DATABASE_URL"])
        if not source.hostname.endswith(".pooler.supabase.com") or source.port not in (5432, 6543):
            return HttpResponse(status=503)
        url = urlunsplit(source._replace(netloc=source.netloc.rsplit(":", 1)[0] + ":5432", query=""))
    config = deepcopy(connections.databases["default"])
    config.update(database_config_from_url(url, sslmode="verify-full", serverless=False))
    config["CONN_MAX_AGE"] = 0
    connections.databases[ALIAS] = config
    conn = connections[ALIAS]
    try:
        with conn.cursor() as cursor:
            cursor.execute("SET lock_timeout = '3s'")
            cursor.execute("SET statement_timeout = '30s'")
            cursor.execute("SELECT pg_try_advisory_lock(%s)", [2018420019])
            if not cursor.fetchone()[0]:
                return HttpResponse(status=503)
        plan = MigrationExecutor(conn).migration_plan([TARGET])
        steps = [(step.app_label, step.name) for step, backwards in plan if not backwards]
        if len(steps) != len(plan) or steps not in ([], [TARGET], [PREVIOUS, TARGET]):
            return HttpResponse(status=503)
        call_command("migrate", *TARGET, database=ALIAS, interactive=False, verbosity=0)
        group, _ = Group.objects.using(ALIAS).get_or_create(name="Travel desk")
        permission_ids = Permission.objects.using(ALIAS).filter(
            content_type__app_label="travel", codename__in=PERMS).values_list("pk", flat=True)
        for permission_id in permission_ids:
            Group.permissions.through.objects.using(ALIAS).get_or_create(
                group_id=group.pk, permission_id=permission_id)
        return HttpResponse(status=204 if ready(ALIAS) else 503)
    finally:
        conn.close()
