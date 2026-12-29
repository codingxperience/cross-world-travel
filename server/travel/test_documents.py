import json
from datetime import timedelta
from io import BytesIO
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group, Permission
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import Client, TestCase
from django.utils import timezone
from PIL import Image
from pypdf import PdfWriter

from .models import EmailDelivery, MessageMedia, Trip, TripPassportPhoto


class TravelDocumentTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        users = get_user_model().objects
        cls.traveller = users.create_user("traveller", email="traveller@example.test")
        cls.other = users.create_user("other-traveller")
        cls.operator = users.create_user("operator", is_staff=True)
        cls.readonly_operator = users.create_user("readonly", is_staff=True)
        cls.readonly_operator.user_permissions.add(
            Permission.objects.get(content_type__app_label="travel", codename="view_trip")
        )
        call_command("setup_desk")
        cls.operator.groups.add(Group.objects.get(name="Travel desk"))
        cls.departure = timezone.localdate() + timedelta(days=10)

    def test_journey_photo_is_optional_atomic_and_private(self):
        self.client.force_login(self.traveller)
        payload = {
            "clientId": str(uuid4()), "service": "holiday", "destination": "Cairo",
            "departure": self.departure.isoformat(), "travellers": 1,
        }
        def image(color):
            buffer = BytesIO()
            Image.new("RGB", (16, 16), color=color).save(buffer, "PNG")
            return buffer.getvalue()

        def submit(content):
            return self.client.post("/api/trips/create-with-passport", {
                "details": json.dumps(payload),
                "passport": SimpleUploadedFile("passport.png", content, content_type="image/png"),
            })

        self.assertEqual(submit(b"invalid image").status_code, 400)
        self.assertFalse(Trip.objects.exists())
        result = submit(image("blue"))
        self.assertEqual(result.status_code, 200)
        trip_id = result.json()["id"]
        self.assertEqual(submit(image("blue")).json()["id"], trip_id)
        self.assertEqual(submit(image("red")).status_code, 409)
        self.assertEqual(TripPassportPhoto.objects.count(), 1)
        self.assertTrue(self.client.get(f"/api/trips/{trip_id}").json()["passportPhotoReceived"])

        link = f"/staff/travel/trip/{trip_id}/passport-photo/"
        self.assertNotEqual(self.client.get(link).status_code, 200)
        self.client.force_login(self.readonly_operator)
        self.assertEqual(self.client.get(link).status_code, 404)
        self.client.force_login(self.operator)
        response = self.client.get(link)
        self.assertEqual(response["Content-Type"], "image/jpeg")
        self.assertIn("no-store", response["Cache-Control"])

        self.client.force_login(self.traveller)
        plain = self.client.post("/api/trips/create", {**payload, "clientId": str(uuid4())}, content_type="application/json")
        self.assertEqual(plain.status_code, 200)
        self.assertFalse(self.client.get(f"/api/trips/{plain.json()['id']}").json()["passportPhotoReceived"])

    def test_staff_pdf_reaches_only_the_approval_owner(self):
        approval = Trip.objects.create(
            owner=self.traveller, client_id=uuid4(), service="approval", destination="Egypt",
            departure=self.departure, travellers=1,
        )
        holiday = Trip.objects.create(
            owner=self.traveller, client_id=uuid4(), service="holiday", destination="Cairo",
            departure=self.departure, travellers=1,
        )
        writer = PdfWriter()
        writer.add_blank_page(width=400, height=500)
        data = BytesIO()
        writer.write(data)
        content = data.getvalue()
        staff = Client()
        staff.force_login(self.operator)

        def send(trip, content):
            return staff.post(f"/staff/travel/trip/{trip.pk}/change/", {
                "approval_pdf": SimpleUploadedFile("approval.pdf", content, content_type="application/pdf"),
                "update_note": "Your decision document is attached.", "_save": "Save",
            })

        self.assertNotContains(staff.get(f"/staff/travel/trip/{holiday.pk}/change/"), 'name="approval_pdf"')
        self.assertContains(send(approval, b"%PDF-1.7 invalid PDF"), "This PDF could not be read")
        self.assertEqual(MessageMedia.objects.count(), 0)
        self.assertEqual(send(approval, content).status_code, 302)
        self.assertContains(send(approval, content), "This PDF is already in")
        self.assertEqual(MessageMedia.objects.count(), 1)
        pdf = MessageMedia.objects.get()
        self.assertEqual(EmailDelivery.objects.get(purpose="document").message_id, pdf.message_id)
        page = f"/api/trips/{approval.pk}"
        link = f"{page}/messages/{pdf.pk}/media"

        self.assertEqual(self.client.get(link).status_code, 401)
        self.client.force_login(self.other)
        self.assertEqual(self.client.get(link).status_code, 404)
        self.client.force_login(self.traveller)
        self.assertEqual(self.client.get(f"/api/trips/{holiday.pk}/messages/{pdf.pk}/media").status_code, 404)
        detail = self.client.get(page).json()
        self.assertEqual(detail["approvalPdfMessageId"], pdf.pk)
        self.assertEqual(detail["messages"][-1]["media"], "pdf")
        self.assertEqual(detail["messages"][-1]["body"], "Your decision document is attached.")
        self.assertEqual(detail["statusHistory"], [])

        response = self.client.get(link)
        self.assertEqual(response["Content-Type"], "application/pdf")
        self.assertTrue(response["Content-Disposition"].startswith("attachment"))
        self.assertIn("no-store", response["Cache-Control"])
        self.assertEqual(response.content, content)
        for stage in ("documents", "review", "approved"):
            self.assertEqual(staff.post(f"/staff/travel/trip/{approval.pk}/change/", {
                "update_stage": stage, "_save": "Save",
            }).status_code, 302)
        self.assertEqual(self.client.get(page).json()["statusHistory"][-1]["stage"], "approved")
        self.assertEqual(EmailDelivery.objects.filter(purpose="decision", message__trip=approval).count(), 1)
        result = self.client.post(f"{page}/messages/media", {
            "media": SimpleUploadedFile("approval.pdf", content, content_type="application/pdf"),
            "kind": "pdf", "clientId": str(uuid4()),
        })
        self.assertEqual(result.status_code, 400)
        self.assertEqual(MessageMedia.objects.count(), 1)
