import uuid
from decimal import Decimal

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator, RegexValidator
from django.db import models
from django.db.models import Q


class Window(models.Model):
    key = models.CharField(primary_key=True, max_length=64)
    expires = models.DateTimeField(db_index=True)
    count = models.PositiveIntegerField(default=0)


class EmailLink(models.Model):
    digest = models.CharField(unique=True, max_length=64)
    email = models.EmailField(primary_key=True)
    purpose = models.CharField(max_length=12)
    expires = models.DateTimeField(db_index=True)


class DeviceSession(models.Model):
    digest = models.CharField(primary_key=True, max_length=64)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    auth_hash = models.CharField(max_length=128)
    expires = models.DateTimeField(db_index=True)
    google_authenticated_at = models.DateTimeField(null=True)


class TravellerProfile(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, primary_key=True, on_delete=models.CASCADE)
    full_name = models.CharField(max_length=150)
    phone = models.CharField(max_length=16, blank=True)
    # Empty for accounts created through Google, which accept the terms on the sign-in screen
    # rather than through the registration checkbox.
    terms_accepted_at = models.DateTimeField(null=True, blank=True)


class ProfilePhoto(models.Model):
    user = models.OneToOneField(settings.AUTH_USER_MODEL, primary_key=True, on_delete=models.CASCADE)
    content = models.BinaryField()


class GoogleIdentity(models.Model):
    subject = models.CharField(primary_key=True, max_length=255)
    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)


class GoogleDeviceGrant(models.Model):
    digest = models.CharField(primary_key=True, max_length=64)
    challenge = models.CharField(max_length=43)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    expires = models.DateTimeField(db_index=True)


class Trip(models.Model):
    SERVICES = [
        (s, s.title())
        for s in ("flight", "hotel", "holiday", "visa", "umrah", "egypt", "approval")
    ]
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE)
    client_id = models.UUIDField()
    service = models.CharField(max_length=12, choices=SERVICES)
    destination = models.CharField(max_length=120)
    departure = models.DateField()
    travellers = models.PositiveSmallIntegerField()
    created = models.DateTimeField(auto_now_add=True)
    attachment_requested = models.BooleanField(default=False)
    phone = models.CharField(max_length=16, blank=True)
    preferred_currency = models.CharField(max_length=3, blank=True)
    rooms = models.PositiveSmallIntegerField(null=True, blank=True)
    flight_search = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-created", "id"]
        indexes = [models.Index(fields=["owner", "-created", "id"])]
        constraints = [
            models.UniqueConstraint(
                fields=["owner", "client_id"], name="trip_owner_retry"
            ),
            models.CheckConstraint(
                condition=Q(travellers__gte=1, travellers__lte=9),
                name="trip_group_size",
            ),
        ]

    def __str__(self):
        return f"{self.get_service_display()} · {self.destination}"


class Quote(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    trip = models.ForeignKey(Trip, on_delete=models.CASCADE, related_name="quotes")
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(
        max_length=3,
        choices=[
            (c, c) for c in ("USD", "GBP", "EUR", "UGX", "KES", "SAR", "EGP", "AED")
        ],
    )
    details = models.CharField(max_length=1000)
    valid_until = models.DateField()
    created = models.DateTimeField(auto_now_add=True)
    accepted = models.DateTimeField(null=True, blank=True, editable=False)

    class Meta:
        ordering = ["-created"]
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=0), name="quote_positive"),
            models.UniqueConstraint(
                fields=["trip"],
                condition=Q(accepted__isnull=False),
                name="one_accepted_quote",
            ),
        ]


class PaymentRecord(models.Model):
    # Old deployments can continue inserting Flutterwave records during migration.
    processor = models.CharField(max_length=16, default="flutterwave", db_default="flutterwave", editable=False)
    stripe_session_id = models.CharField(max_length=255, unique=True, null=True, editable=False)
    stripe_payment_intent = models.CharField(max_length=255, unique=True, null=True, editable=False)
    payment_alert = models.CharField(max_length=32, blank=True, db_default="", editable=False)

    class Meta:
        abstract = True


class QuotePayment(PaymentRecord):
    class Status(models.TextChoices):
        READY = "ready", "Ready for payment"
        PREPARING = "preparing", "Preparing checkout"
        OPEN = "open", "Checkout open"
        PENDING = "pending", "Provider verification pending"
        PAID = "paid", "Payment received"
        REVIEW = "review", "Needs review"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    quote = models.OneToOneField(Quote, null=True, on_delete=models.SET_NULL, related_name="payment")
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    currency = models.CharField(max_length=3)
    test = models.BooleanField(default=False, editable=False)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.READY)
    checkout_url = models.URLField(max_length=4096, blank=True)
    provider_id = models.PositiveBigIntegerField(null=True, blank=True)
    created = models.DateTimeField(auto_now_add=True)
    started = models.DateTimeField(null=True, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created"]
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=0), name="payment_positive"),
            models.UniqueConstraint(fields=["test", "provider_id"], name="payment_provider_transaction"),
            models.CheckConstraint(
                condition=(
                    Q(status="paid", paid_at__isnull=False) & (
                        Q(processor="flutterwave", provider_id__isnull=False, stripe_payment_intent__isnull=True)
                        | Q(processor="stripe", stripe_session_id__isnull=False,
                            stripe_payment_intent__isnull=False, provider_id__isnull=True)
                    )
                    | (~Q(status="paid") & Q(paid_at__isnull=True, provider_id__isnull=True,
                                              stripe_payment_intent__isnull=True))
                ),
                name="payment_verified_fields",
            ),
        ]

    @property
    def reference(self):
        return f"cwt-{self.pk.hex}"


class DuffelFlightBooking(PaymentRecord):
    class Status(models.TextChoices):
        READY = "ready", "Ready for payment"
        PREPARING = "preparing", "Preparing checkout"
        OPEN = "open", "Checkout open"
        PENDING = "pending", "Payment pending"
        PAID = "paid", "Payment received"
        BOOKING = "booking", "Placing airline order"
        BOOKED = "booked", "Order confirmed"
        REVIEW = "review", "Needs staff review"
        EXPIRED = "expired", "Checkout expired"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    client_id = models.UUIDField()
    trip = models.OneToOneField(
        Trip, null=True, on_delete=models.SET_NULL, related_name="flight_booking"
    )
    offer_id = models.CharField(max_length=64)
    amount = models.DecimalField(max_digits=14, decimal_places=4)
    supplier_amount = models.DecimalField(max_digits=14, decimal_places=4)
    service_fee = models.DecimalField(max_digits=14, decimal_places=4)
    currency = models.CharField(max_length=3)
    phone = models.CharField(max_length=16, blank=True)
    passenger_data = models.TextField()
    journey = models.JSONField()
    test = models.BooleanField(default=False, editable=False)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.READY)
    checkout_url = models.URLField(max_length=4096, blank=True)
    provider_id = models.PositiveBigIntegerField(null=True, blank=True)
    duffel_order_id = models.CharField(max_length=64, blank=True)
    booking_reference = models.CharField(max_length=32, blank=True)
    supplier = models.CharField(max_length=120, blank=True)
    itinerary = models.TextField(max_length=4000, blank=True)
    failure_reason = models.CharField(max_length=100, blank=True)
    created = models.DateTimeField(auto_now_add=True)
    started = models.DateTimeField(null=True, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    booking_started = models.DateTimeField(null=True, blank=True)
    booked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created"]
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=0), name="duffel_flight_payment_positive"),
            models.UniqueConstraint(
                fields=["owner", "client_id"], name="duffel_flight_owner_retry"
            ),
            models.UniqueConstraint(
                fields=["test", "provider_id"], name="duffel_flight_provider_transaction"
            ),
        ]

    @property
    def reference(self):
        return f"cwtf-{self.pk.hex}"


class DuffelStayBooking(PaymentRecord):
    class Status(models.TextChoices):
        PREPARING = "preparing", "Preparing checkout"
        OPEN = "open", "Checkout open"
        PENDING = "pending", "Payment pending"
        PAID = "paid", "Payment received"
        BOOKING = "booking", "Placing stay booking"
        BOOKED = "booked", "Booking confirmed"
        REVIEW = "review", "Needs staff review"
        EXPIRED = "expired", "Checkout expired"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)
    client_id = models.UUIDField()
    trip = models.OneToOneField(
        Trip, null=True, on_delete=models.SET_NULL, related_name="stay_booking"
    )
    search_result_id = models.CharField(max_length=64)
    rate_id = models.CharField(max_length=64)
    quote_id = models.CharField(max_length=64)
    accommodation = models.CharField(max_length=180)
    destination = models.CharField(max_length=120)
    check_in = models.DateField()
    check_out = models.DateField()
    adults = models.PositiveSmallIntegerField()
    rooms = models.PositiveSmallIntegerField()
    amount = models.DecimalField(max_digits=14, decimal_places=4)
    due_at_accommodation_amount = models.DecimalField(
        max_digits=14, decimal_places=4, null=True, blank=True
    )
    due_at_accommodation_currency = models.CharField(max_length=3, blank=True)
    check_in_information = models.JSONField(default=dict, blank=True)
    key_collection_instructions = models.TextField(blank=True, max_length=2000)
    currency = models.CharField(max_length=3)
    phone = models.CharField(max_length=16)
    guest_data = models.TextField()
    test = models.BooleanField(default=False, editable=False)
    status = models.CharField(max_length=10, choices=Status.choices)
    checkout_url = models.URLField(max_length=4096, blank=True)
    provider_id = models.PositiveBigIntegerField(null=True, blank=True)
    duffel_booking_id = models.CharField(max_length=64, blank=True)
    booking_reference = models.CharField(max_length=64, blank=True)
    failure_reason = models.CharField(max_length=100, blank=True)
    created = models.DateTimeField(auto_now_add=True)
    started = models.DateTimeField(null=True, blank=True)
    paid_at = models.DateTimeField(null=True, blank=True)
    booking_started = models.DateTimeField(null=True, blank=True)
    booked_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created"]
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=0), name="duffel_stay_payment_positive"),
            models.UniqueConstraint(
                fields=["owner", "client_id"], name="duffel_stay_owner_retry"
            ),
            models.UniqueConstraint(
                fields=["test", "provider_id"], name="duffel_stay_provider_transaction"
            ),
        ]

    @property
    def reference(self):
        return f"cwts-{self.pk.hex}"


class Message(models.Model):
    trip = models.ForeignKey(Trip, on_delete=models.CASCADE, related_name="messages")
    body = models.CharField(max_length=1000)
    staff = models.BooleanField(default=False, editable=False)
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created", "id"]


class TripStatusUpdate(models.Model):
    class Stage(models.TextChoices):
        REVIEWING = "reviewing", "Travel desk reviewing"
        WAITING = "waiting", "Waiting for traveller"
        DOCUMENTS = "documents", "Documents verified"
        REVIEW = "review", "Under review with the authority"
        APPROVED = "approved", "Approved"
        DECLINED = "declined", "Not approved"

    message = models.OneToOneField(
        Message, on_delete=models.CASCADE, primary_key=True, related_name="status_update"
    )
    stage = models.CharField(max_length=12, choices=Stage.choices)
    updated_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL)


class MessageMedia(models.Model):
    message = models.OneToOneField(
        Message, on_delete=models.CASCADE, primary_key=True, related_name="media"
    )
    kind = models.CharField(max_length=5, choices=[("photo", "Photo"), ("voice", "Voice note"), ("pdf", "PDF")])
    client_id = models.UUIDField(db_index=True)
    digest = models.CharField(max_length=64)
    content = models.BinaryField()


class Attachment(models.Model):
    trip = models.OneToOneField(
        Trip, on_delete=models.CASCADE, related_name="attachment"
    )
    image = models.BinaryField()
    created = models.DateTimeField(auto_now=True)


class TripPassportPhoto(models.Model):
    trip = models.OneToOneField(Trip, on_delete=models.CASCADE, primary_key=True)
    image = models.BinaryField()
    digest = models.CharField(max_length=64)


class EmailDelivery(models.Model):
    email = models.EmailField(db_index=True)
    purpose = models.CharField(max_length=12)
    message = models.OneToOneField(
        Message,
        on_delete=models.CASCADE,
        related_name="email_delivery",
        null=True,
        blank=True,
    )
    due = models.DateTimeField(db_index=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    lease = models.UUIDField(null=True)
    created = models.DateTimeField(auto_now_add=True)


class Confirmation(models.Model):
    trip = models.OneToOneField(Trip, on_delete=models.CASCADE)
    supplier = models.CharField(max_length=120)
    reference = models.CharField(max_length=100)
    itinerary = models.TextField(max_length=4000)
    created = models.DateTimeField(auto_now_add=True)


class ApprovalCountry(models.Model):
    code = models.CharField(
        primary_key=True,
        max_length=2,
        validators=[
            RegexValidator(r"^[A-Z]{2}$", "Enter an uppercase ISO country code.")
        ],
        verbose_name="Passport country code",
    )

    def __str__(self):
        return self.code


class FlightTicket(models.Model):
    trip = models.OneToOneField(Trip, on_delete=models.CASCADE)
    nationality = models.CharField(max_length=2)
    image = models.BinaryField()
    digest = models.CharField(max_length=64)


class EgyptApprovalApplication(models.Model):
    trip = models.OneToOneField(Trip, on_delete=models.CASCADE, primary_key=True)
    applicant = models.CharField(max_length=120)
    passport_number = models.CharField(max_length=20)
    birth_date = models.DateField()
    purpose = models.CharField(max_length=12, choices=[
        ("tourism", "Tourism"), ("family", "Family visit"), ("business", "Business"),
    ])
    passport_scan = models.BinaryField()
    personal_photo = models.BinaryField()
    digest = models.CharField(max_length=64)


class EgyptApprovalGuardian(models.Model):
    class Relationship(models.TextChoices):
        PARENT = "parent", "Parent"
        GUARDIAN = "guardian", "Legal guardian"

    application = models.OneToOneField(
        EgyptApprovalApplication, on_delete=models.CASCADE, primary_key=True, related_name="guardian",
    )
    full_name = models.CharField(max_length=120)
    birth_date = models.DateField()
    relationship = models.CharField(max_length=8, choices=Relationship.choices)
    accompanying_adult = models.CharField(
        max_length=120, blank=True,
        help_text="Empty when the parent or legal guardian is travelling with the child.",
    )
    confirmed_at = models.DateTimeField(auto_now_add=True)


class EgyptApprovalPrice(models.Model):
    class Currency(models.TextChoices):
        USD = "USD", "USD ($)"
        GBP = "GBP", "GBP (£)"

    amount = models.DecimalField(max_digits=10, decimal_places=2, validators=[MinValueValidator(Decimal("0.01"))])
    currency = models.CharField(max_length=3, choices=Currency.choices, default=Currency.USD)
    published = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["currency", "-id"]
        verbose_name = "Egypt approval price"
        verbose_name_plural = "Egypt approval prices"
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="egypt_price_positive")]


class PublishedFlight(models.Model):
    origin = models.CharField(max_length=3, validators=[RegexValidator(r"^[A-Z]{3}$")])
    destination = models.CharField(
        max_length=3, validators=[RegexValidator(r"^[A-Z]{3}$")]
    )
    date = models.DateField()
    departure = models.TimeField(help_text="Local time at the origin airport")
    airline = models.CharField(max_length=80)
    number = models.CharField(max_length=12)
    cabin = models.CharField(
        max_length=10,
        choices=[(c, c) for c in ("economy", "premium", "business", "first")],
    )
    stops = models.PositiveSmallIntegerField(validators=[MaxValueValidator(10)])
    duration = models.PositiveSmallIntegerField(help_text="Duration in minutes")
    published = models.BooleanField(default=False)

    class Meta:
        indexes = [models.Index(fields=["origin", "destination", "date", "published"])]
        ordering = ["departure", "pk"]


class TravelOffer(models.Model):
    SERVICES = [choice for choice in Trip.SERVICES if choice[0] != "approval"]
    # Destination artwork bundled with the app (src/data/destinations.ts).
    IMAGES = [
        ("", "Cross World pattern"),
        ("cairo", "Cairo & Giza"),
        ("makkah", "Makkah"),
        ("madinah", "Madinah"),
        ("zanzibar", "Zanzibar"),
        ("istanbul", "Istanbul"),
        ("dubai", "Dubai"),
        ("marrakech", "Marrakech"),
        ("capetown", "Cape Town"),
        ("sharm", "Sharm El Sheikh"),
        ("nile", "Luxor & Aswan"),
        ("maldives", "Maldives"),
    ]
    CURRENCIES = [("GBP", "GBP (£)"), ("USD", "USD ($)")]

    title = models.CharField(max_length=80)
    title_ar = models.CharField("Arabic title", max_length=80, blank=True)
    summary = models.CharField(max_length=240)
    summary_ar = models.CharField("Arabic summary", max_length=240, blank=True)
    label = models.CharField(
        max_length=24, blank=True, help_text="Optional short tag, for example “Early booking”."
    )
    label_ar = models.CharField("Arabic label", max_length=24, blank=True)
    destination = models.CharField(
        max_length=80, help_text="Shown on the offer and copied into the traveller’s request."
    )
    service = models.CharField(max_length=12, choices=SERVICES, default="holiday")
    image = models.CharField(max_length=16, choices=IMAGES, blank=True)
    price_from = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.01"))],
        help_text="Guide price per person. Leave empty to show “Price on request”.",
    )
    currency = models.CharField(max_length=3, choices=CURRENCIES, default="GBP")
    valid_until = models.DateField(
        null=True, blank=True, help_text="The offer is hidden from travellers after this date."
    )
    position = models.PositiveSmallIntegerField(default=0, help_text="Lower numbers appear first.")
    published = models.BooleanField(default=False)
    created = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["position", "-created", "id"]
        indexes = [models.Index(fields=["published", "position"])]
        constraints = [
            models.CheckConstraint(
                condition=Q(price_from__isnull=True) | Q(price_from__gt=0),
                name="travel_offer_price_positive",
            )
        ]

    def __str__(self):
        return self.title


class AppRating(models.Model):
    class Platform(models.TextChoices):
        WEB = "web", "Web"
        ANDROID = "android", "Android"
        IOS = "ios", "iOS"

    user = models.OneToOneField(settings.AUTH_USER_MODEL, primary_key=True, on_delete=models.CASCADE)
    rating = models.PositiveSmallIntegerField(validators=[MinValueValidator(1), MaxValueValidator(5)])
    comment = models.TextField(max_length=1000, blank=True)
    platform = models.CharField(max_length=7, choices=Platform.choices)
    updated = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated"]
        verbose_name = "app rating"
        constraints = [
            models.CheckConstraint(
                condition=Q(rating__gte=1, rating__lte=5), name="app_rating_range"
            )
        ]

    def __str__(self):
        return f"{self.rating}/5"
