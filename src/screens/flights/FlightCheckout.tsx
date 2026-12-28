import { openCheckout } from "@/mobile/checkout";
import { useEffect, useState, type FormEvent } from "react";
import { Plane } from "lucide-react";
import { ApiError, api, loadSession } from "@/mobile/api";
import { CheckoutMethods } from "@/mobile/CheckoutMethods";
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
  const { L, t } = useI18n();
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
    setClientId(newClientId());
  }, [offer?.id]);

  function changePassenger(index: number, field: keyof Passenger, value: string) {
    setPassengers((current) => current.map((passenger, i) =>
      i === index ? { ...passenger, [field]: value } : passenger,
    ));
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!offer || !offer.checkoutMode || !accountEmail) return;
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

  return (
    <Sheet
      open={open}
      onClose={onClose}
      label={copy("Flight checkout", "الدفع مقابل الرحلة")}
      title={copy("Complete your booking", "أكمل حجزك")}
      className="mx-auto w-full min-w-0 max-w-2xl flight-checkout-sheet"
      footer={offer && accountEmail ? (
        <Button block className="h-auto min-h-14 py-2 [overflow-wrap:anywhere]" loading={loading} disabled={!consent} onClick={() => document.querySelector<HTMLFormElement>("#flight-checkout-form")?.requestSubmit()}>
          {offer.checkoutMode === "live"
            ? copy("Pay now", "ادفع الآن")
            : copy("Complete test booking", "إكمال الحجز التجريبي")} · {total}
        </Button>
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
        <form id="flight-checkout-form" className="min-w-0 space-y-5 pb-3" onSubmit={submit}>
          {offer.checkoutMode === "test" && (
            <div className="rounded-2xl border border-amber-300/30 bg-amber-300/10 p-3 text-sm" role="status">
              <strong>{copy("Test checkout", "دفع تجريبي")}</strong>
              <p className="mt-1">{copy("This is a sandbox booking. No real money will be collected and no real ticket will be issued.", "هذا حجز تجريبي. لن يتم تحصيل أموال حقيقية ولن تصدر تذكرة حقيقية.")}</p>
            </div>
          )}
          <section className="flight-checkout-itinerary" aria-labelledby="checkout-itinerary-title">
            <div className="flight-checkout-section-heading">
              <div>
                <span>{copy("ITINERARY", "خط الرحلة")}</span>
                <h3 id="checkout-itinerary-title">{copy("Your selected flight", "رحلتك المختارة")}</h3>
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
                    <span>{new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" }).format(new Date(`${slice.date}T12:00:00`))}</span>
                  </div>
                  <div className="flight-checkout-route-times">
                    <div><strong>{first?.departure.slice(11, 16) ?? "—"}</strong><span>{slice.from}</span></div>
                    <div className="flight-checkout-duration">
                      <span>{Math.floor(slice.duration / 60)}h {slice.duration % 60}m</span>
                      <Plane aria-hidden="true" size={14} />
                      <small>{slice.stops === 0 ? copy("Direct", "مباشر") : `${slice.stops} ${copy("stops", "توقفات")}`}</small>
                    </div>
                    <div><strong>{last?.arrival.slice(11, 16) ?? "—"}</strong><span>{slice.to}</span></div>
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
                <h3>{copy("Amount due", "المبلغ المستحق")}</h3>
              </div>
            </div>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between gap-4"><span>{copy("Airline fare", "سعر شركة الطيران")}</span><span>{flightFare}</span></div>
              <div className="flex justify-between gap-4"><span>{copy("Cross World service fee", "رسوم خدمة كروس وورلد")}</span><span>{serviceFee}</span></div>
              <div className="flex justify-between gap-4 border-t border-white/10 pt-2 font-semibold"><span>{copy("Total to pay", "الإجمالي المستحق")}</span><span>{total}</span></div>
            </div>
            <p className="mt-1 text-xs text-fg-muted">
              {copy("The fare will be refreshed before checkout. If it changes, you’ll be asked to review the new amount.", "سيتم تحديث السعر قبل الدفع. إذا تغير، سنطلب منك مراجعة المبلغ الجديد.")}
            </p>
            {offer.checkoutMode === "live" && (
              <p className="flight-checkout-payment-note">
                {copy("You’ll continue to Stripe to complete payment securely.", "ستنتقل إلى Stripe لإكمال الدفع بأمان.")}
              </p>
            )}
          </div>
          <div className="flight-checkout-cancellation text-sm">
            <strong>{copy("Cancellation and refund terms", "شروط الإلغاء والاسترداد")}</strong>
            <p className="mt-1 text-fg-muted">
              {offer.refundBeforeDeparture === null
                ? copy("The airline has not supplied refund conditions for this fare. Ask the travel desk before paying.", "لم تقدم شركة الطيران شروط الاسترداد لهذا السعر. اسأل مكتب السفر قبل الدفع.")
                : offer.refundBeforeDeparture
                  ? copy("The airline allows a refund before departure", "تسمح شركة الطيران بالاسترداد قبل المغادرة")
                  : copy("The airline conditions show no voluntary refund before departure", "لا تسمح شروط شركة الطيران باسترداد اختياري قبل المغادرة")}
              {offer.refundBeforeDeparture && offer.refundPenaltyAmount && (
                <> · {copy("penalty", "رسوم الإلغاء")}: {new Intl.NumberFormat(undefined, { style: "currency", currency: offer.refundPenaltyCurrency || offer.currency }).format(Number(offer.refundPenaltyAmount))}</>
              )}
            </p>
            <p className="mt-2 text-xs text-fg-muted">{copy("Airline rules apply. This information covers voluntary cancellation before departure only. Contact the travel desk to confirm the airline refund and how the Cross World service fee is handled before any cancellation is submitted. Applicable consumer laws also apply.", "تطبق شروط شركة الطيران. تغطي هذه المعلومات الإلغاء الاختياري قبل المغادرة فقط. تواصل مع مكتب السفر لتأكيد استرداد شركة الطيران وكيفية التعامل مع رسوم خدمة كروس وورلد قبل تقديم أي إلغاء. كما تسري قوانين حماية المستهلك المعمول بها.")}</p>
          </div>
          <label className="block text-sm">
            {copy("Checkout contact email", "بريد التواصل للدفع")}
            <input className={input} type="email" autoComplete="email" required maxLength={150} value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} />
          </label>
          <label className="block text-sm">
            {copy("Contact phone with country code", "رقم الهاتف مع رمز الدولة")}
            <input className={input} type="tel" autoComplete="tel" required placeholder="+256…" maxLength={16} pattern="\+[1-9][0-9]{6,14}" value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          {offer.passengers.map((offered, index) => {
            const person = passengers[index] || blankPassenger(offered.id, accountEmail);
            const label = index < journey.adults ? copy(`Adult ${index + 1}`, `بالغ ${index + 1}`)
              : index < journey.adults + journey.children ? copy(`Child ${index - journey.adults + 1}`, `طفل ${index - journey.adults + 1}`)
                : copy(`Infant ${index - journey.adults - journey.children + 1}`, `رضيع ${index - journey.adults - journey.children + 1}`);
            return (
              <fieldset key={offered.id} className="min-w-0 max-w-full space-y-3 rounded-2xl border border-white/10 p-4">
                <legend className="px-2 font-semibold">{label}{offered.age !== null ? ` · ${offered.age}` : ""}</legend>
                <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.25rem),1fr))] items-end gap-3 [&>label]:min-w-0">
                  <label className="text-sm">{copy("Title", "اللقب")}
                    <select className={input} required value={person.title} onChange={(e) => changePassenger(index, "title", e.target.value)}>
                      <option value="">{copy("Choose", "اختر")}</option><option value="mr">Mr</option><option value="mrs">Mrs</option><option value="ms">Ms</option><option value="miss">Miss</option>
                    </select>
                  </label>
                  <label className="text-sm">{copy("Gender", "الجنس")}
                    <select className={input} required value={person.gender} onChange={(e) => changePassenger(index, "gender", e.target.value)}>
                      <option value="">{copy("Choose", "اختر")}</option><option value="m">{copy("Male", "ذكر")}</option><option value="f">{copy("Female", "أنثى")}</option>
                    </select>
                  </label>
                </div>
                <div className={detailGrid}>
                  <label className="text-sm">{copy("First and middle names", "الاسم الأول والأوسط")}
                    <input className={input} autoComplete="given-name" required maxLength={50} value={person.givenName} onChange={(e) => changePassenger(index, "givenName", e.target.value)} />
                  </label>
                  <label className="text-sm">{copy("Family name", "اسم العائلة")}
                    <input className={input} autoComplete="family-name" required maxLength={50} value={person.familyName} onChange={(e) => changePassenger(index, "familyName", e.target.value)} />
                  </label>
                </div>
                <div className={detailGrid}>
                  <label className="text-sm">{copy("Date of birth", "تاريخ الميلاد")}
                    <input className={input} type="date" required max={journey.legs[0].date} value={person.birthDate} onChange={(e) => changePassenger(index, "birthDate", e.target.value)} />
                  </label>
                  <label className="text-sm">{copy("Traveller email", "بريد المسافر الإلكتروني")}
                    <input className={input} type="email" autoComplete="email" required maxLength={150} value={person.email} onChange={(e) => changePassenger(index, "email", e.target.value)} />
                  </label>
                </div>
                {offer.identityDocumentsRequired && (
                  <div className={`${detailGrid} border-t border-white/10 pt-3`}>
                    <label className="text-sm">{copy("Passport number", "رقم جواز السفر")}
                      <input className={input} required minLength={5} maxLength={20} pattern="[A-Za-z0-9]{5,20}" value={person.passportNumber} onChange={(e) => changePassenger(index, "passportNumber", e.target.value.toUpperCase())} />
                    </label>
                    <label className="text-sm">{copy("Passport expiry", "تاريخ انتهاء جواز السفر")}
                      <input className={input} type="date" required min={journey.legs[journey.legs.length - 1]?.date} value={person.passportExpiry} onChange={(e) => changePassenger(index, "passportExpiry", e.target.value)} />
                    </label>
                    <label className="text-sm">{copy("Issuing country (2 letters)", "بلد الإصدار (حرفان)")}
                      <input className={input} required minLength={2} maxLength={2} pattern="[A-Z]{2}" placeholder="UG" value={person.passportCountry} onChange={(e) => changePassenger(index, "passportCountry", e.target.value.toUpperCase())} />
                    </label>
                  </div>
                )}
              </fieldset>
            );
          })}
          <CheckoutMethods />
          <label className="flex items-start gap-3 rounded-2xl border border-white/10 p-4 text-sm">
            <input className="mt-1 size-4 accent-orange-400" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required />
            <span>{copy("I confirm these traveller details are correct and allow Cross World Travel to share passenger details with Duffel and the airline for booking, and my contact email and payment information with Stripe for checkout. I have reviewed the service-fee and airline cancellation information shown above.", "أؤكد صحة بيانات المسافرين وأسمح لكروس وورلد ترافل بمشاركة بيانات المسافرين مع Duffel وشركة الطيران للحجز وبريدي الإلكتروني ومعلومات الدفع مع Stripe لتحصيل الدفعة. وقد راجعت معلومات رسوم الخدمة وإلغاء شركة الطيران الموضحة أعلاه.")}</span>
          </label>
          {error && <p className="rounded-xl bg-red-400/10 p-3 text-sm text-red-200" role="alert">{error}</p>}
        </form>
      )}
    </Sheet>
  );
}
