import re
import secrets
from datetime import timedelta
from io import BytesIO, StringIO
from unittest.mock import patch
from uuid import uuid4
import wave

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.auth.models import Permission
from django.core import mail
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import Client, RequestFactory, SimpleTestCase, TestCase, override_settings
from django.utils import timezone
from PIL import Image

from .deployment import deployment_security_settings, resolve_public_origins, validate_smtp_settings
from .models import (
    Attachment,
    DeviceSession,
    EmailDelivery,
    EmailLink,
    Message,
    MessageMedia,
    Quote,
    TravelOffer,
    Trip,
    TravellerProfile,
    Window,
)
from .security import digest, remote


class DeploymentBoundaryTests(SimpleTestCase):
    def setUp(self):
        self.factory = RequestFactory()

    @override_settings(VERCEL=True)
    def test_vercel_rate_limits_use_the_platform_forwarded_client_ip(self):
        request = self.factory.get(
            "/api/session", HTTP_X_VERCEL_FORWARDED_FOR="203.0.113.7"
        )

        self.assertEqual(remote(request), "203.0.113.7")

    @override_settings(VERCEL=True)
    def test_missing_or_malformed_vercel_client_ip_fails_closed(self):
        requests = (
            self.factory.get("/api/session"),
            self.factory.get(
                "/api/session",
                HTTP_X_VERCEL_FORWARDED_FOR="203.0.113.7, 10.0.0.2",
            ),
        )

        for request in requests:
            with self.subTest(headers=request.META):
                self.assertEqual(remote(request), "unknown")

    @override_settings(VERCEL=False)
    def test_local_rate_limits_use_remote_addr(self):
        request = self.factory.get(
            "/api/session",
            REMOTE_ADDR="198.51.100.4",
            HTTP_X_VERCEL_FORWARDED_FOR="203.0.113.7",
        )

        self.assertEqual(remote(request), "198.51.100.4")

    def test_production_uses_www_and_keeps_existing_mobile_host(self):
        old = "https://crossworldtravel.vercel.app"
        website = "https://www.crossworldtravel.com"
        for configured in (old, "https://crossworldtravel.com", website):
            for environment in ("production", ""):
                with self.subTest(configured=configured, environment=environment):
                    public, legacy = resolve_public_origins(
                        configured, "", vercel=True, environment=environment
                    )
                    self.assertEqual((public, legacy), (website, old))
        config = deployment_security_settings(website, "", vercel=True, legacy_origin=old)
        self.assertEqual(config["CSRF_TRUSTED_ORIGINS"], [website])
        with self.settings(PUBLIC_ORIGIN=website, LEGACY_PUBLIC_ORIGIN=old, **config):
            self.assertEqual(self.client.get(
                "/staff/login/", secure=True, HTTP_HOST="www.crossworldtravel.com"
            ).status_code, 200)
            response = self.client.get(
                "/privacy?lang=ar", secure=True, HTTP_HOST="crossworldtravel.vercel.app"
            )
            self.assertRedirects(response, website + "/privacy?lang=ar", fetch_redirect_response=False)
            self.assertEqual(self.client.get(
                "/", secure=True, HTTP_HOST="other.crossworldtravel.com"
            ).status_code, 400)

    def test_production_domain_migration_is_scoped_to_known_hosts(self):
        old = "https://crossworldtravel.vercel.app"
        for origin, vercel, environment in (
            (old, True, "preview"),
            (old, False, "production"),
            ("https://travel.example.org", True, "production"),
        ):
            self.assertEqual(
                resolve_public_origins(origin, "", vercel=vercel, environment=environment),
                (origin, ""),
            )

    def test_vercel_preview_host_and_https_origin_are_allowed_explicitly(self):
        config = deployment_security_settings(
            "https://cross-world-travel.vercel.app",
            "cross-world-travel-git-preview-branch.vercel.app",
            vercel=True,
        )

        self.assertEqual(
            config["ALLOWED_HOSTS"],
            [
                "cross-world-travel.vercel.app",
                "cross-world-travel-git-preview-branch.vercel.app",
            ],
        )
        self.assertEqual(
            config["CSRF_TRUSTED_ORIGINS"],
            [
                "https://cross-world-travel.vercel.app",
                "https://cross-world-travel-git-preview-branch.vercel.app",
            ],
        )
        self.assertEqual(
            config["SECURE_PROXY_SSL_HEADER"],
            ("HTTP_X_FORWARDED_PROTO", "https"),
        )

    def test_non_vercel_settings_do_not_trust_forwarded_headers(self):
        config = deployment_security_settings(
            "https://travel.example.com",
            "attacker.vercel.app",
            vercel=False,
        )

        self.assertEqual(config["ALLOWED_HOSTS"], ["travel.example.com"])
        self.assertEqual(config["CSRF_TRUSTED_ORIGINS"], ["https://travel.example.com"])
        self.assertIsNone(config["SECURE_PROXY_SSL_HEADER"])

    def test_vercel_waitress_uses_the_https_scheme_without_trusting_proxy_headers(self):
        from serve import options

        with patch.dict("os.environ", {"VERCEL": "1"}, clear=True):
            config = options()
        self.assertEqual(config["url_scheme"], "https")
        self.assertNotIn("trusted_proxy", config)

        with patch.dict("os.environ", {}, clear=True):
            self.assertNotIn("url_scheme", options())

    def test_vercel_deployment_url_rejects_paths_and_credentials(self):
        for deployment_url in (
            "travel.vercel.app/other-path",
            "user@travel.vercel.app",
            "travel.vercel.app?other=host",
        ):
            with self.subTest(deployment_url=deployment_url):
                with self.assertRaisesRegex(ValueError, "deployment URL"):
                    deployment_security_settings(
                        "https://travel.vercel.app",
                        deployment_url,
                        vercel=True,
                    )

    def test_staff_form_preserves_same_origin_for_csrf(self):
        response = self.client.get("/staff/login/", secure=True)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Referrer-Policy"], "same-origin")

    def test_support_shell_allows_blob_previews_and_microphone_only_on_app(self):
        app = self.client.get("/")
        self.assertIn("geolocation=(self)", app["Permissions-Policy"])
        self.assertEqual(app["Permissions-Policy"].split("microphone=")[1].split(",")[0], "(self)")
        self.assertIn("img-src 'self' data: blob:", app["Content-Security-Policy"])
        self.assertIn("media-src 'self' blob:", app["Content-Security-Policy"])

        staff = self.client.get("/staff/login/")
        self.assertIn("geolocation=()", staff["Permissions-Policy"])
        self.assertEqual(staff["Permissions-Policy"].split("microphone=")[1].split(",")[0], "()")

    def test_production_mail_requires_authenticated_sender_credentials(self):
        with self.assertRaisesRegex(ValueError, "SMTP_HOST.*SMTP_USER.*SMTP_PASSWORD.*MAIL_FROM"):
            validate_smtp_settings("smtp.example.test", "", "", "desk@example.test")

        validate_smtp_settings(
            "smtp.example.test", "desk@example.test", "smtp-token", "desk@example.test"
        )


@override_settings(EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend")
class TravelTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.secret = secrets.token_urlsafe(24)
        cls.user = get_user_model().objects.create_user(
            username="guest@example.test",
            email="guest@example.test",
            password=cls.secret,
        )
        cls.other = get_user_model().objects.create_user(
            username="other@example.test",
            email="other@example.test",
            password=cls.secret,
        )

    def setUp(self):
        self.client.force_login(self.user)
        self.today = timezone.localdate()
        self.values = {
            "clientId": str(uuid4()),
            "service": "egypt",
            "destination": "Giza",
            "travellers": 2,
            "departure": str(self.today + timedelta(days=7)),
        }

    def post(self, route, values, client=None, **kw):
        return (client or self.client).post(
            route, values, content_type="application/json", **kw
        )

    def trip(self):
        response = self.post("/api/trips/create", self.values)
        self.assertEqual(response.status_code, 200, response.content)
        return Trip.objects.get(pk=response.json()["id"])

    def quote(self, trip, **kw):
        values = {
            "amount": "425.00",
            "currency": "USD",
            "details": "Two travellers",
            "valid_until": self.today + timedelta(days=2),
        }
        return Quote.objects.create(trip=trip, **(values | kw))

    def test_registration_reset_expiry_and_single_use(self):
        browser = Client()
        email = "fresh@example.test"
        password = secrets.token_urlsafe(24)
        self.post("/api/email", {"purpose": "register", "email": email}, browser)
        call_command("deliver_mail")
        self.assertFalse(get_user_model().objects.filter(username=email).exists())
        token = re.search(r"#setup=([\w-]+)", mail.outbox[-1].body)[1]
        registration, _ = mail.outbox[-1].alternatives[0]
        self.assertIn("Choose a password", registration)
        self.assertIn(f"/#setup={token}", registration)
        self.assertTrue(EmailLink.objects.filter(digest=digest(token)).exists())
        self.assertEqual(
            self.post(
                "/api/password", {"token": token, "password": "short"}, browser
            ).status_code,
            400,
        )
        self.assertEqual(
            self.post(
                "/api/password", {"token": token, "password": password}, browser
            ).status_code,
            200,
        )
        u = get_user_model().objects.get(username=email)
        self.assertTrue(u.check_password(password))
        self.assertTrue(u.password.startswith("argon2$"))
        self.assertEqual(
            self.post(
                "/api/password", {"token": token, "password": password}, browser
            ).status_code,
            400,
        )
        self.post("/api/email", {"purpose": "reset", "email": email}, browser)
        call_command("deliver_mail")
        reset = re.search(r"#setup=([\w-]+)", mail.outbox[-1].body)[1]
        EmailLink.objects.update(expires=timezone.now() - timedelta(seconds=1))
        self.assertEqual(
            self.post(
                "/api/password", {"token": reset, "password": password}, browser
            ).status_code,
            400,
        )

    def test_reset_revokes_web_and_device_sessions(self):
        device = Client()
        token = self.post(
            "/mobile/login", {"email": self.user.email, "password": self.secret}, device
        ).json()["token"]
        self.post("/api/email", {"email": self.user.email, "purpose": "reset"})
        call_command("deliver_mail")
        key = re.search(r"#setup=([\w-]+)", mail.outbox[-1].body)[1]
        self.post(
            "/api/password", {"token": key, "password": secrets.token_urlsafe(32)}
        )
        self.assertEqual(self.client.get("/api/trips").status_code, 401)
        self.assertEqual(
            device.get(
                "/mobile/trips", HTTP_AUTHORIZATION="Bearer " + token
            ).status_code,
            401,
        )

    def test_web_csrf_login_logout(self):
        c = Client(enforce_csrf_checks=True)
        creds = {"email": self.user.email, "password": self.secret}
        self.assertEqual(self.post("/api/login", creds, c).status_code, 403)
        csrf = c.get("/api/session").json()["csrf"]
        result = self.post("/api/login", creds, c, HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(result.status_code, 200)
        self.assertTrue(c.cookies["sessionid"]["httponly"])
        self.assertEqual(
            self.post(
                "/api/logout", {}, c, HTTP_X_CSRFTOKEN=result.json()["csrf"]
            ).status_code,
            200,
        )
        self.assertEqual(c.get("/api/trips").status_code, 401)

    @override_settings(INVITE_ONLY=True)
    def test_invite_only_blocks_registration_but_allows_password_reset(self):
        reset_password = None
        for prefix in ("/api", "/mobile"):
            with self.subTest(prefix=prefix):
                client = Client()
                self.assertTrue(client.get(f"{prefix}/session").json()["inviteOnly"])
                register = self.post(
                    f"{prefix}/email",
                    {"purpose": "register", "email": self.user.email},
                    client,
                )
                self.assertEqual(register.status_code, 503)
                token = secrets.token_urlsafe(24)
                EmailLink.objects.create(
                    digest=digest(token),
                    email=self.user.email,
                    purpose="reset",
                    expires=timezone.now() + timedelta(minutes=30),
                )
                reset = self.post(
                    f"{prefix}/email",
                    {"purpose": "reset", "email": self.user.email},
                    client,
                )
                self.assertEqual(reset.status_code, 200)
                reset_password = secrets.token_urlsafe(24)
                self.assertEqual(
                    self.post(
                        f"{prefix}/password",
                        {"token": token, "password": reset_password},
                        client,
                    ).status_code,
                    200,
                )
                self.assertEqual(
                    self.post(
                        f"{prefix}/login",
                        {"email": self.user.email, "password": reset_password},
                        client,
                    ).status_code,
                    200,
                )
        self.assertEqual(EmailDelivery.objects.filter(purpose="reset").count(), 2)

    @override_settings(INVITE_ONLY=True)
    def test_password_reset_email_still_delivers_when_registration_is_closed(self):
        response = self.post(
            "/api/email", {"purpose": "reset", "email": self.user.email}
        )
        self.assertEqual(response.status_code, 200)

        call_command("deliver_mail")

        self.assertEqual(len(mail.outbox), 1)
        reset = mail.outbox[0]
        self.assertEqual(reset.to, [self.user.email])
        self.assertTrue(reset.from_email.startswith("Cross World Travel <"))
        self.assertEqual(reset.subject, "Reset your Cross World Travel password")
        link = re.search(r"https?://\S+/#setup=[\w-]+", reset.body)[0]
        html, mime = reset.alternatives[0]
        self.assertEqual(mime, "text/html")
        self.assertIn(f'href="{link}"', html)
        self.assertIn(f'src="{settings.PUBLIC_ORIGIN}/favicon.png"', html)
        self.assertIn("can only be used once", html)

    @override_settings(INVITE_ONLY=True)
    def test_invite_can_create_and_sign_in_once_on_web_and_device(self):
        for prefix in ("/api", "/mobile"):
            with self.subTest(prefix=prefix):
                address = f"{prefix[1:]}-reviewer@example.test"
                output = StringIO()
                call_command("issue_invite", address, stdout=output)
                code = output.getvalue().strip()
                self.assertTrue(EmailLink.objects.filter(email=address, digest=digest(code)).exists())
                device = Client(enforce_csrf_checks=True)
                origin = "https://localhost" if prefix == "/mobile" else "http://testserver"
                headers = {"HTTP_ORIGIN": origin}
                if prefix == "/api":
                    headers["HTTP_X_CSRFTOKEN"] = device.get("/api/session").json()["csrf"]
                password = secrets.token_urlsafe(24)
                payload = {"email": address, "code": code, "password": password}

                def activate(values):
                    return self.post(f"{prefix}/activate", values, device, **headers)

                unrelated = activate(payload | {"email": "elsewhere@example.test"})
                self.assertEqual(unrelated.status_code, 400)
                weak = activate(payload | {"password": "short"})
                self.assertEqual(weak.json()["error"], "Use at least 12 characters for your password.")
                self.assertFalse(get_user_model().objects.filter(username=address).exists())

                result = activate(payload)
                self.assertEqual(result.status_code, 200, result.content)
                self.assertEqual(result.json()["email"], address)
                user = get_user_model().objects.get(username=address)
                self.assertTrue(user.check_password(password))
                self.assertFalse(user.is_staff)
                self.assertFalse(EmailLink.objects.filter(email=address).exists())

                if prefix == "/api":
                    headers["HTTP_X_CSRFTOKEN"] = result.json()["csrf"]
                else:
                    headers["HTTP_AUTHORIZATION"] = "Bearer " + result.json()["token"]
                self.assertEqual(device.get(f"{prefix}/trips", **headers).status_code, 200)
                self.assertEqual(activate(payload).json(), unrelated.json())

    @override_settings(INVITE_ONLY=True)
    def test_invite_cannot_replace_password_or_accept_expired_code(self):
        client = Client()
        code = secrets.token_urlsafe(24)
        password = secrets.token_urlsafe(24)
        for address, expiry in (
            (self.user.email, timezone.now() + timedelta(hours=1)),
            ("expired@example.test", timezone.now() - timedelta(seconds=1)),
        ):
            EmailLink.objects.create(
                email=address, digest=digest(code), purpose="invite", expires=expiry
            )
            result = self.post(
                "/mobile/activate", {"email": address, "code": code, "password": password}, client
            )
            self.assertEqual(result.status_code, 400)
            self.assertIn("ask the travel desk for a new invite", result.json()["error"])
            EmailLink.objects.get(email=address).delete()
        self.user.refresh_from_db()
        self.assertTrue(self.user.check_password(self.secret))
        self.assertFalse(get_user_model().objects.filter(username="expired@example.test").exists())

    @override_settings(INVITE_ONLY=True)
    def test_invited_registration_records_contact_and_consent_and_deletes_them(self):
        client = Client()
        address = "profile-reviewer@example.test"
        output = StringIO()
        call_command("issue_invite", address, stdout=output)
        payload = {
            "email": address,
            "code": output.getvalue().strip(),
            "password": secrets.token_urlsafe(24),
            "fullName": "Review Traveller",
            "phone": "+256772123456",
            "acceptedTerms": True,
        }
        self.assertEqual(
            self.post("/mobile/activate", payload | {"acceptedTerms": False}, client).status_code,
            400,
        )
        self.assertEqual(
            self.post("/mobile/activate", payload | {"phone": "0772123456"}, client).status_code,
            400,
        )
        self.assertFalse(TravellerProfile.objects.filter(user__email=address).exists())
        response = self.post("/mobile/activate", payload, client)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["fullName"], "Review Traveller")
        profile = TravellerProfile.objects.get(user__email=address)
        self.assertEqual(profile.phone, "+256772123456")
        self.assertIsNotNone(profile.terms_accepted_at)
        result = self.post(
            "/mobile/delete", {"password": payload["password"]}, client,
            HTTP_AUTHORIZATION="Bearer " + response.json()["token"],
        )
        self.assertEqual(result.status_code, 200)
        self.assertFalse(TravellerProfile.objects.filter(user__email=address).exists())

    def test_device_channel_ignores_browser_credentials(self):
        self.assertEqual(self.client.get("/mobile/trips").status_code, 403)
        c = Client(enforce_csrf_checks=True)
        self.assertEqual(
            c.get("/mobile/session", HTTP_ORIGIN="https://example.test").status_code,
            403,
        )
        pre = c.options("/mobile/session", HTTP_ORIGIN="capacitor://localhost")
        self.assertEqual(pre["Access-Control-Allow-Origin"], "capacitor://localhost")
        self.assertNotIn("Access-Control-Allow-Credentials", pre)
        data = self.post(
            "/mobile/login", {"email": self.user.email, "password": self.secret}, c
        ).json()
        headers = {"HTTP_AUTHORIZATION": "Bearer " + data["token"]}
        self.assertNotIn("sessionid", c.cookies)
        self.assertTrue(DeviceSession.objects.filter(pk=digest(data["token"])).exists())
        self.assertEqual(c.get("/mobile/trips", **headers).status_code, 200)
        self.post("/mobile/logout", {}, c, **headers)
        self.assertEqual(c.get("/mobile/trips", **headers).status_code, 401)

    def test_shared_login_limits_across_channels(self):
        credentials = {"email": "absent@example.test", "password": self.secret}
        browser = Client()
        for i in range(8):
            self.assertEqual(
                self.post(
                    "/api/login" if i % 2 else "/mobile/login", credentials, browser
                ).status_code,
                401,
            )
        self.assertEqual(self.post("/api/login", credentials, browser).status_code, 429)

    def test_input_and_idempotency(self):
        trip = self.trip()
        self.assertEqual(
            self.post("/api/trips/create", self.values).json()["id"], str(trip.pk)
        )
        self.assertEqual(Trip.objects.count(), 1)
        self.assertEqual(
            self.post("/api/trips/create", self.values | {"travellers": 3}).status_code,
            409,
        )
        for override in (
            {"amount": 1},
            {"owner": self.other.pk},
            {"travellers": 0},
            {"travellers": True},
            {"departure": "invalid"},
            {"service": "unknown"},
            {"destination": " "},
        ):
            self.assertEqual(
                self.post("/api/trips/create", self.values | override).status_code, 400
            )

    def test_private_data_isolation_and_guest(self):
        trip = self.trip()
        self.client.force_login(self.other)
        route = "/api/trips/" + str(trip.pk)
        self.assertEqual(self.client.get("/api/trips").json()["trips"], [])
        self.assertEqual(self.client.get(route).status_code, 404)
        for suffix, body in [
            ("messages", {"body": "A question"}),
            ("accept", {"quoteId": str(uuid4())}),
        ]:
            self.assertEqual(self.post(route + "/" + suffix, body).status_code, 404)
        self.assertEqual(self.client.post(route + "/attachment", {}).status_code, 404)
        self.assertEqual(Client().get(route).status_code, 401)

    def test_quote_versions_and_expiry(self):
        trip = self.trip()
        route = "/api/trips/" + str(trip.pk) + "/accept"
        old = self.quote(trip, valid_until=self.today - timedelta(days=1))
        self.assertEqual(self.post(route, {"quoteId": str(old.pk)}).status_code, 409)
        new = self.quote(trip)
        self.assertEqual(self.post(route, {"quoteId": str(old.pk)}).status_code, 409)
        self.assertEqual(
            self.post(route, {"quoteId": str(new.pk), "amount": 1}).status_code, 400
        )
        for _ in range(2):
            self.assertEqual(
                self.post(route, {"quoteId": str(new.pk)}).status_code, 200
            )
        self.assertEqual(trip.quotes.filter(accepted__isnull=False).count(), 1)

    def test_messages_and_staff_boundary(self):
        trip = self.trip()
        route = "/api/trips/" + str(trip.pk)
        self.assertEqual(
            self.post(route + "/messages", {"body": "Window seat please"}).status_code,
            200,
        )
        self.assertEqual(
            EmailDelivery.objects.filter(purpose="support").values_list("email", flat=True).get(),
            "info@crossworldtravel.com",
        )
        messages = self.client.get(route).json()["messages"]
        self.assertEqual([item["staff"] for item in messages], [True, False])
        self.assertEqual(messages[-1]["body"], "Window seat please")
        self.assertEqual(
            self.post(route + "/messages", {"body": "test", "staff": True}).status_code,
            400,
        )
        self.assertEqual(self.client.get("/staff/").status_code, 302)

    def test_upload_gate_validation_and_metadata_removal(self):
        trip = self.trip()
        route = "/api/trips/" + str(trip.pk) + "/attachment"
        self.assertEqual(self.client.post(route, {}).status_code, 403)
        trip.attachment_requested = True
        trip.save()
        self.assertEqual(
            self.client.post(
                route, {"image": SimpleUploadedFile("x.png", b"not an image")}
            ).status_code,
            400,
        )
        image = BytesIO()
        src = Image.new("RGB", (20, 30))
        exif = Image.Exif()
        exif[270] = "private description"
        src.save(image, "JPEG", exif=exif)
        self.assertEqual(
            self.client.post(
                route, {"image": SimpleUploadedFile("sample.jpg", image.getvalue())}
            ).status_code,
            200,
        )
        clean = Image.open(BytesIO(Attachment.objects.get().image))
        self.assertEqual(clean.size, (20, 30))
        self.assertFalse(clean.getexif())
        self.assertEqual(
            self.client.post(
                route,
                {
                    "image": SimpleUploadedFile(
                        "big.jpg", bytes(2 * 1024 * 1024 + 10000)
                    )
                },
            ).status_code,
            413,
        )

    def test_deletion_cascades_and_revokes(self):
        trip = self.trip()
        self.quote(trip)
        Message.objects.create(trip=trip, body="Hello")
        Attachment.objects.create(trip=trip, image=b"test")
        DeviceSession.objects.create(
            user=self.user, digest="a" * 64, expires=timezone.now(), auth_hash=""
        )
        self.assertEqual(
            self.post("/api/delete", {"password": "wrong"}).status_code, 403
        )
        self.assertEqual(
            self.post("/api/delete", {"password": self.secret}).status_code, 200
        )
        for model in (Trip, Quote, Message, Attachment, DeviceSession):
            self.assertEqual(model.objects.count(), 0)
        self.assertTrue(get_user_model().objects.filter(pk=self.other.pk).exists())
        self.assertEqual(self.client.get("/api/trips").status_code, 401)

    def test_security_headers_tls_and_cleanup(self):
        r = self.client.get("/api/session")
        self.assertEqual(r["Cache-Control"], "no-store")
        self.assertEqual(r["X-Content-Type-Options"], "nosniff")
        self.assertIn("object-src 'none'", r["Content-Security-Policy"])
        with self.settings(SECURE_SSL_REDIRECT=True, SECURE_HSTS_SECONDS=31536000):
            tls_client = Client()
            self.assertEqual(tls_client.get("/api/session").status_code, 301)
            self.assertIn(
                "31536000",
                tls_client.get("/api/session", secure=True)[
                    "Strict-Transport-Security"
                ],
            )
        Window.objects.update(expires=timezone.now() - timedelta(seconds=1))
        call_command("prune_travel")
        self.assertEqual(Window.objects.count(), 0)

    def test_history_pages_are_private_and_complete(self):
        trip = self.trip()
        Message.objects.bulk_create(
            [Message(trip=trip, body=str(i)) for i in range(105)]
        )
        route = f"/api/trips/{trip.pk}"
        latest = self.client.get(route).json()["messages"]
        self.assertEqual(len(latest), 100)
        previous = self.client.get(
            route + "/history", {"before": latest[0]["id"]}
        ).json()
        self.assertFalse(previous["more"])
        self.assertEqual(
            [m["body"] for m in previous["messages"] + latest],
            [trip.messages.first().body, *[str(i) for i in range(105)]],
        )
        self.client.force_login(self.other)
        self.assertEqual(
            self.client.get(
                route + "/history", {"before": latest[0]["id"]}
            ).status_code,
            404,
        )

    def test_staff_workspace_has_a_branded_operations_home(self):
        staff = get_user_model().objects.create_superuser(
            "ops@example.test", "ops@example.test", password=self.secret
        )
        browser = Client()
        browser.force_login(staff)

        home = browser.get("/staff/")
        travel = browser.get("/staff/travel/")

        for response in (home, travel):
            self.assertContains(response, "Traveller support")
            self.assertContains(response, "Conversation inbox")
            self.assertContains(response, 'href="/staff/travel/message/"')
        self.assertContains(home, "Staff and access")
        self.assertNotContains(travel, "Staff and access")
        self.assertContains(travel, "Published flights")

    def test_staff_navigation_on_message_and_inbox(self):
        message = Message.objects.create(trip=self.trip(), body="Please check " + "X" * 100)
        self.other.is_staff = True
        self.other.first_name = "Amina"
        self.other.last_name = "Hassan"
        self.other.save(update_fields=["is_staff", "first_name", "last_name"])
        self.other.user_permissions.add(Permission.objects.get(codename="view_message"))
        self.client.force_login(self.other)

        inbox = self.client.get("/staff/travel/message/")
        detail = self.client.get(f"/staff/travel/message/{message.pk}/change/")
        for response in (inbox, detail):
            self.assertContains(response, 'href="/staff/travel/message/" aria-current="page"', count=1)
            self.assertContains(response, 'class="desk-account__name">Amina Hassan')
            self.assertContains(response, 'id="logout-form" method="post"')
            self.assertNotContains(response, 'href="/staff/travel/trip/"')
            html = response.content.decode()
            self.assertLess(html.index("admin/css/responsive.css"), html.index("travel/admin.css"))
        self.assertContains(inbox, "travel/admin/changelist.js")
        self.assertNotContains(detail, "travel/admin/changelist.js")
        self.assertContains(detail, message.body)
        self.assertNotContains(Client().get("/staff/login/"), "desk-account")

    def test_desk_overview_respects_staff_roles(self):
        trip = self.trip()
        self.other.is_staff = True
        self.other.save(update_fields=["is_staff"])
        self.other.user_permissions.add(Permission.objects.get(codename="view_duffelflightbooking"))
        self.client.force_login(self.other)
        home = self.client.get("/staff/")
        self.assertContains(home, 'href="/staff/travel/duffelflightbooking/?status__exact=review"')
        self.assertNotContains(home, "Recent traveller requests")
        self.assertNotContains(home, trip.destination)
        self.assertNotContains(home, "Stay orders")
        self.other.user_permissions.add(Permission.objects.get(codename="view_trip"))
        home = self.client.get("/staff/")
        self.assertContains(home, f'href="/staff/travel/trip/{trip.pk}/change/"')
        self.assertContains(home, trip.destination)

    def test_staff_offer_gallery_and_photo_editor_use_bundled_images(self):
        staff = get_user_model().objects.create_superuser(
            "offers@example.test", "offers@example.test", password=self.secret
        )
        browser = Client()
        browser.force_login(staff)
        offer = TravelOffer.objects.create(
            title="Island escape",
            summary="A week beside the Indian Ocean.",
            destination="Zanzibar",
            service="holiday",
            image="zanzibar",
            price_from="850.00",
            published=True,
        )

        gallery = browser.get("/staff/travel/traveloffer/")
        self.assertContains(gallery, "Travel offers")
        self.assertContains(gallery, "/static/travel/admin/offers/zanzibar.webp")
        self.assertContains(gallery, "Table view and bulk actions")
        self.assertContains(gallery, "Edit offer")

        editor = browser.get(f"/staff/travel/traveloffer/{offer.pk}/change/")
        self.assertContains(editor, "Build a clear, photo-led offer")
        self.assertContains(editor, 'name="image" value="zanzibar"')
        self.assertContains(editor, 'id="id_summary"')

    def test_voice_message_accepts_short_recordings_and_is_private(self):
        trip = self.trip()
        client_id = str(uuid4())
        source = BytesIO()
        with wave.open(source, "wb") as audio:
            audio.setnchannels(1)
            audio.setsampwidth(2)
            audio.setframerate(16000)
            audio.writeframes(bytes(16000 // 4 * 2))
        upload = SimpleUploadedFile("note.wav", source.getvalue(), "audio/wav")
        response = self.client.post(
            f"/api/trips/{trip.pk}/messages/media",
            {"clientId": client_id, "kind": "voice", "media": upload},
        )

        self.assertEqual(response.status_code, 200, response.content)
        message_id = response.json()["id"]
        self.assertEqual(MessageMedia.objects.get(pk=message_id).kind, "voice")
        download = self.client.get(
            f"/api/trips/{trip.pk}/messages/{message_id}/media"
        )
        self.assertEqual(download["Content-Type"], "audio/wav")
        self.assertIn(b"RIFF", download.content[:4])
        detail = self.client.get(f"/api/trips/{trip.pk}").json()
        self.assertEqual(detail["messages"][-1]["media"], "voice")

        self.client.force_login(self.other)
        self.assertEqual(
            self.client.get(
                f"/api/trips/{trip.pk}/messages/{message_id}/media"
            ).status_code,
            404,
        )

    def test_profile_photo_is_resized_private_and_removable(self):
        read = "/api/profile/photo"
        write = f"{read}/update"
        self.assertEqual(Client().get(read).status_code, 401)
        self.assertEqual(self.client.get(read).status_code, 204)
        image = BytesIO()
        exif = Image.Exif()
        exif[270] = "Private camera metadata"
        Image.new("RGB", (960, 720), "navy").save(image, "JPEG", exif=exif)
        upload = SimpleUploadedFile("camera.jpg", image.getvalue(), "image/jpeg")
        self.assertEqual(self.client.post(write, {"photo": upload}).status_code, 200)

        saved = self.client.get(read)
        self.assertIn("no-store", saved["Cache-Control"])
        self.assertEqual(saved["Content-Type"], "image/jpeg")
        with Image.open(BytesIO(saved.content)) as normalized:
            self.assertEqual(normalized.size, (384, 288))
            self.assertFalse(normalized.getexif())

        other = Client()
        other.force_login(self.other)
        self.assertEqual(other.get(read).status_code, 204)
        self.assertEqual(self.post(f"{read}/remove", {}, client=other).status_code, 200)
        self.assertEqual(self.client.get(read).content, saved.content)
        self.assertEqual(self.post(f"{read}/remove", {}).status_code, 200)
        self.assertEqual(self.client.get(read).status_code, 204)

    def test_profile_photo_rejects_invalid_content_and_anonymous_uploads(self):
        write = "/api/profile/photo/update"
        upload = SimpleUploadedFile("photo.png", b"not a photo", "image/png")
        self.assertEqual(Client().post(write, {"photo": upload}).status_code, 401)
        upload = SimpleUploadedFile("photo.png", b"not a photo", "image/png")
        self.assertEqual(self.client.post(write, {"photo": upload}).status_code, 400)

    def test_message_photo_upload_is_normalized_and_idempotent(self):
        trip = self.trip()
        image = BytesIO()
        Image.new("RGB", (20, 30), "orange").save(image, "PNG")
        key = str(uuid4())

        def upload():
            return self.client.post(
                f"/api/trips/{trip.pk}/messages/media",
                {
                    "clientId": key,
                    "kind": "photo",
                    "media": SimpleUploadedFile(
                        "receipt.png", image.getvalue(), "image/png"
                    ),
                },
            )

        first = upload()
        retry = upload()
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(retry.json(), first.json())
        self.assertEqual(Message.objects.filter(trip=trip, staff=False).count(), 1)
        self.assertEqual(Message.objects.filter(trip=trip, staff=True).count(), 1)
        self.assertEqual(EmailDelivery.objects.filter(purpose="support").count(), 1)
        self.assertEqual(
            EmailDelivery.objects.get(purpose="support").message_id,
            first.json()["id"],
        )
        download = self.client.get(
            f"/api/trips/{trip.pk}/messages/{first.json()['id']}/media"
        )
        self.assertEqual(download["Content-Type"], "image/jpeg")
        normalized = Image.open(BytesIO(download.content))
        self.assertEqual(normalized.format, "JPEG")
        self.assertEqual(normalized.size, (20, 30))

        staff = get_user_model().objects.create_superuser(
            "support@example.test", "support@example.test", password=self.secret
        )
        console = Client()
        console.force_login(staff)
        message_id = first.json()["id"]
        preview = console.get(f"/staff/travel/message/{message_id}/change/")
        self.assertContains(preview, "Open photo")
        self.assertEqual(
            console.get(f"/staff/travel/message/{message_id}/media/")["Content-Type"],
            "image/jpeg",
        )
        self.assertEqual(
            self.client.get(f"/staff/travel/message/{message_id}/media/").status_code,
            302,
        )

    def test_message_media_rejects_malformed_content_length(self):
        trip = self.trip()
        response = self.client.post(
            f"/api/trips/{trip.pk}/messages/media",
            {"clientId": str(uuid4()), "kind": "voice"},
            CONTENT_LENGTH="malformed",
        )
        self.assertEqual(response.status_code, 400, response.content)

    def test_input_types_and_guest_email_response(self):
        self.assertEqual(
            self.post("/api/trips/create", self.values | {"service": {}}).status_code,
            400,
        )
        for email in ("absent@example.test", self.user.email):
            self.assertEqual(
                self.post("/api/email", {"email": email, "purpose": "reset"}).json(), {}
            )
        self.assertEqual(len(mail.outbox), 0)
