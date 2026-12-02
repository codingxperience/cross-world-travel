# Generated to align the existing model state with its migration history.

from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("travel", "0015_duffel_flight_booking"),
    ]

    operations = [
        migrations.AlterField(
            model_name="travellerprofile",
            name="phone",
            field=models.CharField(blank=True, max_length=16),
        ),
    ]
