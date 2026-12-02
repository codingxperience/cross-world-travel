import { useEffect, useState } from "react";
import { searchFlights } from "@/data/flights";
import type { Cabin, FlightQuery } from "@/data/types";
import { api } from "@/mobile/api";
import { useI18n, useLiveApp, useNav } from "@/state/store";
import { Screen, ScreenHeader } from "@/ui/Screen";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Misc";
import { FlightCheckout } from "./FlightCheckout";

export type Leg = { from: string; to: string; date: string };
export type Journey = {
  mode: "oneway" | "return" | "multi";
  legs: Leg[];
  cabin: Cabin;
  adults: number;
  children: number;
  infants: number;
  childAges: (number | null)[];
  infantAges: (number | null)[];
  stops: "any" | "direct" | "one";
  window: "any" | "morning" | "afternoon" | "evening";
};
type Option = {
  airline: string;
  number: string;
  departure: string;
  duration: number;
  stops: number;
  id?: string;
  price?: number;
};
export type LiveOffer = {
  id: string;
  price: string;
  serviceFee: string;
  checkoutTotal: string;
  currency: string;
  checkoutMode: "test" | "live" | null;
  checkoutUnavailableReason: "currency" | "payments" | "mode" | "passengers" | null;
  identityDocumentsRequired: boolean;
  refundBeforeDeparture: boolean | null;
  refundPenaltyAmount: string | null;
  refundPenaltyCurrency: string | null;
  passengers: { id: string; age: number | null; type: string }[];
  slices: {
    from: string;
    to: string;
    date: string;
    departure: string;
    duration: number;
    stops: number;
    segments: {
      from: string;
      to: string;
      airline: string;
      number: string;
      departure: string;
      arrival: string;
    }[];
  }[];
};
type SearchResponse = {
  provider: "duffel" | "published";
  mode?: "test" | "live";
  results?: Option[][];
  offers?: LiveOffer[];
};

export function JourneyResults({
  initial,
  edit,
  onBack,
  onEnquire,
  surfaceClassName,
}: {
  initial: Journey;
  edit: () => void;
  onBack?: () => void;
  surfaceClassName?: string;
  onEnquire?: (j: Journey) => void;
}) {
  const { L, t, duration, date, money } = useI18n(),
    live = useLiveApp(),
    { push } = useNav();
  const [query, setQuery] = useState(initial),
    [groups, setGroups] = useState<Option[][] | null>(null),
    [offers, setOffers] = useState<LiveOffer[] | null>(null),
    [provider, setProvider] = useState<SearchResponse["provider"] | null>(null),
    [providerMode, setProviderMode] = useState<SearchResponse["mode"]>(),
    [error, setError] = useState(false),
    [retry, setRetry] = useState(0);
  const [sort, setSort] = useState("departure");
  const [visibleOfferCount, setVisibleOfferCount] = useState(6);
  const [bookingOffer, setBookingOffer] = useState<LiveOffer | null>(null);
  const copy = (en: string, ar: string) => L({ en, ar });
  const hasDirectCheckout =
    live && provider === "duffel" && offers?.some((offer) => offer.checkoutMode !== null);
  const legacy = (leg: Leg): FlightQuery => ({
    tripType: query.mode === "return" ? "return" : "oneway",
    from: leg.from,
    to: leg.to,
    depart: leg.date,
    ret: query.mode === "return" ? query.legs[1].date : undefined,
    cabin: query.cabin,
    adults: query.adults,
    children: query.children,
    infants: query.infants,
  });
  useEffect(() => {
    let active = true;
    setError(false);
    if (live) {
      setGroups(null);
      setOffers(null);
      setProvider(null);
      setProviderMode(undefined);
      api<SearchResponse>("flight-search", query)
        .then((r) => {
          if (!active) return;
          setProvider(r.provider);
          setProviderMode(r.mode);
          setOffers(r.offers ?? []);
          setGroups(r.results ?? []);
        })
        .catch(() => {
          if (active) setError(true);
        });
    } else {
      setGroups(
        query.legs.map((leg) =>
          searchFlights({
            tripType: "oneway",
            from: leg.from,
            to: leg.to,
            depart: leg.date,
            cabin: query.cabin,
            adults: query.adults,
            children: query.children,
            infants: query.infants,
          })
            .filter((f) => {
              const hour = Number(f.dep.slice(0, 2));
              return (
                (query.stops === "any" || f.stops <= (query.stops === "direct" ? 0 : 1)) &&
                (query.window === "any" ||
                  (hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening") === query.window)
              );
            })
            .map((f) => ({
              id: f.id,
              airline: L(f.airline.name),
              price: f.price,
              number: f.number,
              departure: f.dep,
              duration: f.durationMin,
              stops: f.stops,
            })),
        ),
      );
    }
    return () => {
      active = false;
    };
  }, [query, live, retry, L]);
  useEffect(() => setVisibleOfferCount(6), [query, sort]);
  const sortedOffers = [...(offers ?? [])].sort((a, b) =>
    sort === "fastest"
      ? a.slices.reduce((minutes, slice) => minutes + slice.duration, 0) -
        b.slices.reduce((minutes, slice) => minutes + slice.duration, 0)
      : sort === "cheapest"
        ? Number(a.price) - Number(b.price)
        : (a.slices[0]?.departure ?? "").localeCompare(b.slices[0]?.departure ?? ""),
  );
  const visibleOffers = sortedOffers.slice(0, visibleOfferCount);
  const checkoutBlockReason = offers?.find(
    (offer) => offer.checkoutUnavailableReason,
  )?.checkoutUnavailableReason;
  return (
    <Screen
      label={t("flights.title")}
      header={<ScreenHeader title={t("flights.title")} onBack={onBack ?? edit} />}
      className="flight-results px-5 pt-4"
      surfaceClassName={surfaceClassName}
      bottomInset={35}
    >
      <h1 className="heading text-3xl">{copy("Flight options", "خيارات الرحلات")}</h1>
      <div className="flight-results-grid">
        <aside
          className="flight-results-filters"
          aria-label={copy("Flight filters", "تصفية الرحلات")}
        >
          <div className="grid grid-cols-2 gap-3">
            <label className="text-sm">
              {copy("Stops", "التوقفات")}
              <select
                className="mt-1 w-full rounded-xl bg-ink-800 p-2"
                value={query.stops}
                onChange={(e) => setQuery({ ...query, stops: e.target.value as Journey["stops"] })}
              >
                <option value="any">{copy("Any stops", "أي عدد")}</option>
                <option value="direct">{t("flights.directOnly")}</option>
                <option value="one">{copy("Up to one stop", "حتى توقف واحد")}</option>
              </select>
            </label>
            <label className="text-sm">
              {copy("Departure time", "وقت المغادرة")}
              <select
                className="mt-1 w-full rounded-xl bg-ink-800 p-2"
                value={query.window}
                onChange={(e) =>
                  setQuery({ ...query, window: e.target.value as Journey["window"] })
                }
              >
                <option value="any">{copy("Any time", "أي وقت")}</option>
                <option value="morning">00:00–11:59</option>
                <option value="afternoon">12:00–17:59</option>
                <option value="evening">18:00–23:59</option>
              </select>
            </label>
          </div>
          <label className="block text-sm">
            {copy("Sort by", "ترتيب حسب")}
            <select
              className="ms-2 rounded-xl bg-ink-800 p-2"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
            >
              <option value="departure">{copy("Departure time", "وقت المغادرة")}</option>
              <option value="fastest">{t("flights.sort.fastest")}</option>
              {(!live || provider === "duffel") && (
                <option value="cheapest">{t("flights.sort.cheapest")}</option>
              )}
            </select>
          </label>
        </aside>
        <div className="flight-results-list">
          {error ? (
            <div role="alert">
              {copy("The flight list could not be loaded.", "تعذر تحميل الرحلات.")}{" "}
              <button onClick={() => setRetry((n) => n + 1)}>
                {copy("Retry", "إعادة المحاولة")}
              </button>
            </div>
          ) : live && provider === "duffel" ? (
            <>
              {providerMode === "test" && (
                <div
                  className="mb-4 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4"
                  role="status"
                >
                  <strong>{copy("Duffel test offers", "عروض Duffel التجريبية")}</strong>
                  <p className="mt-1 text-sm">
                    {copy(
                      "Sandbox only: checkout and airline orders are simulated. No real money or tickets.",
                      "بيئة تجريبية فقط: الدفع وحجوزات الطيران محاكاة. لا أموال أو تذاكر حقيقية.",
                    )}
                  </p>
                </div>
              )}
              {offers?.length ? (
                <>
                  {!hasDirectCheckout && checkoutBlockReason && (
                    <div className="flight-checkout-notice" role="status">
                      <strong>
                        {copy("Online booking isn’t available yet", "الحجز الإلكتروني غير متاح بعد")}
                      </strong>
                      <p>
                        {checkoutBlockReason === "currency"
                          ? copy(
                              `Online payment is not available for ${offers.find((offer) => offer.checkoutUnavailableReason === "currency")?.currency ?? "this"} fares yet. Contact support for help with this itinerary.`,
                              "الدفع الإلكتروني غير متاح لهذه العملة بعد. تواصل مع الدعم للمساعدة في هذا المسار.",
                            )
                          : checkoutBlockReason === "payments"
                            ? copy(
                                "Online payment is temporarily unavailable. Please try again later or contact support.",
                                "الدفع الإلكتروني غير متاح مؤقتًا. حاول مرة أخرى لاحقًا أو تواصل مع الدعم.",
                              )
                            : checkoutBlockReason === "mode"
                              ? copy(
                                  "This fare can’t be booked online right now. Please contact support for help.",
                                  "لا يمكن حجز هذا السعر عبر الإنترنت الآن. تواصل مع الدعم للمساعدة.",
                                )
                              : copy(
                                  "This fare does not match the selected travellers. Edit your search and try again.",
                                  "هذا السعر لا يتوافق مع المسافرين المحددين. عدّل البحث وحاول مرة أخرى.",
                                )}
                      </p>
                    </div>
                  )}
                  <p className="flight-results-count" aria-live="polite">
                    {copy("Showing", "عرض")} {visibleOffers.length} {copy("of", "من")}{" "}
                    {offers.length} {copy("flights", "رحلات")}
                  </p>
                  {visibleOffers.map((offer) => (
                    <Card key={offer.id} className="flight-offer-card p-4">
                      <div className="flight-offer-header">
                        <div className="flight-offer-price-block">
                          <strong className="flight-offer-price">
                            {new Intl.NumberFormat(undefined, {
                              style: "currency",
                              currency: offer.currency,
                            }).format(Number(offer.checkoutMode ? offer.checkoutTotal : offer.price))}
                          </strong>
                          <span className="flight-offer-total">
                            {copy(
                              offer.checkoutMode
                                ? "Total for all travellers · service fee included"
                                : "Total for all travellers · fare may change",
                              offer.checkoutMode
                                ? "الإجمالي لجميع المسافرين · يشمل رسوم الخدمة"
                                : "الإجمالي لجميع المسافرين · قد يتغير السعر",
                            )}
                          </span>
                        </div>
                        {offer.checkoutMode ? (
                          <Button size="md" onClick={() => setBookingOffer(offer)}>
                            {offer.checkoutMode === "test"
                              ? copy("Continue to test checkout", "المتابعة إلى الدفع التجريبي")
                              : copy("Book this flight", "احجز هذه الرحلة")}
                          </Button>
                        ) : (
                          <span className="flight-offer-unavailable">
                            {copy("Online booking unavailable", "الحجز الإلكتروني غير متاح")}
                          </span>
                        )}
                      </div>
                      <p className="flight-offer-refund-badge">
                        {offer.refundBeforeDeparture === null
                          ? copy("Refund rules not provided", "شروط الاسترداد غير متوفرة")
                          : offer.refundBeforeDeparture
                            ? copy("Refundable before departure", "قابل للاسترداد قبل المغادرة")
                            : copy(
                                "Non-refundable before departure",
                                "غير قابل للاسترداد قبل المغادرة",
                              )}
                      </p>
                      <div className="flight-offer-summary">
                        {offer.slices.map((slice, index) => {
                          const first = slice.segments[0];
                          const last = slice.segments[slice.segments.length - 1];
                          return (
                            <div
                              key={`${slice.from}-${slice.to}-${index}`}
                              className="flight-offer-summary-leg"
                            >
                              <div className="flight-offer-summary-route">
                                <strong>
                                  <bdi>
                                    {slice.from} → {slice.to}
                                  </bdi>
                                </strong>
                                <span>{date(slice.date, { day: "numeric", month: "short" })}</span>
                              </div>
                              <strong className="flight-offer-summary-time">
                                {first?.departure.slice(11, 16) ?? "—"} →{" "}
                                {last?.arrival.slice(11, 16) ?? "—"}
                              </strong>
                              <span className="flight-offer-summary-meta">
                                {duration(slice.duration)} ·{" "}
                                {slice.stops === 0
                                  ? t("common.direct")
                                  : `${slice.stops} ${copy("stops", "توقفات")}`}
                                {first?.airline ? ` · ${first.airline}` : ""}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                      <details className="flight-offer-details">
                        <summary>
                          {copy("Flight details and fare conditions", "تفاصيل الرحلة وشروط السعر")}
                        </summary>
                        <p className="mb-2 text-xs text-fg-muted">
                          {offer.refundBeforeDeparture === null
                            ? copy(
                                "The airline did not provide refund conditions for this fare. Review the airline’s rules before booking.",
                                "لم تقدم شركة الطيران شروط الاسترداد لهذا السعر. راجع شروط شركة الطيران قبل الحجز.",
                              )
                            : offer.refundBeforeDeparture
                              ? copy(
                                  "Refunds allowed before departure",
                                  "الاسترداد مسموح قبل المغادرة",
                                )
                              : copy(
                                  "No voluntary refund before departure per airline conditions",
                                  "لا يوجد استرداد اختياري قبل المغادرة وفق شروط شركة الطيران",
                                )}
                          {offer.refundBeforeDeparture && offer.refundPenaltyAmount && (
                            <>
                              {" "}
                              · {copy("penalty", "رسوم الإلغاء")}:{" "}
                              {new Intl.NumberFormat(undefined, {
                                style: "currency",
                                currency: offer.refundPenaltyCurrency || offer.currency,
                              }).format(Number(offer.refundPenaltyAmount))}
                            </>
                          )}
                        </p>
                        {offer.slices.map((slice, index) => (
                          <div
                            key={`${slice.from}-${slice.to}-${index}`}
                            className="border-t border-white/10 py-3"
                          >
                            <h3 className="font-semibold">
                              <bdi>
                                {slice.from} → {slice.to}
                              </bdi>{" "}
                              · {date(slice.date, { day: "numeric", month: "short" })}
                            </h3>
                            <p className="mt-1 text-xs text-fg-muted">
                              {duration(slice.duration)} ·{" "}
                              {slice.stops === 0
                                ? t("common.direct")
                                : `${slice.stops} ${copy("stops", "توقفات")}`}
                            </p>
                            {slice.segments.map((segment, segmentIndex) => (
                              <p
                                key={`${segment.number}-${segmentIndex}`}
                                className="mt-1 text-sm text-fg-muted"
                              >
                                {segment.airline}
                                {segment.number ? ` · ${segment.number}` : ""}
                                {" · "}
                                {segment.departure.slice(11, 16)} → {segment.arrival.slice(11, 16)}
                                {segmentIndex < slice.segments.length - 1 && (
                                  <span className="block text-xs">
                                    {copy("Connection", "توقف")}: {segment.to}
                                  </span>
                                )}
                              </p>
                            ))}
                          </div>
                        ))}
                      </details>
                    </Card>
                  ))}
                  {visibleOfferCount < offers.length && (
                    <Button
                      block
                      variant="secondary"
                      onClick={() => setVisibleOfferCount((count) => count + 6)}
                    >
                      {copy(
                        `Show ${Math.min(6, offers.length - visibleOfferCount)} more flights`,
                        `عرض ${Math.min(6, offers.length - visibleOfferCount)} رحلات أخرى`,
                      )}
                    </Button>
                  )}
                </>
              ) : (
                <p className="my-3 text-sm text-fg-muted">
                  {copy(
                    "No Duffel offers matched this search.",
                    "لم يتم العثور على عروض Duffel لهذا البحث.",
                  )}
                </p>
              )}
            </>
          ) : !groups ? (
            <p role="status">{copy("Searching…", "جارٍ البحث…")}</p>
          ) : (
            query.legs.map((leg, i) => (
              <section key={i}>
                <h3 className="font-semibold">
                  <bdi>
                    {leg.from} → {leg.to}
                  </bdi>{" "}
                  · {date(leg.date, { day: "numeric", month: "short" })}
                </h3>
                {groups[i]?.length ? (
                  [...groups[i]]
                    .sort((a, b) =>
                      sort === "fastest"
                        ? a.duration - b.duration
                        : sort === "cheapest"
                          ? (a.price ?? 0) - (b.price ?? 0)
                          : a.departure.localeCompare(b.departure),
                    )
                    .map((f, n) => (
                      <Card key={n} className="my-2 p-4">
                        <strong>
                          {f.airline} · {f.number}
                        </strong>
                        <p>
                          {f.departure.slice(0, 5)} · {duration(f.duration)} ·{" "}
                          {f.stops === 0
                            ? t("common.direct")
                            : String(f.stops) + " " + copy("stops", "توقفات")}
                        </p>
                        {f.price !== undefined && <p>{money(f.price)}</p>}
                        {!live && i === 0 && query.mode !== "multi" && f.id && (
                          <button
                            className="mt-2 text-orange-300"
                            onClick={() =>
                              push({ name: "flightDetails", query: legacy(leg), flightId: f.id! })
                            }
                          >
                            {copy("View fares", "عرض الأسعار")}
                          </button>
                        )}
                      </Card>
                    ))
                ) : (
                  <p className="my-2 text-sm text-fg-muted">
                    {copy(
                      "No published flights match this search.",
                      "لا توجد رحلات منشورة تطابق بحثك.",
                    )}
                  </p>
                )}
              </section>
            ))
          )}
          {onEnquire && (!live || (provider !== "duffel" && provider !== null)) && (
            <Button block onClick={() => onEnquire(query)}>
              {copy("Request flight quote", "طلب عرض طيران")}
            </Button>
          )}
          <Button block variant="secondary" onClick={edit}>
            {t("flights.edit")}
          </Button>
        </div>
        <FlightCheckout
          open={bookingOffer !== null}
          offer={bookingOffer}
          journey={query}
          onClose={() => setBookingOffer(null)}
        />
      </div>
    </Screen>
  );
}
