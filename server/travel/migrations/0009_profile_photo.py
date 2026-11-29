import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def protect_photo_table(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    table = schema_editor.quote_name(apps.get_model("travel", "ProfilePhoto")._meta.db_table)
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
        ("travel", "0008_emaildelivery_message"),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]
    operations = [
        migrations.CreateModel(
            name="ProfilePhoto",
            fields=[
                (
                    "user",
                    models.OneToOneField(
                        on_delete=django.db.models.deletion.CASCADE,
                        primary_key=True,
                        serialize=False,
                        to=settings.AUTH_USER_MODEL,
                    ),
                ),
                ("content", models.BinaryField()),
            ],
        ),
        migrations.RunPython(protect_photo_table, migrations.RunPython.noop),
    ]
