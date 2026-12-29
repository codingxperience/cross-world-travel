import { openCheckout } from "@/mobile/checkout";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Plane } from "lucide-react";
import { ApiError, api, loadSession } from "@/mobile/api";
import { useWideWeb } from "@/mobile/webLayout";
import { useI18n } from "@/state/store";
import { Button } from "@/ui/Button";
import { Sheet } from "@/ui/Overlay";
import { cabinKey } from "./parts";
import type { Journey } from "./JourneyResults";

type Offer = {
  id: string;
  price: string;
  serviceFee: string;
  checkoutTotal: string;
  currency: string;
  checkoutMode: "test" | "live" | null;
  identityDocumentsRequired: boolean;
  passengers: { id: string; age: number | null; type: string }[];
  refundBeforeDeparture: boolean | null;
  refundPenaltyAmount: string | null;
  refundPenaltyCurrency: string | null;
  slices: {
    from: string;
    to: string;
    date: string;
    duration: number;
    stops: number;
    segments: { airline: string; number: string; departure: string; arrival: string }[];
  }[];
};
type Passenger = {
  id: string;
  title: string;
  givenName: string;
  familyName: string;
  birthDate: string;
  gender: string;
  email: string;
  passportNumber: string;
  passportExpiry: string;
  passportCountry: string;
};

const newClientId = () => crypto.randomUUID();
const blankPassenger = (id: string, email: string): Passenger => ({
  id, title: "", givenName: "", familyName: "", birthDate: "", gender: "", email,
  passportNumber: "", passportExpiry: "", passportCountry: "",
});

export function FlightCheckout({
  open,
  onClose,
  onSignIn,
  offer,
  journey,
}: {
  open: boolean;
  onClose: () => void;
  onSignIn?: () => void;
  offer: Offer | null;
  journey: Journey;
}) {
  const wide = useWideWeb();
  const [index, setIndex] = useState(0);
  const form = useRef<HTMLFormElement>(null);
  const more = wide && index + 1 < (offer?.passengers.length ?? 0);
  const { L, t, date } = useI18n();
  const copy = (en: string, ar: string) => L({ en, ar });
  const [accountEmail, setAccountEmail] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [passengers, setPassengers] = useState<Passenger[]>([]);
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [clientId, setClientId] = useState(newClientId);

  useEffect(() => {
    let active = true;
    loadSession().then((session) => {
      if (!active) return;
      const email = session.email || "";
      setAccountEmail(email);
      setContactEmail((value) => value || email);
      setPassengers((current) => {
        if (!offer) return current;
        if (current.length === offer.passengers.length && current.every((p, i) => p.id === offer.passengers[i]?.id)) {
          return current.map((p) => ({ ...p, email: p.email || email }));
        }
        return offer.passengers.map((passenger) => blankPassenger(passenger.id, email));
      });
    }).catch(() => undefined);
    return () => { active = false; };
  }, [offer]);

  useEffect(() => {
    setError("");
    setConsent(false);
    setIndex(0);
    setClientId(newClientId());
  }, [offer?.id]);

  function showTraveller(next: number) {
    setIndex(next);
    setConsent(false);
    setError("");
    requestAnimationFrame(() => {
      const field = form.current?.querySelector("fieldset select") as HTMLSelectElement | null;
      field?.focus({ preventScroll: true });
      form.current?.closest(".sheet-body")?.scrollTo(0, 0);
    });
  }

  function changePassenger(index: number, field: keyof Passenger, value: string) {
    setPassengers((current) => current.map((passenger, i) =>
      i === index ? { ...passenger, [field]: value } : passenger,
    ));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (loading || !offer?.checkoutMode || !accountEmail || passengers.length !== offer.passengers.length) return;
    if (more) {
      showTraveller(index + 1);
      return;
    }
    if (!consent) return;
    setLoading(true);
    setError("");
    try {
      const result = await api<{ booking: {
        id: string; status: string; message: string; checkoutUrl: string | null;
      } }>("flight-bookings/start", {
        clientId,
        offerId: offer.id,
        amount: offer.checkoutTotal,
        currency: offer.currency,
        journey,
        passengers,
        phone,
        contactEmail,
        consent,
      });
      if (result.booking.checkoutUrl) {
        await openCheckout(result.booking.checkoutUrl, "flight-booking/" + result.booking.id);
        return;
      }
      if (["booked", "booking", "paid", "review"].includes(result.booking.status)) {
        window.location.hash = `flight-booking/${result.booking.id}`;
        window.dispatchEvent(new Event("hashchange"));
        return;
      }
      setError(result.booking.message || copy("Checkout could not be opened. Please try again.", "تعذر فتح صفحة الدفع. حاول مرة أخرى."));
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : copy("Checkout could not be opened. Please try again.", "تعذر فتح صفحة الدفع. حاول مرة أخرى."));
    } finally {
      setLoading(false);
    }
  }

  const input = "mt-1.5 block min-h-12 w-full min-w-0 max-w-full rounded-xl border border-white/25 bg-ink-800 p-3 text-base text-fg scheme-dark placeholder:text-fg-subtle focus:border-orange-300";
  const detailGrid = "grid grid-cols-[repeat(auto-fit,minmax(min(100%,14rem),1fr))] items-end gap-3 [&>label]:min-w-0";
  const total = offer ? new Intl.NumberFormat(undefined, {
    style: "currency", currency: offer.currency,
  }).format(Number(offer.checkoutTotal)) : "";
  const flightFare = offer ? new Intl.NumberFormat(undefined, {
    style: "currency", currency: offer.currency,
  }).format(Number(offer.price)) : "";
  const serviceFee = offer ? new Intl.NumberFormat(undefined, {
    style: "currency", currency: offer.currency,
  }).format(Number(offer.serviceFee)) : "";

  const agreement = (
    <label className="booking-agreement flex items-start gap-3 rounded-2xl border border-white/10 p-4 text-sm">
      <input className="mt-1 size-4 shrink-0 accent-orange-400" type="checkbox" form="flight-checkout-form" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
      <span>{copy("I confirm the traveller details and accept the fee and cancellation terms. I authorise Cross World to share traveller details with Duffel and the airline, and contact and payment details with Stripe.", "أؤكد صحة بيانات المسافرين وأوافق على الرسوم وشروط الإلغاء. أفوّض كروس وورلد بمشاركة بيانات المسافرين مع دافل وشركة الطيران وبيانات التواصل والدفع مع Stripe.")}</span>
    </label>
  );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      label={copy("Flight checkout", "الدفع مقابل الرحلة")}
      title={copy("Complete your booking", "أكمل حجزك")}
      className={`mx-auto w-full min-w-0 max-w-2xl ${accountEmail ? "flight-checkout-sheet" : ""}`}
      footer={offer && accountEmail ? (
        <>
        {wide && error && <p className="booking-error bg-red-400/10 text-red-200" role="alert">{error}</p>}
        <div className="booking-footer">
          {wide && (more ? <p>{copy("Enter each name as it appears on the travel document.", "أدخل اسم كل مسافر كما يظهر في وثيقة السفر.")}</p> : agreement)}
          {wide && index > 0 && <button type="button" className="previous-guest" disabled={loading} onClick={() => showTraveller(index - 1)}>{copy("Previous traveller", "المسافر السابق")}</button>}
          <Button block type="submit" form="flight-checkout-form" className="h-auto min-h-14 py-2 [overflow-wrap:anywhere]" loading={loading} disabled={(!more && !consent) || !offer.checkoutMode || passengers.length !== offer.passengers.length}>
            {more ? copy("Next traveller", "المسافر التالي") : <>{offer.checkoutMode === "live"
              ? copy("Pay now", "ادفع الآن")
              : copy("Test payment", "دفع تجريبي")} · <bdi>{total}</bdi></>}
          </Button>
        </div>
        </>
      ) : undefined}
    >
      {!offer ? null : !accountEmail ? (
        <div className="space-y-4 py-4">
          <p>{copy("Sign in before booking so we can save the confirmation in your trips.", "سجّل الدخول قبل الحجز حتى نحفظ التأكيد ضمن رحلاتك.")}</p>
          <Button block onClick={() => {
            if (onSignIn) onSignIn();
            else {
              window.location.hash = "account";
              window.dispatchEvent(new Event("hashchange"));
            }
          }}>
            {copy("Go to sign in", "الانتقال إلى تسجيل الدخول")}
          </Button>
        </div>
      ) : (
        <form ref={form} id="flight-checkout-form" className={wide ? "web-flight-form" : "min-w-0 space-y-5 pb-3"} onSubmit={submit}>
          {offer.checkoutMode === "test" && (
            <p className="booking-sandbox rounded-xl border border-amber-300/25 bg-amber-300/10 p-3 text-sm text-amber-100" role="status">
              {copy("Test booking · No charge or ticket will be issued.", "حجز تجريبي · لن يتم تحصيل أموال أو إصدار تذكرة.")}
            </p>
          )}
          <aside className={wide ? "booking-summary" : "space-y-4"}>
          <section className="flight-checkout-itinerary" aria-labelledby="checkout-itinerary-title">
            <div className="flight-checkout-section-heading">
              <div>
                <span>{copy("ITINERARY", "خط الرحلة")}</span>
                <h3 id="checkout-itinerary-title">{copy("Your flight", "رحلتك المختارة")}</h3>
              </div>
              <span className="flight-checkout-cabin">{t(cabinKey(journey.cabin))}</span>
            </div>
            {offer.slices.map((slice, index) => {
              const first = slice.segments[0];
              const last = slice.segments[slice.segments.length - 1];
              return (
                <div className="flight-checkout-route" key={`${slice.from}-${slice.to}-${index}`}>
                  <div className="flight-checkout-route-heading">
                    <strong><bdi>{slice.from} → {slice.to}</bdi></strong>
                    <span>{date(slice.date, { day: "numeric", month: "short", year: "numeric" })}</span>
                  </div>
                  <div className="flight-checkout-route-times">
                    <div><strong>{first?.departure.slice(11, 16) ?? "—"}</strong><span>{slice.from}</span></div>
                    <div className="flight-checkout-duration">
                      <span>{Math.floor(slice.duration / 60)}h {slice.duration % 60}m</span>
                      <Plane aria-hidden="true" size={14} />
                      <small>{slice.stops === 0 ? copy("Direct", "مباشر") : slice.stops === 1 ? copy("1 stop", "توقف واحد") : `${slice.stops} ${copy("stops", "توقفات")}`}</small>
                    </div>
                    <div>
                      <strong>{last?.arrival.slice(11, 16) ?? "—"}</strong><span>{slice.to}</span>
                      {last?.arrival && /^\d{4}-\d{2}-\d{2}T/.test(last.arrival) && last.arrival.slice(0, 10) !== slice.date && (
                        <small className="basis-full text-orange-200">{date(last.arrival.slice(0, 10), { day: "numeric", month: "short" })}</small>
                      )}
                    </div>
                  </div>
                  <div className="flight-checkout-carriers">
                    {slice.segments.map((segment, segmentIndex) => (
                      <span key={`${segment.number}-${segmentIndex}`}>{segment.airline}{segment.number ? ` · ${segment.number}` : ""}</span>
                    ))}
                  </div>
                </div>
              );
            })}
          </section>
          <div className="flight-checkout-price-card">
            <div className="flight-checkout-section-heading">
              <div>
                <span>{copy("PRICE BREAKDOWN", "تفاصيل السعر")}</span>
                <h3>{copy("Fare summary", "المبلغ المستحق")}</h3>
              </div>
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between gap-4"><span>{copy("Airline fare", "سعر شركة الطيران")}</span><span>{flightFare}</span></div>
              <div className="flex justify-between gap-4"><span>{copy("Cross World service fee", "رسوم خدمة كروس وورلد")}</span><span>{serviceFee}</span></div>
              <div className="flex justify-between gap-4 border-t border-white/10 pt-2 font-semibold"><span>{copy("Total to pay", "الإجمالي المستحق")}</span><span>{total}</span></div>
            </div>
            <p className="mt-1 text-xs text-fg-muted">
              {copy("We’ll recheck the fare and ask you to approve any change.", "سيتم تحديث السعر قبل الدفع. إذا تغير، سنطلب منك مراجعة المبلغ الجديد.")}
            </p>
          </div>
          <div className="flight-checkout-cancellation text-sm">
            <strong>{copy("Cancellation and refund terms", "شروط الإلغاء والاسترداد")}</strong>
            <p className="mt-1 text-fg-muted">
              {offer.refundBeforeDeparture === null
                ? copy("Refund terms unavailable. Ask the travel desk before paying.", "لم تقدم شركة الطيران شروط الاسترداد لهذا السعر. اسأل مكتب السفر قبل الدفع.")
                : offer.refundBeforeDeparture
                  ? copy("Refundable before departure", "تسمح شركة الطيران بالاسترداد قبل المغادرة")
                  : copy("Non-refundable for voluntary cancellations before departure.", "لا تسمح شروط شركة الطيران باسترداد اختياري قبل المغادرة")}
              {offer.refundBeforeDeparture && offer.refundPenaltyAmount && (
                <> · {copy("penalty", "رسوم الإلغاء")}: {new Intl.NumberFormat(undefined, { style: "currency", currency: offer.refundPenaltyCurrency || offer.currency }).format(Number(offer.refundPenaltyAmount))}</>
              )}
            </p>
            <p className="mt-2 text-xs text-fg-muted">{copy("Before cancelling, ask the travel desk to confirm the refund and service fee. Your statutory rights apply.", "تطبق شروط شركة الطيران. تغطي هذه المعلومات الإلغاء الاختياري قبل المغادرة فقط. تواصل مع مكتب السفر لتأكيد استرداد شركة الطيران وكيفية التعامل مع رسوم خدمة كروس وورلد قبل تقديم أي إلغاء. كما تسري قوانين حماية المستهلك المعمول بها.")}</p>
          </div>
          </aside>
          <div className={wide ? "booking-fields" : "space-y-4"}>
            <div className={wide ? "booking-contact" : "space-y-4"}>
          <label className="block text-sm">
            {copy("Contact email", "بريد التواصل للدفع")}
            <input className={input} type="email" autoComplete="email" required maxLength={150} value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />
          </label>
          <label className="block text-sm">
            {copy("Phone with country code", "رقم الهاتف مع رمز الدولة")}
            <input className={input} type="tel" autoComplete="tel" required placeholder="+44…" maxLength={16} pattern="\+[1-9][0-9]{6,14}" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
            </div>
          {offer.passengers.map((offered, number) => {
            if (wide && number !== index) return null;
            const person = passengers[number] || blankPassenger(offered.id, accountEmail);
            const label = number < journey.adults ? copy(`Adult ${number + 1}`, `بالغ ${number + 1}`)
              : number < journey.adults + journey.children ? copy(`Child ${number - journey.adults + 1}`, `طفل ${number - journey.adults + 1}`)
                : copy(`Infant ${number - journey.adults - journey.children + 1}`, `رضيع ${number - journey.adults - journey.children + 1}`);
            return (
              <fieldset key={offered.id} className="min-w-0 max-w-full space-y-3 rounded-2xl border border-white/10 p-4">
                <legend className="px-2 font-semibold">{wide && offer.passengers.length > 1 && <span aria-live="polite">{copy(`Traveller ${number + 1} of ${offer.passengers.length} · `, `المسافر ${number + 1} من ${offer.passengers.length} · `)}</span>}{label}{offered.age !== null ? ` · ${offered.age}` : ""}</legend>
                <div className="passenger-basics grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.25rem),1fr))] items-end gap-3 [&>label]:min-w-0">
                  <label className="text-sm">{copy("Title", "اللقب")}
                    <select className={input} required value={person.title} onChange={(e) => changePassenger(number, "title", e.target.value)}>
                      <option value="">{copy("Choose", "اختر")}</option><option value="mr">Mr</option><option value="mrs">Mrs</option><option value="ms">Ms</option><option value="miss">Miss</option>
                    </select>
                  </label>
                  <label className="text-sm">{copy("Gender", "الجنس")}
                    <select className={input} required value={person.gender} onChange={(e) => changePassenger(number, "gender", e.target.value)}>
                      <option value="">{copy("Choose", "اختر")}</option><option value="m">{copy("Male", "ذكر")}</option><option value="f">{copy("Female", "أنثى")}</option>
                    </select>
                  </label>
                </div>
                <div className={detailGrid}>
                  <label className="text-sm">{copy("First and middle names", "الاسم الأول والأوسط")}
                    <input className={input} autoComplete="given-name" required maxLength={50} value={person.givenName} onChange={(e) => changePassenger(number, "givenName", e.target.value)} />
                  </label>
                  <label className="text-sm">{copy("Family name", "اسم العائلة")}
                    <input className={input} autoComplete="family-name" required maxLength={50} value={person.familyName} onChange={(e) => changePassenger(number, "familyName", e.target.value)} />
                  </label>
                </div>
                <div className={detailGrid}>
                  <label className="text-sm">{copy("Date of birth", "تاريخ الميلاد")}
                    <input className={input} type="date" required max={journey.legs[0].date} value={person.birthDate} onChange={(e) => changePassenger(number, "birthDate", e.target.value)} />
                  </label>
                  <label className="text-sm">{copy("Traveller email", "بريد المسافر الإلكتروني")}
                    <input className={input} type="email" autoComplete="email" required maxLength={150} value={person.email} onChange={(e) => changePassenger(number, "email", e.target.value)} />
                  </label>
                </div>
                {offer.identityDocumentsRequired && (
                  <div className={`passport-fields ${detailGrid} border-t border-white/10 pt-3`}>
                    <label className="text-sm">{copy("Passport number", "رقم جواز السفر")}
                      <input className={input} required minLength={5} maxLength={20} pattern="[A-Za-z0-9]{5,20}" value={person.passportNumber} onChange={(e) => changePassenger(number, "passportNumber", e.target.value.toUpperCase())} />
                    </label>
                    <label className="text-sm">{copy("Passport expiry", "تاريخ انتهاء جواز السفر")}
                      <input className={input} type="date" required min={journey.legs[journey.legs.length - 1]?.date} value={person.passportExpiry} onChange={(e) => changePassenger(number, "passportExpiry", e.target.value)} />
                    </label>
                    <label className="text-sm">{copy("Issuing country (2 letters)", "بلد الإصدار (حرفان)")}
                      <input className={input} required minLength={2} maxLength={2} pattern="[A-Z]{2}" placeholder="UG" value={person.passportCountry} onChange={(e) => changePassenger(number, "passportCountry", e.target.value.toUpperCase())} />
                    </label>
                  </div>
                )}
              </fieldset>
            );
          })}
            {!wide && agreement}
          </div>
          {!wide && error && <p className="booking-error rounded-xl bg-red-400/10 p-3 text-sm text-red-200" role="alert">{error}</p>}
        </form>
      )}
    </Sheet>
  );
}
