"""Build the offline city index from a GeoNames cities500.zip download.

Usage: python scripts/update_places.py path/to/cities500.zip
Data: https://download.geonames.org/export/dump/cities500.zip (CC BY 4.0)
"""
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

output = Path(__file__).resolve().parents[1] / "server/travel/cities.dat"


def normalise(name):
    return "".join(c for c in unicodedata.normalize("NFKD", name.casefold()) if c.isalnum())


def build(source):
    buckets = defaultdict(list)
    countries = defaultdict(list)
    total = 0
    with ZipFile(source) as archive, archive.open("cities500.txt") as stream:
        for line in stream:
            fields = line.decode("utf-8").rstrip("\n").split("\t")
            identifier, name, ascii_name, alternatives, lat, lon = fields[:6]
            country, population = fields[8], int(fields[14])
            if not country or not name:
                continue
            forms = [a for a in alternatives.split(",") if a and "\u0621" <= a[0] <= "\u064a"]
            arabic = next((a for a in forms if all(c <= "\u0652" for c in a)), "")
            row = "\t".join([identifier, name, arabic, country, lat, lon])
            countries[country].append((population, row))
            total += 1
            for alias in sorted({normalise(n) for n in (name, ascii_name, *forms) if n}):
                if len(alias) >= 2:
                    buckets[alias[:2]].append((population, alias + "\t" + row))
    with ZipFile(output, "w") as archive:
        for key, rows in sorted(buckets.items()):
            rows.sort(reverse=True)
            archive.writestr(ZipInfo(key), "\n".join(r for _, r in rows), ZIP_DEFLATED)
        for code, rows in sorted(countries.items()):
            rows.sort(reverse=True)
            archive.writestr(ZipInfo("@" + code), "\n".join(r for _, r in rows[:8]), ZIP_DEFLATED)
    print(total, "places in", len(countries), "countries and territories,", output.stat().st_size, "bytes")


if __name__ == "__main__":
    build(sys.argv[1])
