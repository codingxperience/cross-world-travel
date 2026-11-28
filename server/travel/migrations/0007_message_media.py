import django.db.models.deletion
from django.db import migrations, models


def protect_message_media(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    name = apps.get_model("travel", "MessageMedia")._meta.db_table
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
    dependencies = [("travel", "0006_google_sign_in")]

    operations = [
        migrations.CreateModel(
            name="MessageMedia",
            fields=[
                ("message", models.OneToOneField(
                    on_delete=django.db.models.deletion.CASCADE,
                    primary_key=True,
                    related_name="media",
                    serialize=False,
                    to="travel.message",
                )),
                ("kind", models.CharField(choices=[("photo", "Photo"), ("voice", "Voice note")], max_length=5)),
                ("client_id", models.UUIDField(db_index=True)),
                ("digest", models.CharField(max_length=64)),
                ("content", models.BinaryField()),
            ],
        ),
        migrations.RunPython(protect_message_media, migrations.RunPython.noop),
    ]
