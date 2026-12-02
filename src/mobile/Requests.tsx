import { DESTINATIONS } from "@/data/destinations";
import { TAB_BAR_SPACE } from "@/navigation/BottomNav";
import { useAppState, useI18n } from "@/state/store";
import { Button } from "@/ui/Button";
import { Segmented } from "@/ui/Controls";
import { Heading } from "@/ui/Heading";
import { Img } from "@/ui/Img";
import { Badge, Card } from "@/ui/Misc";
import { Screen } from "@/ui/Screen";
import { ApplicationStatusLayout } from "@/screens/services/ApplicationStatus";
import { InternationalPhone } from "@/ui/InternationalPhone";
import type { Journey } from "@/screens/flights/JourneyResults";
import { useCallback, useContext, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api, type Detail, type Trip, type Service } from "./api";
import { ApprovalPdfLink } from "./ApprovalPdfLink";
import { mediaFeedback, prepareBrowserPhoto } from "./media";
import { Locale, services, shortDate, today, useText } from "./ui";
import { QuotePanel } from "./QuotePanel";
import { approvalStatus, progressFor, RequestStatusTimeline } from "./RequestStatus";

export function useLoad<T>(route: string | null, retain = false) {
  const [data, setData] = useState<T | null>(null),
    [error, setError] = useState(""),
    [version, setVersion] = useState(0);
  useEffect(() => {
    if (!route) return;
    let active = true;
    setError("");
    if (!retain) setData(null);
    api<T>(route)
      .then((value) => {
        if (active) setData(value);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [route, version, retain]);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, refresh };
}
function LoadState({ error, retry }: { error: string; retry: () => void }) {
  const t = useText();
  return (
    <div className="panel" role="status">
      {error || t("Loading…", "جارٍ التحميل…")}
      {error && (
        <button className="text-button" onClick={retry}>
          {t("Try again", "إعادة المحاولة")}
        </button>
      )}
    </div>
  );
}

export function RequestForm({
  service,
  place,
  date,
  groupSize,
  rooms,
  flightSearch,
  draftId: initialDraftId,
  onOpen,
}: {
  service: Service;
  place: string;
  date?: string;
  groupSize?: number;
  rooms: number;
  flightSearch?: Journey;
  draftId?: string;
  onOpen: (id: string) => void;
}) {
  const draftId = useState(() => initialDraftId || crypto.randomUUID())[0];
  const draftStorageKey = `cross-world-travel-request-v1:${draftId}`;
  const [restored] = useState(() => {
    try {
      const prefix = "cross-world-travel-request-v1:";
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (!key?.startsWith(prefix)) continue;
        const saved = JSON.parse(localStorage.getItem(key) || "null") as Record<string, unknown> | null;
        if (!saved || typeof saved.updatedAt !== "number" || Date.now() - saved.updatedAt > 30 * 24 * 60 * 60 * 1000) {
          localStorage.removeItem(key);
        }
      }
      const value = JSON.parse(localStorage.getItem(draftStorageKey) || "null") as Record<string, unknown> | null;
      if (!value || typeof value.updatedAt !== "number") return null;
      return value;
    } catch {
      return null;
    }
  });
  const allowedServices: Service[] = ["flight", "hotel", "holiday", "visa", "umrah", "egypt"];
  const t = useText(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [key] = useState(() => typeof restored?.clientId === "string" ? restored.clientId : crypto.randomUUID());
  const { currency } = useAppState();
  const savedService = typeof restored?.service === "string" && allowedServices.includes(restored.service as Service)
    ? restored.service as Service
    : service;
  const restoredJourney = restored?.flightSearch as Journey | undefined;
  const activeFlightSearch = flightSearch ?? (restoredJourney && Array.isArray(restoredJourney.legs)
    && restoredJourney.legs.length > 0 && restoredJourney.legs.every((leg) =>
      leg && typeof leg.from === "string" && typeof leg.to === "string" && typeof leg.date === "string")
    ? restoredJourney
    : undefined);
  const [selected, setSelected] = useState(savedService),
    [people, setPeople] = useState(typeof restored?.travellers === "number" && restored.travellers >= 1 && restored.travellers <= 9 ? restored.travellers : groupSize ?? 1),
    [roomCount, setRoomCount] = useState(typeof restored?.rooms === "number" && restored.rooms >= 1 && restored.rooms <= 9 ? restored.rooms : rooms),
    [destination, setDestination] = useState(typeof restored?.destination === "string" ? restored.destination : place),
    [departure, setDeparture] = useState(typeof restored?.departure === "string" ? restored.departure : date ?? ""),
    [preferredCurrency, setPreferredCurrency] = useState(restored?.currency === "USD" || restored?.currency === "GBP" ? restored.currency : currency),
    [phone, setPhone] = useState(typeof restored?.phone === "string" ? restored.phone : "");

  useEffect(() => {
    try {
      localStorage.setItem(draftStorageKey, JSON.stringify({
        clientId: key,
        service: selected,
        destination,
        departure,
        travellers: people,
        rooms: roomCount,
        currency: preferredCurrency,
        phone,
        flightSearch: activeFlightSearch,
        updatedAt: Date.now(),
      }));
    } catch {
      // Keep the request usable if browser storage is unavailable.
    }
  }, [draftStorageKey, key, selected, destination, departure, people, roomCount, preferredCurrency, phone, activeFlightSearch]);

  useEffect(() => {
    if (initialDraftId || !location.hash.startsWith("#new")) return;
    const [route, queryString = ""] = location.hash.slice(1).split("?");
    const query = new URLSearchParams(queryString);
    query.set("draft", draftId);
    history.replaceState(history.state, "", `${location.pathname}${location.search}#${route}?${query}`);
  }, [draftId, initialDraftId]);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    try {
      const details = {
        clientId: key,
        service: selected,
        destination: destination.trim(),
        departure,
        travellers: people,
        preferredCurrency,
        phone,
        ...(selected === "hotel" ? { rooms: roomCount } : {}),
        ...(selected === "flight" && activeFlightSearch ? { flightSearch: activeFlightSearch } : {}),
      };
      const source = form.get("passport");
      let item: Trip;
      if (source instanceof File && source.name) {
        const upload = new FormData();
        upload.set("details", JSON.stringify(details));
        try {
          upload.set("passport", await prepareBrowserPhoto(source, false), "passport-photo.jpg");
        } catch (failure) {
          const feedback = mediaFeedback(failure, "photo");
          throw Error(t(feedback.en, feedback.ar));
        }
        item = await api<Trip>("trips/create-with-passport", upload);
      } else {
        item = await api<Trip>("trips/create", details);
      }
      try { localStorage.removeItem(draftStorageKey); } catch { /* no-op */ }
      onOpen(item.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel travel-request-panel">
      <div className="travel-request-intro">
        <p className="kicker">{t("Travel desk", "مكتب السفر")}</p>
        <h1>{t("Plan a journey", "خطط لرحلتك")}</h1>
        <p>
          {t(
          "Share the basics. We’ll save this request on your device as you go, so you can pick it up again if you’re interrupted.",
          "أدخل التفاصيل الأساسية. سنحفظ طلبك على جهازك أثناء الكتابة لتتمكن من المتابعة إذا انقطع العمل.",
          )}
        </p>
        <p className="travel-request-draft-note">
          {t(
            "Saved on this device until you submit or 30 days pass. If you leave the page, add your passport photo again.",
            "يُحفظ هذا الطلب على جهازك حتى إرساله أو مرور 30 يومًا. أعد إرفاق صورة جواز السفر إذا غادرت الصفحة.",
          )}
        </p>
      </div>
      <form onSubmit={submit}>
        <label>
          {t("Service", "الخدمة")}
          <select
            name="service"
            disabled={!!activeFlightSearch}
            value={selected}
            onChange={(e) => setSelected(e.target.value as Service)}
          >
            {Object.entries(services)
              .filter(([id]) => id !== "approval")
              .map(([id, pair]) => (
                <option key={id} value={id}>
                  {t(...pair)}
                </option>
              ))}
          </select>
        </label>
        <label>
          {t("Destination or route", "الوجهة أو المسار")}
          <input
            name="destination"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            required
            minLength={2}
            maxLength={120}
            dir="auto"
          />
        </label>
        <div className="pair">
          <label>
            {t("Departure date", "تاريخ المغادرة")}
            <input
              type="date"
              name="departure"
              readOnly={!!activeFlightSearch}
              value={departure}
              onChange={(e) => setDeparture(e.target.value)}
              min={today()}
              required
            />
          </label>
          <label>
            {t("Travellers", "المسافرون")}
            <select
              name="travellers"
              disabled={!!activeFlightSearch}
              value={people}
              onChange={(e) => {
                const n = Number(e.target.value);
                setPeople(n);
                setRoomCount((r) => Math.min(r, n));
              }}
            >
              {Array.from({ length: 9 }, (_, i) => (
                <option key={i}>{i + 1}</option>
              ))}
            </select>
          </label>
        </div>
        {selected === "hotel" && (
          <label>
            {t("Rooms", "الغرف")}
            <select value={roomCount} onChange={(e) => setRoomCount(Number(e.target.value))}>
              {Array.from({ length: people }, (_, i) => (
                <option key={i}>{i + 1}</option>
              ))}
            </select>
          </label>
        )}
        {activeFlightSearch && (
          <ol>
            {activeFlightSearch.legs.map((l, i) => (
              <li key={i}>
                <bdi>
                  {l.from} → {l.to} · {l.date}
                </bdi>
              </li>
            ))}
          </ol>
        )}
        <InternationalPhone initialValue={phone || undefined} onChange={setPhone} />
        <label>
          {t("Passport photo (optional)", "صورة جواز السفر (اختياري)")}
          <input type="file" name="passport" accept="image/jpeg,image/png" disabled={busy} />
          <small>{t("Choose a JPEG or PNG. Your photo is shared with the travel desk for this request.", "اختر صورة JPEG أو PNG. ستُشارك الصورة مع مكتب السفر لهذا الطلب.")}</small>
        </label>
        <label>
          {t("Preferred quote currency", "عملة العرض المفضلة")}
          <select name="currency" value={preferredCurrency} onChange={(e) => setPreferredCurrency(e.target.value as "GBP" | "USD")}>
            <option value="GBP">GBP (£)</option>
            <option value="USD">USD ($)</option>
          </select>
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button className="primary" disabled={busy}>
          {busy ? t("Sending…", "جارٍ الإرسال…") : t("Send travel request", "إرسال طلب السفر")}
        </button>
      </form>
    </section>
  );
}

export function RequestList({
  web = false,
  onOpen,
  onNew,
}: {
  web?: boolean;
  onOpen: (id: string) => void;
  onNew: () => void;
}) {
  const t = useText(),
    { t: copy } = useI18n(),
    ar = useContext(Locale),
    [period, setPeriod] = useState<"upcoming" | "past">("upcoming"),
    [page, setPage] = useState(1),
    { data, error, refresh } = useLoad<{ trips: Trip[]; more: boolean }>(
      "trips?" + new URLSearchParams({ period, page: String(page) }),
    );
  return (
    <Screen
      bottomInset={TAB_BAR_SPACE}
      label={copy("trips.title")}
      className={web ? "px-5 pt-[calc(var(--sat)+18px)] wide-trip-list" : "px-5 pt-[calc(var(--sat)+18px)]"}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[360px] bg-[radial-gradient(110%_60%_at_80%_0%,rgba(22,69,137,0.55),rgba(8,18,38,0)_70%)]"
      />
      <Heading as="h1" size="xl" className="relative">
        {copy("trips.title")}
      </Heading>
      <Segmented
        className="relative mt-5"
        label={copy("trips.title")}
        value={period}
        onChange={(value) => {
          setPeriod(value);
          setPage(1);
        }}
        options={[
          { value: "upcoming", label: copy("trips.upcoming") },
          { value: "past", label: copy("trips.past") },
        ]}
      />
      <div className="relative my-6 space-y-4 wide-trip-grid">
        {!data ? (
          <LoadState error={error} retry={refresh} />
        ) : (
          <>
            {!data.trips.length && (
              <p className="rounded-[24px] border border-white/10 bg-white/[0.04] p-5 text-sm text-fg-muted">
                {period === "past"
                  ? t(
                      "Your earlier travel requests will appear here.",
                      "ستظهر طلبات سفرك السابقة هنا.",
                    )
                  : t(
                      "Your upcoming travel requests will appear here.",
                      "ستظهر طلبات سفرك القادمة هنا.",
                    )}
              </p>
            )}
            {data.trips.map((trip) => {
              const name = trip.destination.trim().toLowerCase();
              const destination = DESTINATIONS.find((place) =>
                [place.id, place.name.en.toLowerCase(), place.name.ar].includes(name),
              );
              return (
                <button
                  type="button"
                  className="relative block h-[226px] w-full overflow-hidden rounded-[28px] bg-ink-800 text-start shadow-[0_26px_40px_-26px_rgba(0,0,0,0.9)] wide-trip-card"
                  key={trip.id}
                  onClick={() => onOpen(trip.id)}
                >
                  {destination && (
                    <Img
                      id={destination.image}
                      alt=""
                      width={350}
                      height={226}
                      className="absolute inset-0 size-full"
                    />
                  )}
                  <span
                    aria-hidden
                    className="absolute inset-0 bg-[linear-gradient(180deg,rgba(5,11,23,0.55)_0%,rgba(5,11,23,0.05)_38%,rgba(5,11,23,0.92)_100%)]"
                  />
                  <div className="absolute inset-x-4 top-4 wide-trip-type-wrap">
                    <span className="wide-trip-type"><Badge tone="glass">{t(...services[trip.service])}</Badge></span>
                  </div>
                  <div className="absolute inset-x-4 bottom-4 wide-trip-copy">
                    <p dir="auto" className="heading text-[22px] leading-[1.1] text-white">
                      {trip.destination}
                    </p>
                    <p className="mt-1.5 text-[13px] text-white/80">
                      {shortDate(trip.departure, ar)} · {trip.travellers}{" "}
                      {trip.travellers === 1 ? t("traveller", "مسافر") : t("travellers", "مسافرين")}
                    </p>
                  </div>
                </button>
              );
            })}
            <div className="flex justify-between gap-2">
              {page > 1 && (
                <Button size="sm" variant="secondary" onClick={() => setPage(page - 1)}>
                  {t("Previous", "السابق")}
                </Button>
              )}
              {data.more && (
                <Button size="sm" variant="secondary" onClick={() => setPage(page + 1)}>
                  {t("Next", "التالي")}
                </Button>
              )}
            </div>
          </>
        )}
        <Button block onClick={onNew}>
          {t("New travel request", "طلب سفر جديد")}
        </Button>
      </div>
    </Screen>
  );
}

export function RequestDetail({
  id,
  paymentReturn,
  showStatus,
  back,
  openConversation,
  wrap,
}: {
  id: string;
  paymentReturn?: string;
  showStatus?: boolean;
  back: () => void;
  openConversation: () => void;
  wrap: (children: ReactNode) => ReactNode;
}) {
  const t = useText(),
    ar = useContext(Locale),
    route = "trips/" + id,
    { data, error, refresh } = useLoad<Detail>(route, true),
    [busy, setBusy] = useState(false),
    [notice, setNotice] = useState("");
  async function act(action: string, payload: unknown) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      await api(route + "/" + action, payload);
      refresh();
    } catch (e) {
      setNotice((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  if (!data) return wrap(<LoadState error={error} retry={refresh} />);
  const q = data.quote;
  const quotePanel = q && (
    <QuotePanel
      key={q.id}
      quote={q}
      route={route}
      arabic={ar}
      busy={busy}
      onAccept={() => void act("accept", { quoteId: q.id })}
      refresh={refresh}
      paymentReturn={paymentReturn}
      confirmed={Boolean(data.confirmation)}
    />
  );
  const attachmentForm = data.attachmentRequested && (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        void act("attachment", form);
      }}
    >
      <label>
        {t("Photo requested by the desk", "صورة مطلوبة من المكتب")}
        <input type="file" name="image" accept="image/jpeg,image/png" required />
        <small>{t("JPEG or PNG, up to 2 MB.", "JPEG أو PNG، بحد أقصى ٢ ميغابايت.")}</small>
      </label>
      <button className="secondary" disabled={busy}>
        {data.attached ? t("Replace photo", "استبدال الصورة") : t("Send photo", "إرسال الصورة")}
      </button>
    </form>
  );
  const alert = (notice || error) && <p className="mt-3 text-sm text-danger" role="alert">{notice || error}</p>;
  if (data.service === "approval") {
    const status = approvalStatus(data);
    return (
      <ApplicationStatusLayout
        application={{
          ref: data.reference, applicant: data.applicant ?? "", status: status.status,
          travelDate: data.departure, submittedAt: status.stamps.submitted, updatedAt: status.updatedAt,
        }}
        flag="eg"
        title={t(...services.approval)}
        passportLast4={data.passportLast4}
        record={{ stamps: status.stamps, statusLabel: t(...status.label), declined: status.declined }}
        onConversation={openConversation}
      >
        {status.note && <Card className="p-4 text-sm"><p dir="auto">{status.note}</p></Card>}
        {data.approvalPdfMessageId && <ApprovalPdfLink route={`${route}/messages/${data.approvalPdfMessageId}/media`} />}
        {(quotePanel || attachmentForm) && <div className="desk !mx-0 !w-full !p-0">{quotePanel}{attachmentForm}</div>}
        {alert}
      </ApplicationStatusLayout>
    );
  }
  return wrap(
    <>
      <button className="text-button" onClick={back}>
        {t("‹ My requests", "طلباتي ›")}
      </button>
      <section className="panel">
        <p className="kicker">{t(...services[data.service])}</p>
        <h1 dir="auto">{data.destination}</h1>
        <dl className="my-4 grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-4">
          <div>
            <dt className="text-xs text-fg-muted">{t("Travel date", "تاريخ السفر")}</dt>
            <dd className="mt-0.5 text-sm font-semibold">{shortDate(data.departure, ar)}</dd>
          </div>
          <div>
            <dt className="text-xs text-fg-muted">{t("Travellers", "المسافرون")}</dt>
            <dd className="mt-0.5 text-sm font-semibold">{data.travellers}</dd>
          </div>
          {data.rooms && (
            <div>
              <dt className="text-xs text-fg-muted">{t("Rooms", "الغرف")}</dt>
              <dd className="mt-0.5 text-sm font-semibold">{data.rooms}</dd>
            </div>
          )}
          {data.preferredCurrency && (
            <div>
              <dt className="text-xs text-fg-muted">{t("Preferred currency", "العملة المفضلة")}</dt>
              <dd className="mt-0.5 text-sm font-semibold"><bdi>{data.preferredCurrency}</bdi></dd>
            </div>
          )}
        </dl>
        {data.flightSearch?.legs?.length ? (
          <ol className="mb-4 space-y-2">
            {data.flightSearch.legs.map((leg, i) => (
              <li key={i} className="flex flex-wrap justify-between gap-2 rounded-lg bg-white/5 px-3 py-2 text-sm">
                <strong><bdi>{leg.from} → {leg.to}</bdi></strong>
                <span>{shortDate(leg.date, ar)}</span>
              </li>
            ))}
          </ol>
        ) : null}
        {showStatus ? <RequestStatusTimeline trip={data} /> : (
          <div className="status-strip">
            <span aria-hidden="true">●</span>
            {t(...progressFor(data).label)}
          </div>
        )}
        {data.confirmation && (
          <section className="offer">
            <h2>{t("Booking confirmation", "تأكيد الحجز")}</h2>
            <p dir="auto">{data.confirmation.supplier}</p>
            <small>{t("Supplier reference", "مرجع المورد")}</small>
            <strong dir="ltr">{data.confirmation.reference}</strong>
            <p dir="auto">{data.confirmation.itinerary}</p>
          </section>
        )}
        {quotePanel}
        {!showStatus && <RequestStatusTimeline trip={data} />}
        {attachmentForm}
        {data.passportPhotoReceived && <p>{t("Passport photo received", "تم استلام صورة جواز السفر")}</p>}
      </section>
      <section className="panel">
        <h2>{t("Conversation", "المحادثة")}</h2>
        <button type="button" className="primary" onClick={openConversation}>
          {t("Message the travel desk", "راسل مكتب السفر")}
        </button>
        <button type="button" className="text-button" onClick={refresh} disabled={busy}>
          {t("Refresh travel file", "تحديث ملف السفر")}
        </button>
      </section>
      {alert}
    </>
  );
}
