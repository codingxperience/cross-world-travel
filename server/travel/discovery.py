"""Public place search and display-only foreign exchange data for travellers."""
import math
import re
import unicodedata
from datetime import date
from functools import lru_cache
from pathlib import Path
from zipfile import ZipFile

import requests
from django.core.cache import cache
from django.utils import timezone

from .api import Invalid, endpoint, fields, text
from .security import allowance, remote


@lru_cache(maxsize=1)
def _index():
    return ZipFile(Path(__file__).with_name("cities.dat"))


@lru_cache(maxsize=32)
def _bucket(key):
    try:
        return _index().read(key).decode("utf-8").splitlines()
    except KeyError:
        return []


def lookup(query, country=""):
    term = "".join(c for c in unicodedata.normalize("NFKD", query.casefold()) if c.isalnum())
    matches = {}
    if len(term) >= 2:
        for entry in _bucket(term[:2]):
            alias, _, row = entry.partition("\t")
            if alias.startswith(term):
                matches[row] = min(matches.get(row, 1), int(alias != term))
    if country:
        for row in _bucket("@" + country):
            matches.setdefault(row, 2)
    results = []
    for row in sorted(matches, key=matches.get)[:10]:  # Exact matches first, then population.
        key, name, arabic, code, lat, lon = row.split("\t")
        results.append({
            "id": key, "name": name, "arabic": arabic, "code": code,
            "latitude": float(lat), "longitude": float(lon),
        })
    return results


@endpoint("POST")
def destinations(request, data):
    fields(data, ["query", "country"])
    query = text(data["query"], 2, 100)
    country = data["country"]
    if not isinstance(country, str) or not re.fullmatch(r"(?:[A-Z]{2})?", country):
        raise Invalid("Choose a country.")
    if not allowance("destinations", remote(request), 150, 60):
        raise Invalid("Too many searches. Try again shortly.", 429)
    return {"places": lookup(query, country)}


def _current(value):
    try:
        return (0 <= (timezone.localdate() - date.fromisoformat(value["date"])).days <= 7
                and math.isfinite(value["gbpPerUsd"]) and value["gbpPerUsd"] > 0)
    except (KeyError, ValueError, TypeError, OverflowError):
        return False


@endpoint("GET")
def display_rate(request, data):
    # No itinerary or account information leaves the server. Never use this for charging.
    key = "flight-display-rate-v1"
    value = cache.get(key)
    if _current(value):
        return value
    if cache.add(key + "-fetch", True, 15):
        try:
            response = requests.get(
                "https://api.frankfurter.dev/v1/latest?base=USD&symbols=GBP", timeout=2,
            )
            response.raise_for_status()
            source = response.json()
            result = {"date": source["date"], "gbpPerUsd": float(source["rates"]["GBP"])}
            if source["base"] == "USD" and source["amount"] == 1 and _current(result):
                cache.set(key, result, 3600)
                cache.set(key + "-last", result, 7 * 86400)
                return result
        except (requests.RequestException, KeyError, TypeError, ValueError, OverflowError):
            pass
    previous = cache.get(key + "-last")
    return previous if _current(previous) else {"gbpPerUsd": None}
