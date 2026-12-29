import { FlightItinerary } from "@/mobile/FlightItinerary";
import { useWideWeb } from "@/mobile/webLayout";
import { openCheckout } from "@/mobile/checkout";
import { useCallback, useEffect, useState } from "react";
import { FlightDocument } from "@/mobile/FlightDocument";
import { ApiError, api, type FlightSegment } from "@/mobile/api";
import { useI18n } from "@/state/store";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Misc";
import { Screen, ScreenHeader } from "@/ui/Screen";

type Booking = {
  id: string;
  status: "ready" | "preparing" | "open" | "pending" | "paid" | "booking" | "booked" | "review" | "expired";
  amount: string;
  currency: string;
  test: boolean;
  message: string;
  bookingReference: string | null;
  supplier: string | null;
  documentAvailable?: boolean;
  itinerary: string | null;
  segments?: FlightSegment[];
  tripId: string | null;
  checkoutUrl: string | null;
};

export function FlightBookingStatus({
  id,
  transactionId,
  onBack,
  onTrip,
}: {
  id: string;
  transactionId: string;
  onBack: () => void;
  onTrip: (tripId: string) => void;
}) {
  const wide = useWideWeb();
  const { L } = useI18n();
  const copy = (en: string, ar: string) => L({ en, ar });
  const [booking, setBooking] = useState<Booking | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await api<{ booking: Booking }>(`flight-bookings/${id}/check`, { transactionId });
      setBooking(result.booking);
      return result.booking;
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : "Could not check payment yet. Try again.");
      return null;
    } finally {
      setLoading(false);
    }
  }, [id, transactionId]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    const check = async () => {
      const result = await refresh();
      attempt += 1;
      if (!active || !result || ["booked", "review", "expired", "ready"].includes(result.status) || attempt >= 12) return;
      timer = setTimeout(check, 4000);
    };
    void check();
    return () => { active = false; if (timer) clearTimeout(timer); };
  }, [refresh]);

  useEffect(() => {
    const check = () => void refresh();
    window.addEventListener("checkout-closed", check);
    return () => window.removeEventListener("checkout-closed", check);
  }, [refresh]);

  const amount = booking ? new Intl.NumberFormat(undefined, {
    style: "currency", currency: booking.currency,
  }).format(Number(booking.amount)) : "";

  return (
    <Screen
      label={copy("Flight booking status", "حالة حجز الرحلة")}
      header={<ScreenHeader title={copy("Booking status", "حالة الحجز")} onBack={onBack} />}
      className="journey-result px-5 pt-5"
    >
      <h1 className="heading text-3xl">{copy("Your flight booking", "حجز رحلتك")}</h1>
      {booking?.test && (
        <div className="my-4 rounded-2xl border border-amber-300/30 bg-amber-300/10 p-4 text-sm" role="status">
          <strong>{copy("Test booking", "حجز تجريبي")}</strong>
          <p className="mt-1">{copy("No real money was collected and no real airline ticket was issued.", "لم يتم تحصيل أموال حقيقية ولم تصدر تذكرة طيران حقيقية.")}</p>
        </div>
      )}
      <Card className="my-4 space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <strong>{booking ? amount : copy("Checking payment…", "جارٍ التحقق من الدفع…")}</strong>
          {booking && <span className="rounded-full bg-white/[0.07] px-3 py-1 text-xs uppercase tracking-wide">{booking.status}</span>}
        </div>
        <p role="status" aria-live="polite">
          {booking?.message || copy("We’re checking your payment and airline booking. Please keep this page open.", "نتحقق من الدفع وحجز شركة الطيران. يرجى إبقاء هذه الصفحة مفتوحة.")}
        </p>
        {booking?.status === "booked" && (
          <div className="space-y-2 border-t border-white/10 pt-3 text-sm">
            {wide && booking.segments?.length ? <FlightItinerary segments={booking.segments} supplier={booking.supplier} /> : <>
            {booking.supplier && <p><strong>{copy("Airline", "شركة الطيران")}:</strong> {booking.supplier}</p>}
            {booking.itinerary && <p className="whitespace-pre-line">{booking.itinerary}</p>}
            </>}
            {booking.bookingReference && <p><strong>{copy("Airline reference", "مرجع شركة الطيران")}:</strong> <bdi>{booking.bookingReference}</bdi></p>}
            {booking.documentAvailable && booking.tripId && <FlightDocument tripId={booking.tripId} />}
          </div>
        )}
        {error && <p className="rounded-xl bg-red-400/10 p-3 text-sm text-red-200" role="alert">{error}</p>}
        {booking?.status === "review" && (
          <p className="rounded-xl border border-amber-300/30 bg-amber-300/10 p-3 text-sm">
            {copy("Do not pay again. The travel desk will reconcile the payment and airline order.", "لا تدفع مرة أخرى. سيطابق مكتب السفر الدفعة مع حجز شركة الطيران.")}
          </p>
        )}
        {booking?.status === "open" && booking.checkoutUrl && (
          <Button block onClick={() => void openCheckout(booking.checkoutUrl!, "flight-booking/" + id).catch(() => setError(copy("Could not open checkout. Check your payment status.", "تعذر فتح صفحة الدفع. تحقق من حالة الدفع.")))}>
            {copy("Continue to payment", "المتابعة إلى الدفع")}
          </Button>
        )}
        {booking?.tripId && (
          <Button block variant="secondary" onClick={() => onTrip(booking.tripId!)}>
            {copy("Open trip details", "فتح تفاصيل الرحلة")}
          </Button>
        )}
        <Button block variant="ghost" loading={loading} onClick={() => void refresh()}>
          {copy("Check status", "التحقق من الحالة")}
        </Button>
      </Card>
    </Screen>
  );
}
