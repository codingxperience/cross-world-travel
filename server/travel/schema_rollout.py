import os
from copy import deepcopy
from urllib.parse import urlsplit, urlunsplit

from django.conf import settings
from django.db import connections
from django.db.migrations.executor import MigrationExecutor
from django.db.migrations.recorder import MigrationRecorder
from django.http import HttpResponse
from django.views.decorators.http import require_GET

from .cron import _authorized
from .database import database_config_from_url


TARGET = ("travel", "0017_duffelstaybooking")
ALIAS = "travel_schema_rollout"
EXPECTED_PLAN = [
    ("travel", "0015_duffel_flight_booking", False),
    ("travel", "0016_alter_travellerprofile_phone", False),
    ("travel", "0017_duffelstaybooking", False),
]
EXPECTED_TABLES = {"travel_duffelflightbooking", "travel_duffelstaybooking"}


def _production(request):
    return (
        settings.VERCEL
        and os.environ.get("VERCEL_ENV") == "production"
        and _authorized(request)
    )


@require_GET
def apply_schema(request):
    if not _production(request):
        return HttpResponse(status=404)

    connection = None
    try:
        source = urlsplit(os.environ["DATABASE_URL"])
        if source.port != 6543 or not source.hostname.endswith(".pooler.supabase.com"):
            raise ValueError("Unexpected database pooler")
        direct_netloc = source.netloc.rsplit(":", 1)[0] + ":5432"
        direct_url = urlunsplit((source.scheme, direct_netloc, source.path, "", ""))

        config = deepcopy(connections.databases["default"])
        config.update(database_config_from_url(direct_url, sslmode="verify-full", serverless=False))
        config["CONN_MAX_AGE"] = 0
        connections.databases[ALIAS] = config
        connection = connections[ALIAS]

        with connection.cursor() as cursor:
            cursor.execute("SET lock_timeout = '3000ms'")
            cursor.execute("SET statement_timeout = '15000ms'")
            cursor.execute("SELECT pg_try_advisory_lock(%s)", [2018420017])
            if not cursor.fetchone()[0]:
                return HttpResponse(status=503)

        executor = MigrationExecutor(connection)
        plan = executor.migration_plan([TARGET])
        actual_plan = [(step.app_label, step.name, backwards) for step, backwards in plan]
        if plan and actual_plan != EXPECTED_PLAN:
            raise ValueError("Unexpected migration plan")
        if plan:
            executor.migrate([TARGET], plan=plan)

        tables = set(connection.introspection.table_names())
        applied = MigrationRecorder(connection).applied_migrations()
        if not EXPECTED_TABLES.issubset(tables) or any(
            ("travel", name) not in applied for _, name, _ in EXPECTED_PLAN
        ):
            raise ValueError("Duffel booking schema is incomplete")

        print("Cross World Duffel booking schema 0017 is ready.", flush=True)
        return HttpResponse(status=204)
    except Exception as error:
        print(f"Cross World schema rollout failed ({type(error).__name__}).", flush=True)
        return HttpResponse(status=503)
    finally:
        if connection is not None:
            connection.close()


@require_GET
def schema_ready(request):
    # This temporary readiness check returns no schema or database details.
    if not settings.VERCEL or os.environ.get("VERCEL_ENV") != "production":
        return HttpResponse(status=404)
    try:
        connection = connections["default"]
        applied = MigrationRecorder(connection).applied_migrations()
        tables = set(connection.introspection.table_names())
        ready = EXPECTED_TABLES.issubset(tables) and all(
            ("travel", name) in applied for _, name, _ in EXPECTED_PLAN
        )
        return HttpResponse(status=204 if ready else 503)
    except Exception as error:
        print(f"Cross World schema readiness check failed ({type(error).__name__}).", flush=True)
        return HttpResponse(status=503)
