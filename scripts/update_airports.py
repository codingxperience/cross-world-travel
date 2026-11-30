"""Build the flight picker directory from the public-domain OurAirports export."""

import csv
import io
import json
import re
from pathlib import Path
from urllib.request import urlopen

SOURCE = "https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv"
AIRPORT_TYPES = {"seaplane_base": 0, "small_airport": 1, "medium_airport": 2, "large_airport": 3}
OUTPUT = Path(__file__).resolve().parents[1] / "src" / "data" / "world-airports.json"


def main():
    airports = {}
    with urlopen(SOURCE, timeout=60) as response:
        for row in csv.DictReader(io.TextIOWrapper(response, encoding="utf-8-sig")):
            code = row["iata_code"]
            kind = row["type"]
            if kind not in AIRPORT_TYPES or not re.fullmatch(r"[A-Z]{3}", code):
                continue
            scheduled = row["scheduled_service"] == "yes"
            rank = (scheduled, AIRPORT_TYPES[kind])
            if code not in airports or rank > airports[code][0]:
                record = [
                    code,
                    row["municipality"] or row["name"],
                    row["name"],
                    row["iso_country"],
                    round(float(row["latitude_deg"]), 4),
                    round(float(row["longitude_deg"]), 4),
                    int(scheduled),
                    row["keywords"],
                ]
                airports[code] = (rank, record)

    if len(airports) < 7000 or "KHX" not in airports:
        raise RuntimeError("The airport export is incomplete.")
    rows = [record for _, record in sorted(airports.values(), key=lambda item: item[1][0])]
    with OUTPUT.open("w", encoding="utf-8", newline="\n") as output:
        output.write("[\n")
        output.write(",\n".join(json.dumps(row, ensure_ascii=False, separators=(",", ":")) for row in rows))
        output.write("\n]\n")
    print(f"Wrote {len(rows):,} airport records.")


if __name__ == "__main__":
    main()
