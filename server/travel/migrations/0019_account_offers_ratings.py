# Traveller account details, staff-published offers and in-app ratings.

from decimal import Decimal

import django.core.validators
import django.db.models.deletion
from django.conf import settings
from django.db import migrations, models


def protect_new_tables(apps, schema_editor):
    if schema_editor.connection.vendor != "postgresql":
        return
    with schema_editor.connection.cursor() as cursor:
        cursor.execute(
            "SELECT rolname FROM pg_roles WHERE rolname IN (%s, %s, %s)",
            ["anon", "authenticated", "service_role"],
        )
        roles = ["PUBLIC", *(schema_editor.quote_name(row[0]) for row in cursor.fetchall())]
    for name in ("AppRating", "TravelOffer"):
        table = schema_editor.quote_name(apps.get_model("travel", name)._meta.db_table)
        schema_editor.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        schema_editor.execute(f"REVOKE ALL ON {table} FROM {', '.join(roles)}")


class Migration(migrations.Migration):

    dependencies = [
        ('travel', '0018_egypt_approval_price_currency'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.AlterField(
            model_name='travellerprofile',
            name='terms_accepted_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.CreateModel(
            name='AppRating',
            fields=[
                ('user', models.OneToOneField(on_delete=django.db.models.deletion.CASCADE, primary_key=True, serialize=False, to=settings.AUTH_USER_MODEL)),
                ('rating', models.PositiveSmallIntegerField(validators=[django.core.validators.MinValueValidator(1), django.core.validators.MaxValueValidator(5)])),
                ('comment', models.TextField(blank=True, max_length=1000)),
                ('platform', models.CharField(choices=[('web', 'Web'), ('android', 'Android'), ('ios', 'iOS')], max_length=7)),
                ('updated', models.DateTimeField(auto_now=True)),
            ],
            options={
                'verbose_name': 'app rating',
                'ordering': ['-updated'],
                'constraints': [models.CheckConstraint(condition=models.Q(('rating__gte', 1), ('rating__lte', 5)), name='app_rating_range')],
            },
        ),
        migrations.CreateModel(
            name='TravelOffer',
            fields=[
                ('id', models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name='ID')),
                ('title', models.CharField(max_length=80)),
                ('title_ar', models.CharField(blank=True, max_length=80, verbose_name='Arabic title')),
                ('summary', models.CharField(max_length=240)),
                ('summary_ar', models.CharField(blank=True, max_length=240, verbose_name='Arabic summary')),
                ('label', models.CharField(blank=True, help_text='Optional short tag, for example “Early booking”.', max_length=24)),
                ('label_ar', models.CharField(blank=True, max_length=24, verbose_name='Arabic label')),
                ('destination', models.CharField(help_text='Shown on the offer and copied into the traveller’s request.', max_length=80)),
                ('service', models.CharField(choices=[('flight', 'Flight'), ('hotel', 'Hotel'), ('holiday', 'Holiday'), ('visa', 'Visa'), ('umrah', 'Umrah'), ('egypt', 'Egypt')], default='holiday', max_length=12)),
                ('image', models.CharField(blank=True, choices=[('', 'Cross World pattern'), ('cairo', 'Cairo & Giza'), ('makkah', 'Makkah'), ('madinah', 'Madinah'), ('zanzibar', 'Zanzibar'), ('istanbul', 'Istanbul'), ('dubai', 'Dubai'), ('marrakech', 'Marrakech'), ('capetown', 'Cape Town'), ('sharm', 'Sharm El Sheikh'), ('nile', 'Luxor & Aswan'), ('maldives', 'Maldives')], max_length=16)),
                ('price_from', models.DecimalField(blank=True, decimal_places=2, help_text='Guide price per person. Leave empty to show “Price on request”.', max_digits=10, null=True, validators=[django.core.validators.MinValueValidator(Decimal('0.01'))])),
                ('currency', models.CharField(choices=[('GBP', 'GBP (£)'), ('USD', 'USD ($)')], default='GBP', max_length=3)),
                ('valid_until', models.DateField(blank=True, help_text='The offer is hidden from travellers after this date.', null=True)),
                ('position', models.PositiveSmallIntegerField(default=0, help_text='Lower numbers appear first.')),
                ('published', models.BooleanField(default=False)),
                ('created', models.DateTimeField(auto_now_add=True)),
            ],
            options={
                'ordering': ['position', '-created', 'id'],
                'indexes': [models.Index(fields=['published', 'position'], name='travel_trav_publish_fc14c2_idx')],
                'constraints': [models.CheckConstraint(condition=models.Q(('price_from__isnull', True), ('price_from__gt', 0), _connector='OR'), name='travel_offer_price_positive')],
            },
        ),
        migrations.RunPython(protect_new_tables, migrations.RunPython.noop),
    ]
