# Add per-currency pricing for Egypt security approval.

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("travel", "0017_duffelstaybooking"),
    ]

    operations = [
        migrations.AddField(
            model_name="egyptapprovalprice",
            name="currency",
            field=models.CharField(
                choices=[("USD", "USD ($)"), ("GBP", "GBP (£)")],
                default="USD",
                max_length=3,
            ),
        ),
        migrations.AlterModelOptions(
            name="egyptapprovalprice",
            options={
                "ordering": ["currency", "-id"],
                "verbose_name": "Egypt approval price",
                "verbose_name_plural": "Egypt approval prices",
            },
        ),
    ]
