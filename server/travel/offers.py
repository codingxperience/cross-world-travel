from django.db.models import Q
from django.utils import timezone

from .api import endpoint
from .models import TravelOffer


def public(offer):
    return {
        "id": offer.pk,
        "title": offer.title,
        "titleAr": offer.title_ar or None,
        "summary": offer.summary,
        "summaryAr": offer.summary_ar or None,
        "label": offer.label or None,
        "labelAr": offer.label_ar or None,
        "destination": offer.destination,
        "service": offer.service,
        "image": offer.image or None,
        "priceFrom": str(offer.price_from) if offer.price_from is not None else None,
        "currency": offer.currency,
        "validUntil": offer.valid_until.isoformat() if offer.valid_until else None,
    }


@endpoint("GET")
def published(request, data):
    offers = TravelOffer.objects.filter(published=True).filter(
        Q(valid_until__isnull=True) | Q(valid_until__gte=timezone.localdate())
    )[:24]
    return {"offers": [public(offer) for offer in offers]}
