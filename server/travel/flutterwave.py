import re
from urllib.parse import urlsplit

import requests
from django.conf import settings


class Unavailable(Exception):
    pass


def rejection_reason(body):
    message = str(body.get("message", "")).lower() if isinstance(body, dict) else ""
    for field in ("authorization", "api key", "credential", "currency", "amount", "email", "redirect", "merchant", "domain", "reference", "configuration"):
        if field in message:
            return field
    return "unclassified provider error"


def call(path, *, payload=None, params=None):
    try:
        response = requests.request(
            "GET" if payload is None else "POST",
            f"https://api.flutterwave.com/v3/{path}",
            headers={"Authorization": f"Bearer {settings.FLUTTERWAVE_SECRET_KEY}",
                     "Accept": "application/json"},
            json=payload,
            params=params,
            timeout=(3, 6),
            allow_redirects=False,
        )
    except requests.RequestException as error:
        raise Unavailable(type(error).__name__) from error
    try:
        body = response.json()
    except ValueError as error:
        raise Unavailable(f"HTTP {response.status_code}, unexpected provider response") from error
    if isinstance(body, dict):
        if 200 <= response.status_code < 300 and body.get("status") == "success" and isinstance(body.get("data"), dict):
            return body["data"]
        if response.status_code in (400, 404) and str(body.get("message", "")).lower().rstrip(".") in {
            "transaction not found", "no transaction found", "no transaction was found for this id",
            "no transaction was found for this reference",
        }:
            return None
    raise Unavailable(f"HTTP {response.status_code}, {rejection_reason(body)}")


def checkout(payment, email, return_url, *, description="Travel desk quote"):
    result = call("payments", payload={
        "tx_ref": payment.reference,
        "amount": str(payment.amount),
        "currency": payment.currency,
        "redirect_url": return_url,
        "customer": {"email": email},
        "customizations": {
            "title": "Cross World Travel",
            "description": description[:160],
            "logo": settings.PUBLIC_ORIGIN + "/favicon.png",
        },
        "configurations": {"session_duration": 20, "max_retry_attempt": 3},
    })
    link = result.get("link") if result else None
    if not isinstance(link, str) or len(link) > 500:
        raise Unavailable("missing hosted checkout link")
    try:
        target = urlsplit(link)
    except ValueError as error:
        raise Unavailable("invalid hosted checkout URL") from error
    hosts = {"checkout.flutterwave.com"}
    if payment.test:
        hosts.add("checkout-v2.dev-flutterwave.com")
    if target.scheme != "https" or target.netloc not in hosts or not (
        target.path == "/v3/hosted/pay" or target.path.startswith("/v3/hosted/pay/")
    ):
        host = target.hostname or ""
        host = host if re.fullmatch(r"[a-z0-9.-]{1,100}", host) else "invalid host"
        raise Unavailable(f"unexpected checkout URL host={host}, https={target.scheme == 'https'}")
    return link


def verify(reference, provider_id=None):
    if provider_id is not None:
        return call(f"transactions/{provider_id}/verify")
    return call("transactions/verify_by_reference", params={"tx_ref": reference})
