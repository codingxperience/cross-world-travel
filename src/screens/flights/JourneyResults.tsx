import { useEffect, useRef, useState } from "react";
import { Plane } from "lucide-react";
import { searchFlights } from "@/data/flights";
import type { Cabin, FlightQuery } from "@/data/types";
import { api } from "@/mobile/api";
import { useAppState, useI18n, useLiveApp, useNav } from "@/state/store";
import { Screen, ScreenHeader } from "@/ui/Screen";
import { Button } from "@/ui/Button";
import { Card } from "@/ui/Misc";
import { FlightCheckout } from "./FlightCheckout";
import { useWideWeb } from "@/mobile/webLayout";
import { cabinKey } from "./parts";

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
  expiresAt?: string;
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
      airlineCode?: string;
      airlineLogo?: string;
      number: string;
      departure: string;
      arrival: string;
    }[];
  }[];
};

type FlightSort = "best" | "cheapest" | "fastest";
type SavedFlightView = {
  query: Journey;
  sort: FlightSort;
  airlineFilters: string[];
  maxPrice: number | null;
  arrivalWindow: Journey["window"];
  visibleOfferCount: number;
};
const flightViewKey = (query: Journey) => `crossworld.flight-view.v1.${encodeURIComponent(JSON.stringify(query))}`;
const flightBookingReturnKey = "crossworld.flight-booking-return.v1";
function readSavedFlightView(key: string): SavedFlightView | null {
  try {
    const saved = JSON.parse(sessionStorage.getItem(key) || "null");
    if (!saved || saved.expiresAt <= Date.now() || !saved.view) return null;
    const view = saved.view;
    if (!view.query || !Array.isArray(view.query.legs)) return null;
    return {
      query: view.query,
      sort: ["best", "cheapest", "fastest"].includes(view.sort) ? view.sort : "best",
      airlineFilters: Array.isArray(view.airlineFilters) ? view.airlineFilters.filter((code: unknown) => typeof code === "string") : [],
      maxPrice: typeof view.maxPrice === "number" && Number.isFinite(view.maxPrice) ? view.maxPrice : null,
      arrivalWindow: ["any", "morning", "afternoon", "evening"].includes(view.arrivalWindow) ? view.arrivalWindow : "any",
      visibleOfferCount: Number.isFinite(view.visibleOfferCount) ? Math.max(6, Math.min(60, view.visibleOfferCount)) : 6,
    };
  } catch {
    return null;
  }
}

function sortPublishedOptions(options: Option[], sort: FlightSort) {
  const prices = options.map((option) => option.price).filter((price): price is number => Number.isFinite(price));
  const minMax = (value: number, min: number, max: number) => max === min ? 0 : (value - min) / (max - min);
  const priceRange = prices.length ? [Math.min(...prices), Math.max(...prices)] : [0, 0];
  const durationRange = [Math.min(...options.map((option) => option.duration)), Math.max(...options.map((option) => option.duration))];
  const stopsRange = [Math.min(...options.map((option) => option.stops)), Math.max(...options.map((option) => option.stops))];
  const score = (option: Option) =>
    (option.price === undefined ? 0.5 : minMax(option.price, priceRange[0], priceRange[1])) * 0.5 +
    minMax(option.duration, durationRange[0], durationRange[1]) * 0.35 +
    minMax(option.stops, stopsRange[0], stopsRange[1]) * 0.15;
  return [...options].sort((a, b) =>
    sort === "fastest" ? a.duration - b.duration || (a.price ?? 0) - (b.price ?? 0)
      : sort === "cheapest" ? (a.price ?? Number.POSITIVE_INFINITY) - (b.price ?? Number.POSITIVE_INFINITY) || a.duration - b.duration
        : score(a) - score(b) || (a.price ?? Number.POSITIVE_INFINITY) - (b.price ?? Number.POSITIVE_INFINITY) || a.duration - b.duration || a.departure.localeCompare(b.departure),
  );
}

const offerTotal = (offer: LiveOffer) =>
  Number(offer.checkoutMode ? offer.checkoutTotal : offer.price);
const offerDuration = (offer: LiveOffer) =>
  offer.slices.reduce((total, slice) => total + slice.duration, 0);
const offerStops = (offer: LiveOffer) =>
  offer.slices.reduce((total, slice) => total + slice.stops, 0);
const formatFlightTime = (value?: string) => value?.slice(11, 16) ?? "—";
const airlineLogo = (segment: LiveOffer["slices"][number]["segments"][number]) => {
  const code = segment.airlineCode?.trim().toUpperCase();
  const fallback = code
    ? `https://assets.duffel.com/img/airlines/for-light-background/full-color-logo/${encodeURIComponent(code)}.svg`
    : "";
  const provided = segment.airlineLogo?.startsWith("https://assets.duffel.com/")
    ? segment.airlineLogo
    : "";
  return {
    src: provided || fallback,
    fallback: provided && fallback && provided !== fallback ? fallback : "",
  };
};
type AirlineSegment = LiveOffer["slices"][number]["segments"][number];
function AirlineMark({ segment }: { segment?: AirlineSegment }) {
  if (!segment) return <span>✈</span>;
  const logo = airlineLogo(segment);
  const code = segment.airlineCode || segment.number.match(/^[A-Z0-9]{2,3}/i)?.[0] || "✈";
  return <>
    {logo.src && (
      <img src={logo.src} data-fallback-src={logo.fallback} alt="" loading="lazy"
        referrerPolicy="no-referrer" onError={(event) => {
          const fallback = event.currentTarget.dataset.fallbackSrc;
          if (fallback && event.currentTarget.src !== fallback) {
            event.currentTarget.src = fallback;
            event.currentTarget.dataset.fallbackSrc = "";
          } else {
            event.currentTarget.hidden = true;
          }
        }} />
    )}
    <span>{code}</span>
  </>;
}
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
  onSignIn,
  surfaceClassName,
}: {
  initial: Journey;
  edit: () => void;
  onBack?: () => void;
  surfaceClassName?: string;
  onEnquire?: (j: Journey) => void;
  onSignIn?: () => void;
}) {
  const { currency: preferredCurrency } = useAppState();
  const [gbpPerUsd, setGbpPerUsd] = useState<number | null>(null);
  const wide = useWideWeb();
  const { L, t, duration, date, money } = useI18n(),
    live = useLiveApp(),
    { push } = useNav();
  const viewKey = flightViewKey(initial);
  const [savedView] = useState(() => readSavedFlightView(viewKey));
  const [query, setQuery] = useState(() => savedView?.query ?? initial),
    [groups, setGroups] = useState<Option[][] | null>(null),
    [offers, setOffers] = useState<LiveOffer[] | null>(null),
    [provider, setProvider] = useState<SearchResponse["provider"] | null>(null),
    [providerMode, setProviderMode] = useState<SearchResponse["mode"]>(),
    [error, setError] = useState(false),
    [retry, setRetry] = useState(0);
  const [sort, setSort] = useState<FlightSort>(() => savedView?.sort ?? "best");
  const [visibleOfferCount, setVisibleOfferCount] = useState(() => savedView?.visibleOfferCount ?? 6);
  const [bookingOffer, setBookingOffer] = useState<LiveOffer | null>(null);
  const [airlineFilters, setAirlineFilters] = useState<string[]>(() => savedView?.airlineFilters ?? []);
  const [maxPrice, setMaxPrice] = useState<number | null>(() => savedView?.maxPrice ?? null);
  const [arrivalWindow, setArrivalWindow] = useState<Journey["window"]>(() => savedView?.arrivalWindow ?? "any");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const skipInitialVisibleReset = useRef(true);
  const restorePendingBooking = (response: SearchResponse) => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(flightBookingReturnKey) || "null");
      if (!saved || saved.expiresAt <= Date.now()) {
        if (saved) sessionStorage.removeItem(flightBookingReturnKey);
        return;
      }
      if (saved.queryKey !== viewKey) return;
      const selected = response.offers?.find((offer) => offer.id === saved.offerId);
      if (selected) setBookingOffer(selected);
      sessionStorage.removeItem(flightBookingReturnKey);
    } catch {
      sessionStorage.removeItem(flightBookingReturnKey);
    }
  };
  const copy = (en: string, ar: string) => L({ en, ar });
  const displayTotal = (offer: LiveOffer) => {
    const amount = offerTotal(offer);
    if (offer.currency === preferredCurrency) return amount;
    if (!gbpPerUsd) return amount;
    if (offer.currency === 'USD' && preferredCurrency === 'GBP') return amount * gbpPerUsd;
    if (offer.currency === 'GBP' && preferredCurrency === 'USD') return amount / gbpPerUsd;
    return amount;
  };
  const displayCurrency = (source: string) => gbpPerUsd && ((source === 'USD' && preferredCurrency === 'GBP') || (source === 'GBP' && preferredCurrency === 'USD')) ? preferredCurrency : source;
  const priceLabel = (offer: LiveOffer, amount = offerTotal(offer)) => new Intl.NumberFormat(undefined, { style: 'currency', currency: displayCurrency(offer.currency) }).format(displayTotal(offer) * amount / offerTotal(offer));
  const conversionNote = (offer: LiveOffer) => displayCurrency(offer.currency) !== offer.currency
    ? copy('Indicative. Pay ' + new Intl.NumberFormat(undefined, { style: 'currency', currency: offer.currency }).format(offerTotal(offer)) + ' at checkout.', 'السعر تقريبي. ستدفع ' + new Intl.NumberFormat(undefined, { style: 'currency', currency: offer.currency }).format(offerTotal(offer)) + ' عند الدفع.')
    : '';
  useEffect(() => {
    if (!live || (preferredCurrency !== 'GBP' && preferredCurrency !== 'USD')) return;
    let active = true;
    api<{ gbpPerUsd: number | null }>('flight-display-rate').then(result => { if (active) setGbpPerUsd(typeof result.gbpPerUsd === 'number' && Number.isFinite(result.gbpPerUsd) ? result.gbpPerUsd : null); }).catch(() => { if (active) setGbpPerUsd(null); });
    return () => { active = false; };
  }, [live, preferredCurrency]);
  const travellerSummary = [
    `${query.adults} ${copy(query.adults === 1 ? "adult" : "adults", "بالغ")}`,
    ...(query.children ? [`${query.children} ${copy(query.children === 1 ? "child" : "children", "أطفال")}`] : []),
    ...(query.infants ? [`${query.infants} ${copy(query.infants === 1 ? "infant" : "infants", "رضع")}`] : []),
  ].join(" · ");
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
      const key = 'crossworld.flight-results.v1.' + encodeURIComponent(JSON.stringify(query));
      try {
        const cached = JSON.parse(sessionStorage.getItem(key) || 'null');
        if (cached && typeof cached.expires === 'number' && cached.expires > Date.now() && cached.response) {
          setProvider(cached.response.provider); setProviderMode(cached.response.mode);
          setOffers(cached.response.offers ?? []); setGroups(cached.response.results ?? []);
          restorePendingBooking(cached.response);
          return () => { active = false; };
        }
      } catch { sessionStorage.removeItem(key); }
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
          restorePendingBooking(r);
          const expiries = (r.offers ?? []).map(offer => Date.parse(offer.expiresAt || '')).filter(value => Number.isFinite(value) && value > Date.now());
          const expires = Math.min(Date.now() + 5 * 60 * 1000, ...(expiries.length ? expiries : [Date.now() + 5 * 60 * 1000]));
          try { sessionStorage.setItem(key, JSON.stringify({ expires, response: r })); } catch { /* Cache is optional when storage is unavailable. */ }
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
  useEffect(() => {
    try {
      sessionStorage.setItem(viewKey, JSON.stringify({
        expiresAt: Date.now() + 2 * 60 * 60 * 1000,
        view: { query, sort, airlineFilters, maxPrice, arrivalWindow, visibleOfferCount },
      }));
    } catch { /* Search view restoration is optional when storage is unavailable. */ }
  }, [viewKey, query, sort, airlineFilters, maxPrice, arrivalWindow, visibleOfferCount]);
  useEffect(() => {
    if (skipInitialVisibleReset.current) {
      skipInitialVisibleReset.current = false;
      return;
    }
    setVisibleOfferCount(6);
  }, [query, sort, airlineFilters, maxPrice, arrivalWindow]);
  const allOffers = offers ?? [];
  const availablePrices = allOffers.map(displayTotal).filter(Number.isFinite);
  const priceFloor = availablePrices.length ? Math.floor(Math.min(...availablePrices)) : 0;
  const priceCeiling = availablePrices.length ? Math.ceil(Math.max(...availablePrices)) : 0;
  const airlines = [...new Map(allOffers.flatMap((offer) =>
    offer.slices.flatMap((slice) => slice.segments.map((segment) => {
      const code = segment.airlineCode || segment.number.match(/^[A-Z0-9]{2,3}/i)?.[0] || "";
      return code ? [code.toUpperCase(), segment.airline] as const : null;
    })),
  ).filter((entry): entry is readonly [string, string] => entry !== null)).entries()]
    .map(([code, name]) => ({ code, name }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const filteredOffers = allOffers.filter((offer) => {
    const matchesAirline = !airlineFilters.length || offer.slices.some((slice) =>
      slice.segments.some((segment) =>
        airlineFilters.includes((segment.airlineCode || segment.number.match(/^[A-Z0-9]{2,3}/i)?.[0] || "").toUpperCase()),
      ),
    );
    const firstSlice = offer.slices[0];
    const arrival = firstSlice?.segments[firstSlice.segments.length - 1]?.arrival ?? "";
    const arrivalHour = Number(arrival.slice(11, 13));
    const matchesArrival = arrivalWindow === "any" ||
      (arrivalWindow === "morning" && arrivalHour < 12) ||
      (arrivalWindow === "afternoon" && arrivalHour >= 12 && arrivalHour < 18) ||
      (arrivalWindow === "evening" && arrivalHour >= 18);
    return matchesAirline && matchesArrival && (maxPrice === null || displayTotal(offer) <= maxPrice);
  });
  const minMax = (value: number, min: number, max: number) => max === min ? 0 : (value - min) / (max - min);
  const values = filteredOffers.map((offer) => ({
    price: displayTotal(offer),
    duration: offerDuration(offer),
    stops: offerStops(offer),
  }));
  const valueRanges = {
    price: [Math.min(...values.map((entry) => entry.price)), Math.max(...values.map((entry) => entry.price))],
    duration: [Math.min(...values.map((entry) => entry.duration)), Math.max(...values.map((entry) => entry.duration))],
    stops: [Math.min(...values.map((entry) => entry.stops)), Math.max(...values.map((entry) => entry.stops))],
  };
  const bestScore = (offer: LiveOffer) => {
    const priceRange = valueRanges.price;
    const durationRange = valueRanges.duration;
    const stopRange = valueRanges.stops;
    return minMax(displayTotal(offer), priceRange[0], priceRange[1]) * 0.5 +
      minMax(offerDuration(offer), durationRange[0], durationRange[1]) * 0.35 +
      minMax(offerStops(offer), stopRange[0], stopRange[1]) * 0.15;
  };
  const bestOfferId = filteredOffers.length
    ? [...filteredOffers].sort((a, b) => bestScore(a) - bestScore(b) || displayTotal(a) - displayTotal(b))[0].id
    : "";
  const cheapestOfferId = filteredOffers.length
    ? [...filteredOffers].sort((a, b) => displayTotal(a) - displayTotal(b))[0].id
    : "";
  const fastestOfferId = filteredOffers.length
    ? [...filteredOffers].sort((a, b) => offerDuration(a) - offerDuration(b))[0].id
    : "";
  const sortedOffers = [...filteredOffers].sort((a, b) =>
    sort === "fastest" ? offerDuration(a) - offerDuration(b) || displayTotal(a) - displayTotal(b)
      : sort === "cheapest" ? displayTotal(a) - displayTotal(b) || offerDuration(a) - offerDuration(b)
        : bestScore(a) - bestScore(b) || displayTotal(a) - displayTotal(b),
  );
  const visibleOffers = sortedOffers.slice(0, visibleOfferCount);
  const activeFilterCount = Number(query.stops !== "any") + Number(query.window !== "any") +
    Number(airlineFilters.length > 0) + Number(arrivalWindow !== "any") +
    Number(maxPrice !== null && maxPrice < priceCeiling);
  const checkoutBlockReason = offers?.find(
    (offer) => offer.checkoutUnavailableReason,
  )?.checkoutUnavailableReason;
  return (
    <Screen
      label={t("flights.title")}
      header={!wide && <ScreenHeader title={t("flights.title")} onBack={onBack ?? edit} />}
      className="flight-results px-5 pt-4"
      surfaceClassName={surfaceClassName}
      bottomInset={35}
    >
      <div className="flight-results-heading">
        <div>
          {wide && onBack
            ? <button className="web-back-link" onClick={onBack}>{copy("All destinations", "جميع الوجهات")}</button>
            : <p className="flight-results-eyebrow">{copy("YOUR SEARCH", "بحثك")}</p>}
          <h1 className="heading text-3xl">{copy("Flight options", "خيارات الرحلات")}</h1>
        </div>
        <div className="flight-search-summary">
          <div className="flight-search-summary-route">
            <span>{copy("Route", "المسار")}</span>
            <strong>
              {query.legs.map((leg) => <bdi key={`${leg.from}-${leg.to}`}>{leg.from} → {leg.to}</bdi>)}
            </strong>
          </div>
          <div>
            <span>{copy("Travel dates", "تواريخ السفر")}</span>
            <strong>{query.legs.map((leg) => date(leg.date, { day: "numeric", month: "short" })).join(" · ")}</strong>
          </div>
          <div>
            <span>{copy("Travellers and cabin", "المسافرون والدرجة")}</span>
            <strong>{travellerSummary} · {t(cabinKey(query.cabin))}</strong>
          </div>
          <Button variant="secondary" size="sm" onClick={edit}>{copy("Edit search", "تعديل البحث")}</Button>
        </div>
      </div>
      <div className="flight-results-grid">
        <aside
          className={`flight-results-filters${mobileFiltersOpen ? " is-open" : ""}`}
          aria-label={copy("Flight filters", "تصفية الرحلات")}
        >
          <div className="flight-filter-heading">
            <div>
              <strong>{copy("Filters", "التصفية")}</strong>
              {activeFilterCount > 0 && <span className="flight-filter-count">{activeFilterCount}</span>}
            </div>
            {activeFilterCount > 0 && (
              <button type="button" onClick={() => {
                setQuery({ ...query, stops: "any", window: "any" });
                setAirlineFilters([]);
                setMaxPrice(null);
                setArrivalWindow("any");
              }}>{copy("Clear all", "مسح الكل")}</button>
            )}
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] items-end gap-3 [&>label]:min-w-0">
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
          <label className="text-sm">
            {copy("Arrival time", "وقت الوصول")}
            <select className="mt-1 w-full rounded-xl bg-ink-800 p-2" value={arrivalWindow}
              onChange={(event) => setArrivalWindow(event.target.value as Journey["window"])}>
              <option value="any">{copy("Any time", "أي وقت")}</option>
              <option value="morning">00:00–11:59</option>
              <option value="afternoon">12:00–17:59</option>
              <option value="evening">18:00–23:59</option>
            </select>
          </label>
          {live && provider === "duffel" && airlines.length > 0 && (
            <fieldset className="flight-filter-airlines">
              <legend>{copy("Airlines", "شركات الطيران")}</legend>
              <div className="flight-filter-airline-list">
                {airlines.map((airline) => (
                  <label key={airline.code}>
                    <input type="checkbox" checked={airlineFilters.includes(airline.code)}
                      onChange={() => setAirlineFilters((current) => current.includes(airline.code)
                        ? current.filter((code) => code !== airline.code)
                        : [...current, airline.code])} />
                    <span className="flight-airline-code">{airline.code}</span>
                    <span className="flight-filter-airline-name">{airline.name}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {live && provider === "duffel" && priceCeiling > priceFloor && (
            <label className="flight-filter-price">
              <span>{copy("Maximum price", "الحد الأقصى للسعر")}</span>
              <strong>{maxPrice === null || maxPrice >= priceCeiling
                ? copy("Any price", "أي سعر")
                : new Intl.NumberFormat(undefined, { style: "currency", currency: displayCurrency(allOffers[0]?.currency || "USD"), maximumFractionDigits: 0 }).format(maxPrice)}</strong>
              <input type="range" min={priceFloor} max={priceCeiling} step="1"
                value={maxPrice ?? priceCeiling}
                onChange={(event) => {
                  const value = Number(event.target.value);
                  setMaxPrice(value >= priceCeiling ? null : value);
                }} />
              <span className="flight-filter-price-range"><span>{new Intl.NumberFormat(undefined, { style: "currency", currency: allOffers[0]?.currency || "USD", maximumFractionDigits: 0 }).format(priceFloor)}</span><span>{new Intl.NumberFormat(undefined, { style: "currency", currency: allOffers[0]?.currency || "USD", maximumFractionDigits: 0 }).format(priceCeiling)}</span></span>
            </label>
          )}
        </aside>
        <div className="flight-results-list">
          {(offers?.length || (!live && groups)) && (
            <div className="flight-results-toolbar">
              <div>
                <span className="flight-results-eyebrow">{copy("SORT FLIGHTS", "ترتيب الرحلات")}</span>
                {live && provider === "duffel" && <strong>{filteredOffers.length} {copy("options", "خيارات")}</strong>}
              </div>
              <button type="button" className="flight-mobile-filter-trigger"
                aria-expanded={mobileFiltersOpen} onClick={() => setMobileFiltersOpen((open) => !open)}>
                {copy("Filters", "التصفية")}{activeFilterCount > 0 && <span>{activeFilterCount}</span>}
              </button>
              <div className="flight-sort-options" role="group" aria-label={copy("Sort flights", "ترتيب الرحلات")}>
                {(["best", "cheapest", "fastest"] as FlightSort[]).map((value) => (
                  <button key={value} type="button" aria-pressed={sort === value}
                    className={sort === value ? "is-active" : ""} onClick={() => setSort(value)}>
                    {value === "best" ? copy("Best value", "أفضل قيمة")
                      : value === "cheapest" ? copy("Cheapest", "الأرخص")
                        : copy("Fastest", "الأسرع")}
                  </button>
                ))}
              </div>
            </div>
          )}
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
                    {filteredOffers.length} {copy("matching flights", "رحلات مطابقة")}
                    {filteredOffers.length !== offers.length && ` · ${copy("filtered from", "من أصل")} ${offers.length}`}
                  </p>
                  {visibleOffers.map((offer) => (
                    <Card key={offer.id} className="flight-offer-card p-4">
                      <div className="flight-offer-topline">
                        <div className="flight-offer-airline">
                          <span className="flight-airline-logo" aria-hidden="true">
                            <AirlineMark segment={offer.slices[0]?.segments[0]} />
                          </span>
                          <div>
                            <strong>{[...new Set(offer.slices.flatMap((slice) => slice.segments.map((segment) => segment.airline)))].join(" · ") || copy("Airline", "شركة الطيران")}</strong>
                            <span>{offer.slices[0]?.segments.map((segment) => segment.number).filter(Boolean).join(" · ")}</span>
                          </div>
                        </div>
                        <div className="flight-offer-awards" aria-label={copy("Flight highlights", "مميزات الرحلة")}>
                          {offer.id === bestOfferId && <span className="flight-award flight-award-best">{copy("Best value", "أفضل قيمة")}</span>}
                          {offer.id === cheapestOfferId && <span className="flight-award flight-award-cheap">{copy("Lowest price", "أقل سعر")}</span>}
                          {offer.id === fastestOfferId && <span className="flight-award flight-award-fast">{copy("Shortest trip", "أقصر رحلة")}</span>}
                        </div>
                      </div>
                      <div className="flight-offer-card-body">
                        <div className="flight-offer-summary">
                          {offer.slices.map((slice, index) => {
                            const first = slice.segments[0];
                            const last = slice.segments[slice.segments.length - 1];
                            return (
                              <div key={`${slice.from}-${slice.to}-${index}`} className="flight-offer-summary-leg">
                                <div className="flight-offer-point">
                                  <strong className="flight-offer-summary-time">{formatFlightTime(first?.departure)}</strong>
                                  <bdi>{slice.from}</bdi>
                                  <span>{date(slice.date, { day: "numeric", month: "short" })}</span>
                                </div>
                                <div className="flight-offer-route-track">
                                  <span>{duration(slice.duration)}</span>
                                  <div aria-hidden="true"><Plane className="flight-offer-plane" size={14} /></div>
                                  <small>{slice.stops === 0 ? t("common.direct") : `${slice.stops} ${copy("stops", "توقفات")}`}</small>
                                </div>
                                <div className="flight-offer-point flight-offer-arrival">
                                  <strong className="flight-offer-summary-time">{formatFlightTime(last?.arrival)}</strong>
                                  <bdi>{slice.to}</bdi>
                                  <span>{date(last?.arrival?.slice(0, 10) || slice.date, { day: "numeric", month: "short" })}</span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        <aside className="flight-offer-fare">
                          <div className="flight-offer-price-block">
                            <strong className="flight-offer-price">
                              {priceLabel(offer)}
                            </strong>
                            {conversionNote(offer) && <span className="mt-1 block text-[11px] text-fg-muted">{conversionNote(offer)}</span>}
                            <span className="flight-offer-total">
                              {copy(offer.checkoutMode ? "Total for all travellers · service fee included" : "Total for all travellers · fare may change",
                                offer.checkoutMode ? "الإجمالي لجميع المسافرين · يشمل رسوم الخدمة" : "الإجمالي لجميع المسافرين · قد يتغير السعر")}
                            </span>
                          </div>
                          {offer.checkoutMode ? (
                          <Button size="md" onClick={() => setBookingOffer(offer)}>{copy("Book now", "احجز الآن")}</Button>
                          ) : (
                            <span className="flight-offer-unavailable">{copy("Online booking unavailable", "الحجز الإلكتروني غير متاح")}</span>
                          )}
                        </aside>
                      </div>
                      <div className="flight-offer-policy">
                        <span className="flight-offer-refund-badge">
                          {offer.refundBeforeDeparture === null ? copy("Refund rules not provided", "شروط الاسترداد غير متوفرة")
                            : offer.refundBeforeDeparture ? copy("Refundable before departure", "قابل للاسترداد قبل المغادرة")
                              : copy("Non-refundable before departure", "غير قابل للاسترداد قبل المغادرة")}
                        </span>
                        {offer.slices.some((slice) => slice.stops > 0) && (
                          <span>{offer.slices.filter((slice) => slice.stops > 0).map((slice) => {
                            const connections = slice.segments.slice(0, -1).map((segment) => segment.to).filter(Boolean);
                            return connections.length ? `${copy("Change at", "تغيير في")} ${connections.join(" · ")}` : `${slice.stops} ${copy("stops", "توقفات")}`;
                          }).join(" · ")}</span>
                        )}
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
                                {formatFlightTime(segment.departure)} → {formatFlightTime(segment.arrival)}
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
                  {filteredOffers.length === 0 && (
                    <div className="flight-filter-empty" role="status">
                      <strong>{copy("No flights match these filters", "لا توجد رحلات تطابق عوامل التصفية")}</strong>
                      <span>{copy("Try removing an airline or increasing the maximum price.", "جرّب إزالة شركة طيران أو زيادة الحد الأقصى للسعر.")}</span>
                      <button type="button" onClick={() => { setAirlineFilters([]); setMaxPrice(null); setArrivalWindow("any"); setQuery({ ...query, stops: "any", window: "any" }); }}>
                        {copy("Clear filters", "مسح عوامل التصفية")}
                      </button>
                    </div>
                  )}
                  {visibleOfferCount < filteredOffers.length && (
                    <Button
                      block
                      variant="secondary"
                      onClick={() => setVisibleOfferCount((count) => count + 6)}
                    >
                      {copy(
                        `Show ${Math.min(6, filteredOffers.length - visibleOfferCount)} more flights`,
                        `عرض ${Math.min(6, filteredOffers.length - visibleOfferCount)} رحلات أخرى`,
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
                  sortPublishedOptions(groups[i], sort)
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
          onSignIn={() => {
            if (bookingOffer) {
              try {
                const providerExpiry = Date.parse(bookingOffer.expiresAt || "");
                sessionStorage.setItem(flightBookingReturnKey, JSON.stringify({
                  queryKey: viewKey,
                  offerId: bookingOffer.id,
                  expiresAt: Number.isFinite(providerExpiry) && providerExpiry > Date.now()
                    ? providerExpiry
                    : Date.now() + 5 * 60 * 1000,
                }));
              } catch { /* The sign-in handoff still works without this optional marker. */ }
            }
            onSignIn?.();
          }}
        />
      </div>
    </Screen>
  );
}
