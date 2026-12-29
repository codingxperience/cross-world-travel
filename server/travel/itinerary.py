"""Read the local airport times retained with a confirmed flight order."""
from datetime import datetime
import re


def flight_segments(itinerary):
    """Fall back to the complete text if any line is free-form or incomplete."""
    segments = []
    for line in (itinerary or "").strip().splitlines():
        parts = line.split(" · ")
        if len(parts) < 2 or not re.fullmatch(r"[A-Z]{3} → [A-Z]{3}", parts[0]):
            return []
        times = parts[-1].split(" / ")
        if len(times) != 2 or any(not re.match(r"^\d{4}-\d\d-\d\d[ T]\d\d:\d\d", t) for t in times):
            return []
        try:
            departure, arrival = [datetime.fromisoformat(t) for t in times]
        except ValueError:
            return []
        origin, destination = parts[0].split(" → ")
        segments.append({
            "from": origin, "to": destination,
            "departure": departure.isoformat(timespec="minutes"),
            "arrival": arrival.isoformat(timespec="minutes"),
            "carrier": " · ".join(parts[1:-1]),
        })
    return segments
