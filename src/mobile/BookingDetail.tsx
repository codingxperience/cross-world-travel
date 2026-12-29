import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, CircleCheck, Copy, Phone, Plane, RefreshCw, RotateCcw, Share2 } from "lucide-react";
import { CONTACT } from "@/data/contact";
import { cn } from "@/lib/cn";
import { useI18n, useToast } from "@/state/store";
import { Button, IconButton } from "@/ui/Button";
import { Heading } from "@/ui/Heading";
import { WhatsAppIcon } from "@/ui/Icons";
import { Img } from "@/ui/Img";
import { Badge, Card } from "@/ui/Misc";
import { EASE_OUT, FLIP_RTL } from "@/ui/motion";
import { Screen } from "@/ui/Screen";
import type { Detail } from "./api";
import { flightCheckIn, hasFlightCheckIn } from "./airlineCheckIn";
import { useWideWeb } from "./webLayout";
import { FlightItinerary } from "./FlightItinerary";
import { TripDocument } from "./TripDocument";
import { FlightCheckInCard, StayCheckInCard } from "./CheckIn";
import { copyText, systemShare } from "./external";
import { ManageActions, ManageSheet, type ManageKind } from "./ManageBooking";
import { progressFor, RequestStatusSteps, Segments } from "./RequestStatus";
import { PAGE_WIDTH } from "./sections";
import { SERVICE_ICONS, tripPhoto } from "./tripPhoto";
import { services, shortDate, today, useText } from "./ui";

const daysUntil = (iso: string) => Math.round((Date.parse(iso + "T00:00:00Z") - Date.parse(today() + "T00:00:00Z")) / 86_400_000);

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[12px] text-fg-subtle">{label}</dt>
      <dd className="mt-0.5 truncate text-[14.5px] font-semibold">{children}</dd>
    </div>
  );
}

/** A traveller's trip file: status, check-in, confirmation, payment, details and self-service changes. */
export function BookingDetail({ trip, quote, attachment, alert, showStatus, onBack, onRefresh, onConversation, onRebook }: {
  trip: Detail;
  quote: ReactNode;
  attachment: ReactNode;
  alert: ReactNode;
  showStatus: boolean;
  onBack: () => void;
  onRefresh: () => void;
  onConversation: () => void;
  onRebook: () => void;
}) {
  const t = useText();
  const { num } = useI18n();
  const arabic = t("en", "ar") === "ar";
  const toast = useToast();
  const [timeline, setTimeline] = useState(showStatus);
  const [manage, setManage] = useState<ManageKind | null>(null);
  const statusCard = useRef<HTMLDivElement>(null);
  const progress = progressFor(trip);
  const wide = useWideWeb();
  const segments = trip.flightSegments;
  const directFlight = wide && !!segments?.length;
  const total = trip.flightTotal;
  const photo = tripPhoto(trip);
  const Watermark = SERVICE_ICONS[trip.service];
  const legs = trip.flightSearch?.legs ?? [];
  const lastDate = legs.at(-1)?.date ?? trip.departure;
  const past = lastDate < today();
  const away = daysUntil(trip.departure);
  const travellers = trip.travellers === 1 ? t("1 traveller", "مسافر واحد") : t(`${trip.travellers} travellers`, `${num(trip.travellers)} مسافرين`);
  const statusTone = trip.confirmation ? "successOnImage" : trip.quote && !trip.quote.expired ? "warningOnImage" : "glass";
  const flight = hasFlightCheckIn(trip);
  const flightStatus = flight ? flightCheckIn(trip) : null;
  const checkInReference = flightStatus
    ? flightStatus.state !== "departed" && flightStatus.reference
    : trip.service === "hotel" && (trip.stayBooking?.reference || trip.confirmation?.reference);
  // Avoid printing the same reference twice when the check-in card already shows it.
  const repeatReference = trip.confirmation && checkInReference !== trip.confirmation.reference;

  useEffect(() => {
    if (showStatus) statusCard.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [showStatus]);

  async function share() {
    const lines = [
      t("Cross World Travel booking", "حجز من كروس وورلد ترافل"),
      trip.destination,
      `${shortDate(trip.departure, arabic)} · ${travellers}`,
      t(`Reference: ${trip.reference}`, `المرجع: ${trip.reference}`),
      t(`Status: ${progress.label[0]}`, `الحالة: ${progress.label[1]}`),
      trip.confirmation && t(`${trip.confirmation.supplier} reference: ${trip.confirmation.reference}`, `مرجع ${trip.confirmation.supplier}: ${trip.confirmation.reference}`),
    ].filter(Boolean);
    const text = lines.join("\n");
    const result = await systemShare({ title: trip.destination, text });
    if (result === "unavailable" && (await copyText(text))) toast(t("Booking details copied", "تم نسخ تفاصيل الحجز"));
  }

  async function copyReference() {
    if (await copyText(trip.reference)) toast(t("Reference copied", "تم نسخ المرجع"));
  }

  const countdown = past || away < 0 ? null : away === 0 ? t("Today", "اليوم") : away === 1 ? t("Tomorrow", "غداً") : t(`In ${away} days`, `بعد ${num(away)} يوماً`);

  return (
    <Screen label={trip.destination} bottomInset={64}>
      {wide ? (
        <nav className="journey-toolbar" aria-label={t("Trip actions", "إجراءات الرحلة")}>
          <button type="button" onClick={onBack}>{t("My trips", "رحلاتي")}</button>
          <span aria-hidden>/</span>
          <button type="button" onClick={() => void copyReference()} aria-label={t(`Copy trip reference ${trip.reference}`, `نسخ مرجع الرحلة ${trip.reference}`)}>
            <bdi dir="ltr">{trip.reference}</bdi><Copy />
          </button>
          <button type="button" aria-label={t("Refresh", "تحديث")} onClick={onRefresh}><RefreshCw /></button>
          <button type="button" onClick={() => void share()}><Share2 />{t("Share", "مشاركة")}</button>
        </nav>
      ) : (
      <div className="trip-hero relative h-[312px] overflow-hidden bg-ink-800">
        {photo ? (
          <Img id={photo} alt="" width={390} height={312} priority className="absolute inset-0 size-full" />
        ) : (
          <span
            aria-hidden
            className="absolute inset-0 bg-[radial-gradient(110%_90%_at_90%_0%,rgba(243,99,36,0.5),transparent_55%),radial-gradient(100%_90%_at_0%_100%,rgba(22,69,137,0.95),transparent_70%),#0b1730]"
          >
            <Watermark className="absolute end-8 top-[calc(var(--sat)+64px)] size-24 text-white/10" strokeWidth={1} />
          </span>
        )}
        <span aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,rgba(5,11,23,0.6)_0%,rgba(5,11,23,0.05)_40%,#081226_100%)]" />
        <div className="absolute inset-x-4 top-[calc(var(--sat)+8px)] flex items-center justify-between gap-2">
          <IconButton variant="onImage" label={t("Back to my trips", "العودة إلى رحلاتي")} onClick={onBack}>
            <ChevronLeft className={FLIP_RTL} />
          </IconButton>
          <div className="flex gap-2">
            <IconButton variant="onImage" label={t("Refresh", "تحديث")} onClick={onRefresh}>
              <RefreshCw />
            </IconButton>
            <IconButton variant="onImage" label={t("Share booking details", "مشاركة تفاصيل الحجز")} onClick={() => void share()}>
              <Share2 />
            </IconButton>
          </div>
        </div>
        <div className={cn("trip-hero-copy absolute inset-x-0 bottom-5 px-5", PAGE_WIDTH)}>
          <div className="flex flex-wrap gap-2">
            <Badge tone="glass">{t(...services[trip.service])}</Badge>
            <Badge tone={statusTone} dot>{t(...progress.label)}</Badge>
            {countdown && <Badge tone="glass">{countdown}</Badge>}
          </div>
          <Heading as="h1" size="xl" className="mt-3 text-white">
            <bdi>{trip.destination}</bdi>
          </Heading>
          <p className="mt-1.5 text-[13.5px] text-white/80">
            {shortDate(trip.departure, arabic)} · {travellers}
          </p>
        </div>
      </div>

      )}
      <div className={cn("trip-layout flex flex-col gap-4 px-5 pt-2", PAGE_WIDTH)}>
        <div className="trip-main contents">
          {wide && (
            <section className="journey-record" aria-labelledby="trip-heading">
              <header>
                <h1 id="trip-heading" className={directFlight ? "sr-only" : ""}><bdi>{trip.destination}</bdi></h1>
                {directFlight && <span className="journey-eyebrow">{t("Flight itinerary", "خط سير الرحلة")}</span>}
                <Badge tone={statusTone} dot>{t(...progress.label)}</Badge>
              </header>
              {directFlight && <FlightItinerary segments={segments} supplier={trip.confirmation?.supplier} />}
              <div className="journey-facts">
                {!directFlight && <span>{shortDate(trip.departure, arabic)}</span>}
                <span>{travellers}</span>
                {trip.rooms ? <span>{t(trip.rooms === 1 ? "1 room" : `${trip.rooms} rooms`, `الغرف ${num(trip.rooms)}`)}</span> : null}
                {countdown && <span>{countdown}</span>}
                {total && <span>{trip.bookingProgress?.test ? t("Test total", "الإجمالي التجريبي") : t("Total paid", "المدفوع")} <bdi>{new Intl.NumberFormat(arabic ? "ar" : "en-GB", { style: "currency", currency: total.currency }).format(Number(total.amount))}</bdi></span>}
              </div>
              <TripDocument tripId={trip.id} kind={trip.documentKind ?? (trip.flightBooking?.documentAvailable ? "invoice" : "request")} />
            </section>
          )}
          <div ref={statusCard} className="order-1 scroll-mt-4">
            <Card className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <h2 className="text-[16px] font-semibold">{t("Booking status", "حالة الحجز")}</h2>
                  {!wide && <button
                    type="button"
                    onClick={() => void copyReference()}
                    aria-label={t(`Copy reference ${trip.reference}`, `نسخ المرجع ${trip.reference}`)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-2.5 py-1 text-[12px] font-medium tabular-nums text-fg-muted transition-colors hover:text-fg"
                  >
                    <bdi dir="ltr">{trip.reference}</bdi>
                    <Copy aria-hidden className="size-3.5" />
                  </button>}
                </div>
                <button
                  type="button"
                  aria-expanded={timeline}
                  onClick={() => setTimeline((value) => !value)}
                  className="inline-flex items-center gap-1 text-[13px] font-semibold text-orange-300 transition-colors hover:text-orange-200"
                >
                  {timeline ? t("Hide timeline", "إخفاء المراحل") : t("Timeline", "المراحل")}
                  <ChevronDown aria-hidden className={cn("size-5 stroke-[2.5] text-orange-300 transition-transform duration-300", timeline && "rotate-180")} />
                </button>
              </div>
              <div className={wide ? "mt-3 [&>p]:sr-only" : "mt-3.5"}>
                <Segments progress={progress} />
              </div>
              <AnimatePresence initial={false}>
                {timeline && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.35, ease: EASE_OUT }}
                    className="overflow-hidden"
                  >
                    <div className="mt-4 border-t border-white/[0.06] pt-4">
                      <RequestStatusSteps trip={trip} />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </Card>
          </div>

          {trip.confirmation && (!directFlight || repeatReference) && (
            <Card className="order-3 p-4">
              <div className="flex items-start gap-3">
                <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-success/12 text-success">
                  <CircleCheck aria-hidden className="size-5" />
                </span>
                <div className="min-w-0">
                  <h2 className="text-[16px] font-semibold">{wide ? t("Reservation details", "تفاصيل الحجز") : trip.bookingProgress?.test ? t("Test booking confirmed", "تم تأكيد الحجز التجريبي") : t("Booking confirmed", "تم تأكيد الحجز")}</h2>
                  <p dir="auto" className="mt-0.5 text-[13px] text-fg-muted">{trip.confirmation.supplier}</p>
                </div>
              </div>
              {repeatReference && (
                <dl className="mt-4 rounded-2xl bg-white/[0.045] px-4 py-3">
                  <dt className="text-[12px] text-fg-subtle">{t("Supplier reference", "مرجع المورّد")}</dt>
                  <dd dir="ltr" className="mt-0.5 text-[16px] font-semibold tracking-[0.1em] rtl:text-right">{trip.confirmation.reference}</dd>
                </dl>
              )}
              {!directFlight && trip.confirmation.itinerary && (
                <p dir="auto" className="mt-4 whitespace-pre-wrap text-[13.5px] leading-relaxed text-fg-muted">{trip.confirmation.itinerary}</p>
              )}
            </Card>
          )}

          {!wide && (
            <div className="order-3"><TripDocument tripId={trip.id} kind={trip.documentKind ?? (trip.flightBooking?.documentAvailable ? "invoice" : "request")} /></div>
          )}

          {(quote || attachment) && <div className="desk order-4 !p-0 [&_.offer]:!mt-0 [&_h2]:!mt-0">{quote}{attachment}</div>}
          {alert && <div className="order-4">{alert}</div>}

          {(!wide || trip.passportPhotoReceived || (!directFlight && legs.length > 0) || (trip.preferredCurrency && !total)) && <Card className="order-5 p-4">
            <h2 className="text-[16px] font-semibold">{t("Trip details", "تفاصيل الرحلة")}</h2>
            <dl className="mt-4 grid grid-cols-2 gap-x-5 gap-y-4">
              {!wide && <><Fact label={t("Travel date", "تاريخ السفر")}>{shortDate(trip.departure, arabic)}</Fact>
              <Fact label={t("Travellers", "المسافرون")}>{num(trip.travellers)}</Fact>
              {trip.rooms ? <Fact label={t("Rooms", "الغرف")}>{num(trip.rooms)}</Fact> : null}</>}
              {trip.preferredCurrency && <Fact label={trip.bookingProgress ? t("Currency", "العملة") : t("Quote currency", "عملة العرض")}><bdi>{trip.preferredCurrency}</bdi></Fact>}
              <Fact label={t("Requested", "تاريخ الطلب")}>{shortDate(trip.created.slice(0, 10), arabic)}</Fact>
            </dl>
            {!directFlight && legs.length > 0 && (
              <ol className="mt-4 space-y-2">
                {legs.map((leg, index) => (
                  <li key={index} className="flex items-center justify-between gap-3 rounded-2xl bg-white/[0.045] px-3.5 py-2.5 text-[13.5px]">
                    <span className="flex items-center gap-2 font-semibold">
                      <Plane aria-hidden className={cn("size-4 text-fg-subtle", FLIP_RTL)} />
                      <bdi dir="ltr">{leg.from} → {leg.to}</bdi>
                    </span>
                    <span className="text-fg-muted">{shortDate(leg.date, arabic)}</span>
                  </li>
                ))}
              </ol>
            )}
            {trip.passportPhotoReceived && (
              <p className="mt-4 flex items-center gap-2 text-[13px] text-success">
                <CircleCheck aria-hidden className="size-4" />
                {t("Passport photo received", "تم استلام صورة جواز السفر")}
              </p>
            )}
          </Card>}

          {past ? (
            <Card className="order-6 flex flex-wrap items-center justify-between gap-4 p-4">
              <div>
                <h2 className="text-[16px] font-semibold">{t("Travel here again", "سافر إلى هنا مجدداً")}</h2>
                <p className="mt-0.5 text-[13px] text-fg-muted">{t("Start a new request with the same details.", "ابدأ طلباً جديداً بنفس التفاصيل.")}</p>
              </div>
              <Button size="md" variant="secondary" icon={<RotateCcw className="size-4" />} onClick={onRebook}>
                {t("Plan again", "خطط مجدداً")}
              </Button>
            </Card>
          ) : (
            <section aria-labelledby="manage-booking-heading" className="order-6 pt-2">
              <h2 id="manage-booking-heading" className="mb-2.5 px-1 text-[12.5px] font-semibold uppercase tracking-[0.12em] text-fg-subtle">
                {t("Manage booking", "إدارة الحجز")}
              </h2>
              <ManageActions compact={wide} trip={trip} onSelect={setManage} onShare={() => void share()} onMessage={onConversation} />
            </section>
          )}
        </div>

        <div className="trip-side contents">
          {flight ? (
            <div className="order-2">
              <FlightCheckInCard compact={wide} trip={trip} onAssist={() => setManage("checkin")} />
            </div>
          ) : trip.service === "hotel" ? (
            <div className="order-2">
              <StayCheckInCard trip={trip} />
            </div>
          ) : null}

          <Card className="journey-help order-7 p-4">
            <h2 className="text-[16px] font-semibold">{t("Need a hand?", "تحتاج إلى مساعدة؟")}</h2>
            {!wide && <p className="mt-0.5 text-[13px] text-fg-muted">{t("Our travel desk is here before and during your trip.", "مكتب السفر لدينا هنا قبل رحلتك وخلالها.")}</p>}
            <Button block size="md" className="mt-4" onClick={onConversation}>
              {t("Message the travel desk", "راسل مكتب السفر")}
            </Button>
            <div className="mt-2.5 grid grid-cols-2 gap-2.5">
              <a
                href={CONTACT.phoneHref}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.06] text-[13.5px] font-semibold transition-colors hover:bg-white/[0.1]"
              >
                <Phone aria-hidden className="size-4" />
                {t("Call", "اتصال")}
              </a>
              <a
                href={CONTACT.whatsappHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-2xl border border-[#25d366]/25 bg-[#25d366]/10 text-[13.5px] font-semibold text-[#5fe08f] transition-colors hover:bg-[#25d366]/[0.16]"
              >
                <WhatsAppIcon className="size-4" />
                WhatsApp
              </a>
            </div>
          </Card>
        </div>
      </div>

      <ManageSheet
        kind={manage}
        trip={trip}
        onClose={() => setManage(null)}
        onSent={() => {
          setManage(null);
          onRefresh();
        }}
      />
    </Screen>
  );
}
