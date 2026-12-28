from datetime import timedelta
from uuid import uuid4

from django.contrib.auth import get_user_model
from django.contrib.auth.models import Group
from django.core.management import call_command
from django.test import Client, TestCase, override_settings
from django.utils import timezone

from .models import Message, QuotePayment, Trip, TripStatusUpdate
from .request_status import reference


class RequestStatusTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        User = get_user_model()
        cls.traveller = User.objects.create_user("traveller", email="traveller@example.test")
        cls.operator = User.objects.create_user("operator", is_staff=True)
        call_command("setup_desk")
        cls.operator.groups.add(Group.objects.get(name="Travel desk"))
        cls.approval = Trip.objects.create(
            owner=cls.traveller, client_id=uuid4(), service="approval", destination="Cairo",
            departure=timezone.localdate() + timedelta(days=8), travellers=1,
        )
        cls.holiday = Trip.objects.create(
            owner=cls.traveller, client_id=uuid4(), service="holiday", destination="Red Sea",
            departure=timezone.localdate() + timedelta(days=8), travellers=1,
        )

    def publish(self, trip, stage, note=""):
        return self.client.post(f"/staff/travel/trip/{trip.pk}/change/", {
            "update_stage": stage, "update_note": note, "_save": "Save",
        })

    def test_staff_update_is_attributed_and_visible_in_the_owners_chat(self):
        self.client.force_login(self.operator)
        self.assertEqual(self.publish(self.approval, "documents").status_code, 302)
        self.assertEqual(self.publish(self.approval, "review", "The authority received your application.").status_code, 302)
        self.assertEqual(self.publish(self.approval, "review").status_code, 302)
        self.assertEqual(TripStatusUpdate.objects.count(), 2)
        self.assertEqual(TripStatusUpdate.objects.last().updated_by_id, self.operator.pk)
        listing = self.client.get("/staff/travel/trip/", {"q": reference(self.approval)})
        self.assertEqual(listing.status_code, 200)
        self.assertContains(listing, str(self.approval.pk))

        traveller = Client()
        traveller.force_login(self.traveller)
        trip = f"/api/trips/{self.approval.pk}"
        view = traveller.get(trip).json()
        self.assertTrue(view["reference"].startswith("EA-"))
        self.assertEqual([item["stage"] for item in view["statusHistory"]], ["documents", "review"])
        self.assertEqual(view["messages"][-1]["body"], "The authority received your application.")
        self.assertEqual(view["messages"][-1]["stage"], "review")
        trips = traveller.get("/api/trips", {
            "period": "upcoming", "service": "approval", "sort": "booked", "q": reference(self.approval),
        })
        self.assertEqual([(row["id"], row["applicationStage"]) for row in trips.json()["trips"]],
                         [(str(self.approval.pk), "review")])
        self.assertTrue(view["messages"][-1]["staff"])
        older = traveller.get(trip + f"/history?before={view['messages'][-1]['id']}").json()
        self.assertEqual(older["messages"][0]["stage"], "documents")

        traveller.force_login(get_user_model().objects.create_user("another-traveller"))
        self.assertEqual(traveller.get(trip).status_code, 404)

    def test_only_staff_can_publish_stages_valid_for_that_service(self):
        self.client.force_login(self.traveller)
        self.assertEqual(self.publish(self.approval, "approved").status_code, 302)
        self.client.force_login(self.operator)
        result = self.publish(self.holiday, "approved")
        self.assertContains(result, "Select a valid choice")
        result = self.publish(self.holiday, "", "A note without a status")
        self.assertContains(result, "Choose the status")
        self.assertEqual(Message.objects.count(), 0)

    def test_egypt_approval_requires_the_recorded_steps_and_authority_pdf(self):
        self.client.force_login(self.operator)
        self.assertContains(self.publish(self.approval, "approved"), "Record Documents verified")
        self.assertContains(self.publish(self.approval, "review"), "Record Documents verified")
        self.assertEqual(self.publish(self.approval, "documents").status_code, 302)
        self.assertContains(self.publish(self.approval, "approved"), "Record Under review")
        self.assertEqual(self.publish(self.approval, "review").status_code, 302)
        self.assertContains(self.publish(self.approval, "approved"), "Attach the authority")
        self.assertFalse(TripStatusUpdate.objects.filter(stage="approved").exists())

    @override_settings(
        PAYMENT_PROVIDER="flutterwave",
        FLUTTERWAVE_ENABLED=True,
        FLUTTERWAVE_SECRET_KEY="FLWSECK_TEST-qa",
        FLUTTERWAVE_WEBHOOK_SECRET="local-test",
        FLUTTERWAVE_CURRENCIES={"USD"},
    )
    def test_new_eligible_staff_quotes_create_checkout_without_an_opt_in(self):
        self.client.force_login(self.operator)
        form = self.client.get("/staff/travel/quote/add/", {"trip": self.holiday.pk})
        self.assertContains(form, "automatically include Flutterwave test checkout")
        self.assertNotContains(form, 'name="collect_online"')
        base = {"amount": "500.00", "details": "Five nights", "valid_until": timezone.localdate().isoformat(), "_save": "Save"}
        self.assertEqual(self.client.post("/staff/travel/quote/add/", {
            **base, "trip": self.holiday.pk, "currency": "USD",
        }).status_code, 302)
        payment = QuotePayment.objects.get(quote__trip=self.holiday)
        self.assertTrue(payment.test)
        self.assertEqual(payment.status, QuotePayment.Status.READY)
        self.assertEqual(self.client.post("/staff/travel/quote/add/", {
            **base, "trip": self.approval.pk, "currency": "GBP",
        }).status_code, 302)
        self.assertFalse(QuotePayment.objects.filter(quote__trip=self.approval).exists())
