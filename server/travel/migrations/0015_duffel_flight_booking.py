# Generated for Duffel flight checkout.

import uuid

import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models
from django.db.models import Q


def protect_duffel_flight_bookings(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    model = apps.get_model("travel", "DuffelFlightBooking")
    table = schema_editor.quote_name(model._meta.db_table)
    with schema_editor.connection.cursor() as cursor:
        cursor.execute(
            "SELECT rolname FROM pg_roles WHERE rolname IN (%s, %s, %s)",
            ["anon", "authenticated", "service_role"],
        )
        roles = ["PUBLIC", *(schema_editor.quote_name(row[0]) for row in cursor.fetchall())]
    schema_editor.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    schema_editor.execute(f"REVOKE ALL ON {table} FROM {', '.join(roles)}")


class Migration(migrations.Migration):
    dependencies = [
        ("travel", "0014_egypt_approval_guardian"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="DuffelFlightBooking",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("client_id", models.UUIDField()),
                ("offer_id", models.CharField(max_length=64)),
                ("amount", models.DecimalField(decimal_places=4, max_digits=14)),
                ("supplier_amount", models.DecimalField(decimal_places=4, max_digits=14)),
                ("service_fee", models.DecimalField(decimal_places=4, max_digits=14)),
                ("currency", models.CharField(max_length=3)),
                ("phone", models.CharField(blank=True, max_length=16)),
                ("passenger_data", models.TextField()),
                ("journey", models.JSONField()),
                ("test", models.BooleanField(default=False, editable=False)),
                ("status", models.CharField(choices=[("ready", "Ready for payment"), ("preparing", "Preparing checkout"), ("open", "Checkout open"), ("pending", "Payment pending"), ("paid", "Payment received"), ("booking", "Placing airline order"), ("booked", "Order confirmed"), ("review", "Needs staff review"), ("expired", "Checkout expired")], default="ready", max_length=10)),
                ("checkout_url", models.URLField(blank=True, max_length=500)),
                ("provider_id", models.PositiveBigIntegerField(blank=True, null=True)),
                ("duffel_order_id", models.CharField(blank=True, max_length=64)),
                ("booking_reference", models.CharField(blank=True, max_length=32)),
                ("supplier", models.CharField(blank=True, max_length=120)),
                ("itinerary", models.TextField(blank=True, max_length=4000)),
                ("failure_reason", models.CharField(blank=True, max_length=100)),
                ("created", models.DateTimeField(auto_now_add=True)),
                ("started", models.DateTimeField(blank=True, null=True)),
                ("paid_at", models.DateTimeField(blank=True, null=True)),
                ("booking_started", models.DateTimeField(blank=True, null=True)),
                ("booked_at", models.DateTimeField(blank=True, null=True)),
                ("owner", models.ForeignKey(null=True, on_delete=django.db.models.deletion.SET_NULL, to=settings.AUTH_USER_MODEL)),
                ("trip", models.OneToOneField(null=True, on_delete=django.db.models.deletion.SET_NULL, related_name="flight_booking", to="travel.trip")),
            ],
            options={
                "ordering": ["-created"],
                "constraints": [
                    models.CheckConstraint(condition=Q(amount__gt=0), name="duffel_flight_payment_positive"),
                    models.UniqueConstraint(fields=("owner", "client_id"), name="duffel_flight_owner_retry"),
                    models.UniqueConstraint(fields=("test", "provider_id"), name="duffel_flight_provider_transaction"),
                ],
            },
        ),
        migrations.RunPython(protect_duffel_flight_bookings, migrations.RunPython.noop),
    ]
