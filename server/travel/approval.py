import hashlib
import json
import re
import unicodedata
from datetime import date, timedelta
from uuid import UUID

from django.core.exceptions import RequestDataTooBig, TooManyFieldsSent, TooManyFilesSent
from django.utils import timezone

from .api import Invalid
from .media import clean_image
from .models import ApprovalCountry, EgyptApprovalApplication, EgyptApprovalGuardian

ADULT_AGE = 18
EARLIEST_BIRTH = date(1900, 1, 1)
MAX_DOCUMENT_BYTES = 2 * 1024 * 1024
MAX_DOCUMENT_TOTAL = 3 * 1024 * 1024
MIN_DOCUMENT_EDGE = 160
DOCUMENTS = ("passport", "photo", "ticket")
DATE_FORMAT = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")
PASSPORT_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
# The Sudanese guide requires the leading letter. The published specimen uses eight digits.
SUDAN_PASSPORT = r"[A-Z][0-9]{8}"
GENERAL_PASSPORT = r"(?=[A-Z0-9]*[0-9])[A-Z0-9]{6,12}"
PASSPORT_RULES = {"SD": SUDAN_PASSPORT}


def adult_birth_cutoff(today):
    year = today.year - ADULT_AGE
    if today.month == 2 and today.day == 29:
        return date(year, 2, 28)
    return today.replace(year=year)


def client_rules():
    today = timezone.localdate()
    return {
        "minAge": ADULT_AGE,
        "earliestBirth": EARLIEST_BIRTH.isoformat(),
        "latestAdultBirth": adult_birth_cutoff(today).isoformat(),
        "earliestChildBirth": (adult_birth_cutoff(today) + timedelta(days=1)).isoformat(),
        "earliestTravel": today.isoformat(),
        "latestTravel": (today + timedelta(days=730)).isoformat(),
        "minDocumentEdge": MIN_DOCUMENT_EDGE,
        "passportPatterns": PASSPORT_RULES,
        "defaultPassportPattern": GENERAL_PASSPORT,
    }


def read_date(value, error_message):
    if isinstance(value, str) and DATE_FORMAT.fullmatch(value):
        try:
            return date.fromisoformat(value)
        except ValueError:
            pass
    raise Invalid(error_message)


def applicant_name(value, error="Enter your full name as shown on the passport, using letters."):
    if isinstance(value, str) and len(value) <= 120:
        normalized = unicodedata.normalize("NFC", value)
        if all(unicodedata.category(c)[0] in {"L", "M"} or c in " '-’.·‐‑" or unicodedata.category(c) == "Zs" for c in normalized):
            words = " ".join(normalized.split())
            if 2 <= len(words) <= 120 and words[0].isalpha() and sum(c.isalpha() for c in words) >= 2:
                return words
    raise Invalid(error)


def passport_number(value, country):
    value = value.strip().translate(PASSPORT_DIGITS) if isinstance(value, str) else ""
    if re.fullmatch(r"[A-Za-z0-9]{1,12}", value):
        number = value.upper()
        if re.fullmatch(PASSPORT_RULES.get(country, GENERAL_PASSPORT), number) and re.search(r"[1-9]", number):
            return number
    if country == "SD":
        raise Invalid("Enter the Sudanese passport number, including its leading letter and eight digits.")
    raise Invalid("Enter the passport number as printed, using 6 to 12 letters or digits and at least one digit.")


def parse_object(raw, keys, message):
    if len(raw) <= 2048:
        try:
            record = json.loads(raw)
            if isinstance(record, dict) and set(record) == keys:
                return record
        except (TypeError, ValueError, RecursionError):
            pass
    raise Invalid(message)


def guardian_details(raw, cutoff):
    record = parse_object(
        raw, {"fullName", "birthDate", "relationship", "accompanies", "accompanyingAdult", "confirmed"},
        "Enter the parent or legal guardian’s details.",
    )
    name = applicant_name(record["fullName"], "Enter the parent or legal guardian’s full name.")
    dob = read_date(record["birthDate"], "Enter the parent or legal guardian’s date of birth.")
    if not EARLIEST_BIRTH <= dob <= cutoff:
        raise Invalid("The parent or legal guardian must be aged 18 or over.")
    relationship = record["relationship"]
    if not isinstance(relationship, str) or relationship not in EgyptApprovalGuardian.Relationship.values:
        raise Invalid("Choose parent or legal guardian.")
    accompanies = record["accompanies"]
    if type(accompanies) is not bool:
        raise Invalid("Choose who will accompany the child.")
    companion = record["accompanyingAdult"]
    if accompanies:
        if companion != "":
            raise Invalid("Choose one accompanying adult.")
    else:
        companion = applicant_name(companion, "Enter the accompanying adult’s full name.")
    if record["confirmed"] is not True:
        raise Invalid("Confirm that you are authorised to apply and that the child has permission to travel.")
    return {"full_name": name, "birth_date": dob, "relationship": relationship, "accompanying_adult": companion}


def validate_approval(request):
    if request.content_type != "multipart/form-data":
        raise Invalid("Submit the application with your three documents.", 415)
    try:
        length = int(request.META.get("CONTENT_LENGTH") or 0)
        if length < 0:
            raise ValueError
    except (TypeError, ValueError):
        raise Invalid("Invalid upload. Choose the files again.") from None
    size_error = "Send only the requested documents, up to 3 MB in total."
    if length > MAX_DOCUMENT_TOTAL + 16_384:
        raise Invalid(size_error, 413)

    try:
        values = request.POST
        files = request.FILES
    except (RequestDataTooBig, TooManyFieldsSent, TooManyFilesSent):
        raise Invalid(size_error, 413) from None
    if "applicant" not in values:
        raise Invalid("Open Cross World Travel in your browser to complete the applicant details and documents.", 400)
    required = {"details", "nationality", "applicant"}
    if "guardian" in values:
        required.add("guardian")
    if set(values) != required or any(len(values.getlist(key)) != 1 for key in required):
        raise Invalid("Enter the applicant details and passport country.")
    if set(files) != set(DOCUMENTS) or any(len(files.getlist(key)) != 1 for key in DOCUMENTS):
        raise Invalid("Attach your passport scan, personal photo and flight ticket.")
    if any(item.size > MAX_DOCUMENT_BYTES for item in files.values()):
        raise Invalid("Choose an image under 2 MB.", 413)
    if sum(item.size for item in files.values()) > MAX_DOCUMENT_TOTAL:
        raise Invalid(size_error, 413)

    country = values["nationality"]
    if not re.fullmatch(r"[A-Z]{2}", country) or not ApprovalCountry.objects.filter(pk=country).exists():
        raise Invalid("This passport country is unavailable for Egypt security approval.")

    trip = parse_object(
        values["details"], {"clientId", "service", "destination", "departure", "travellers", "preferredCurrency"},
        "Check the application details and try again.",
    )
    if (
        trip["service"] != "approval" or trip["destination"] not in ("Egypt", "مصر")
        or type(trip["travellers"]) is not int or trip["travellers"] != 1
        or trip["preferredCurrency"] not in ("USD", "GBP")
    ):
        raise Invalid("Submit one applicant per Egypt security approval request.")
    key = trip["clientId"]
    try:
        if not isinstance(key, str) or len(key) != 36 or str(UUID(key)) != key.lower():
            raise ValueError
    except ValueError:
        raise Invalid("Reload the application and try again.") from None
    today = timezone.localdate()
    departure = read_date(trip["departure"], "Choose a valid travel date.")
    if not today <= departure <= today + timedelta(days=730):
        raise Invalid("Choose a date in the next two years.")

    profile = parse_object(
        values["applicant"], {"fullName", "passport", "birthDate", "purpose", "priceId"},
        "Enter valid applicant details.",
    )
    birth = read_date(profile["birthDate"], "Enter a valid date of birth.")
    if not EARLIEST_BIRTH <= birth <= today:
        raise Invalid("Enter a valid date of birth.")
    cutoff = adult_birth_cutoff(today)
    guardian = None
    if birth > cutoff:
        if "guardian" not in values:
            raise Invalid("Applicants under 18 need a parent or legal guardian to submit for them.")
        guardian = guardian_details(values["guardian"], cutoff)
    elif "guardian" in values:
        raise Invalid("The child application is for travellers under 18.")
    name = applicant_name(profile["fullName"])
    number = passport_number(profile["passport"], country)
    purpose = profile["purpose"]
    if not isinstance(purpose, str) or purpose not in dict(EgyptApprovalApplication._meta.get_field("purpose").choices):
        raise Invalid("Choose a purpose of travel.")
    price_id = profile["priceId"]
    if price_id is not None and (type(price_id) is not int or not 0 < price_id <= 2**63 - 1):
        raise Invalid("Review the current service fee and try again.")

    images = {key: clean_image(files[key], min_edge=MIN_DOCUMENT_EDGE, require_detail=True) for key in DOCUMENTS}
    hashes = {key: hashlib.sha256(image).hexdigest() for key, image in images.items()}
    if len(set(hashes.values())) != len(DOCUMENTS):
        raise Invalid("Upload a separate image for each document.")
    fingerprint = [name, number, birth.isoformat(), purpose, hashes["passport"], hashes["photo"]]
    if guardian:
        fingerprint.append({**guardian, "birth_date": guardian["birth_date"].isoformat()})
    profile_digest = hashlib.sha256(json.dumps(fingerprint).encode()).hexdigest()

    return trip, {"nationality": country, "image": images["ticket"], "digest": hashes["ticket"]}, ({
        "applicant": name, "passport_number": number, "birth_date": birth, "purpose": purpose,
        "passport_scan": images["passport"], "personal_photo": images["photo"], "digest": profile_digest,
    }, price_id, guardian, trip["preferredCurrency"])
