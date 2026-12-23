from urllib.parse import urlsplit

from django.conf import settings
from django.http import HttpResponseRedirect


def resolve_public_origins(public_origin, legacy_origin, *, vercel, environment):
    """Migrate only the agency's existing production addresses, never a preview."""
    website = "https://www.crossworldtravel.com"
    previous = "https://crossworldtravel.vercel.app"
    # The Vercel container may run without VERCEL_ENV. Match known origins
    # explicitly instead of inferring a trusted address from the request.
    if (
        vercel
        and environment in ("", "production")
        and public_origin in (previous, "https://crossworldtravel.com", website)
    ):
        return website, legacy_origin or previous
    return public_origin, legacy_origin


def deployment_security_settings(public_origin, deployment_url, *, vercel, legacy_origin=""):
    canonical = urlsplit(public_origin)
    if (
        not canonical.hostname
        or canonical.username
        or canonical.password
        or canonical.query
        or canonical.fragment
        or canonical.path
    ):
        raise ValueError("The public origin must contain only an origin.")

    allowed_hosts = [canonical.hostname]
    if legacy_origin:
        legacy = urlsplit(legacy_origin)
        if (
            legacy.scheme != "https"
            or not legacy.hostname
            or legacy.netloc != legacy.hostname
            or legacy.path
            or legacy.query
            or legacy.fragment
        ):
            raise ValueError("Set LEGACY_PUBLIC_ORIGIN to a single HTTPS origin.")
        if legacy.hostname not in allowed_hosts:
            allowed_hosts.append(legacy.hostname)
    trusted_origins = [public_origin]
    proxy_ssl_header = None

    if vercel:
        proxy_ssl_header = ("HTTP_X_FORWARDED_PROTO", "https")
        if deployment_url:
            try:
                deployment = urlsplit(f"https://{deployment_url}")
                port = deployment.port
            except ValueError as error:
                raise ValueError("Invalid Vercel deployment URL.") from error

            if (
                not deployment.hostname
                or deployment.username
                or deployment.password
                or deployment.path
                or deployment.query
                or deployment.fragment
                or port is not None
            ):
                raise ValueError("Invalid Vercel deployment URL.")

            deployment_origin = f"https://{deployment.hostname}"
            if deployment.hostname not in allowed_hosts:
                allowed_hosts.append(deployment.hostname)
            if deployment_origin not in trusted_origins:
                trusted_origins.append(deployment_origin)

    return {
        "ALLOWED_HOSTS": allowed_hosts,
        "CSRF_TRUSTED_ORIGINS": trusted_origins,
        "SECURE_PROXY_SSL_HEADER": proxy_ssl_header,
    }


def redirect_legacy_page(request):
    old = settings.LEGACY_PUBLIC_ORIGIN
    if old and old != settings.PUBLIC_ORIGIN and request.get_host() == urlsplit(old).netloc:
        response = HttpResponseRedirect(settings.PUBLIC_ORIGIN + request.get_full_path())
        response["Cache-Control"] = "no-store"
        return response
    return None


def validate_smtp_settings(host, username, password, from_address):
    if not all((host.strip(), username.strip(), password, from_address.strip())):
        raise ValueError(
            "Configure SMTP_HOST, SMTP_USER, SMTP_PASSWORD, and MAIL_FROM "
            "for authenticated account email."
        )
