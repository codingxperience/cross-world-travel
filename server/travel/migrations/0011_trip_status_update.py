import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def protect_status_updates(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    name = apps.get_model("travel", "TripStatusUpdate")._meta.db_table
    table = schema_editor.quote_name(name)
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
        ("travel", "0010_quote_payment"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.CreateModel(
            name="TripStatusUpdate",
            fields=[
                ("message", models.OneToOneField(
                    on_delete=django.db.models.deletion.CASCADE, primary_key=True, related_name="status_update",
                    serialize=False, to="travel.message",
                )),
                ("stage", models.CharField(max_length=12, choices=[
                    ("reviewing", "Travel desk reviewing"), ("waiting", "Waiting for traveller"),
                    ("documents", "Documents verified"), ("review", "Under review with the authority"),
                    ("approved", "Approved"), ("declined", "Not approved"),
                ])),
                ("updated_by", models.ForeignKey(
                    null=True, on_delete=django.db.models.deletion.SET_NULL, to=settings.AUTH_USER_MODEL,
                )),
            ],
        ),
        migrations.RunPython(protect_status_updates, migrations.RunPython.noop),
    ]
