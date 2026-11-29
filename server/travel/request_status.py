import re

from .models import TripStatusUpdate


APPLICATION_SERVICES = {"approval", "visa"}
Stage = TripStatusUpdate.Stage


def stage_choices(service):
    common = [Stage.REVIEWING, Stage.WAITING]
    if service in APPLICATION_SERVICES:
        common += [Stage.DOCUMENTS, Stage.REVIEW, Stage.APPROVED, Stage.DECLINED]
    return [(item.value, item.label) for item in common]


def reference(trip):
    prefix = "EA" if trip.service == "approval" else "CWT"
    return f"{prefix}-{str(trip.pk)[:13].upper()}"


def reference_prefix(value):
    match = re.fullmatch(r"(?:EA|CWT)-([a-f0-9]{8}-[a-f0-9]{4})", value, re.IGNORECASE)
    return match.group(1) if match else None


def history(trip):
    updates = TripStatusUpdate.objects.filter(message__trip=trip).order_by("-message_id")
    return [
        {"id": item.message_id, "stage": item.stage, "at": item.message.created, "note": item.message.body}
        for item in reversed(list(updates.select_related("message")[:60]))
    ]
