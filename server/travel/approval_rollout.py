import os
from copy import deepcopy
from urllib.parse import urlsplit, urlunsplit

from django.conf import settings
from django.db import connections
from django.db.migrations.executor import MigrationExecutor
from django.http import HttpResponse
from django.views.decorators.http import require_GET

from .cron import _authorized
from .database import database_config_from_url


TARGET = ("travel", "0012_egypt_approval_application")
ALIAS = "approval_rollout"


@require_GET
def apply_schema(request):
    if not settings.VERCEL or os.environ.get("VERCEL_ENV") != "production" or not _authorized(request):
        return HttpResponse(status=404)
    connection = None
    try:
        source = urlsplit(os.environ["DATABASE_URL"])
        if source.port != 6543 or not source.hostname.endswith(".pooler.supabase.com"):
            raise ValueError("Unexpected database pooler")
        direct_url = urlunsplit((source.scheme, source.netloc.rsplit(":", 1)[0] + ":5432", source.path, "", ""))
        config = deepcopy(connections.databases["default"])
        config.update(database_config_from_url(direct_url, sslmode="verify-full", serverless=False))
        config["CONN_MAX_AGE"] = 0
        connections.databases[ALIAS] = config
        connection = connections[ALIAS]
        with connection.cursor() as cursor:
            cursor.execute("SET lock_timeout = '3000ms'")
            cursor.execute("SET statement_timeout = '15000ms'")
            cursor.execute("SELECT pg_try_advisory_lock(%s)", [2018420012])
            if not cursor.fetchone()[0]:
                return HttpResponse(status=503)
        executor = MigrationExecutor(connection)
        plan = executor.migration_plan([TARGET])
        if plan:
            if [(step.app_label, step.name, backwards) for step, backwards in plan] != [(TARGET[0], TARGET[1], False)]:
                raise ValueError("Unexpected migration plan")
            executor.migrate([TARGET], plan=plan)
        if not {"travel_egyptapprovalapplication", "travel_egyptapprovalprice"} <= set(connection.introspection.table_names()):
            raise ValueError("Egypt approval tables missing")
        print("Cross World Egypt approval schema 0012 is ready.", flush=True)
        return HttpResponse(status=204)
    except Exception as error:
        print(f"Cross World Egypt approval schema 0012 could not run ({type(error).__name__}).", flush=True)
        return HttpResponse(status=503)
    finally:
        if connection is not None:
            connection.close()
