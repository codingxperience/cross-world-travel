import type { ReactNode } from "react";
import { ArrowUpRight, BedDouble, Copy, DoorClosed, DoorOpen, Info, KeyRound, TicketCheck } from "lucide-react";
import { cn } from "@/lib/cn";
import { useI18n, useToast } from "@/state/store";
import { Button, IconButton } from "@/ui/Button";
import { Badge, Card } from "@/ui/Misc";
import type { Detail } from "./api";
import { flightCheckIn, hostOf } from "./airlineCheckIn";
import { copyText, openExternal } from "./external";
import { shortDate, today, useText } from "./ui";

function Reference({ label, value }: { label: string; value: string }) {
  const t = useText();
  const toast = useToast();
  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl bg-white/[0.045] px-4 py-3">
      <div className="min-w-0">
        <p className="text-[12px] text-fg-subtle">{label}</p>
        <p dir="ltr" className="mt-0.5 break-all text-[18px] font-semibold tracking-[0.14em] rtl:text-right">{value}</p>
      </div>
      <IconButton
        size="sm"
        label={t("Copy reference", "نسخ المرجع")}
        onClick={() => void copyText(value).then((copied) => copied && toast(t("Reference copied", "تم نسخ المرجع")))}
      >
        <Copy />
      </IconButton>
    </div>
  );
}

function Tip({ children }: { children: ReactNode }) {
  return (
    <p className="mt-4 flex gap-2.5 border-t border-white/[0.06] pt-4 text-[12.5px] leading-relaxed text-fg-muted">
      <Info aria-hidden className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
      <span>{children}</span>
    </p>
  );
}

/** Online check-in for a flight: when it opens, the airline's own check-in page and the reference to use there. */
export function FlightCheckInCard({ trip, compact, onAssist }: { trip: Detail; compact?: boolean; onAssist: () => void }) {
  const t = useText();
  const arabic = t("en", "ar") === "ar";
  const status = flightCheckIn(trip);
  const { state, leg, airline } = status;
  const date = shortDate(leg.date, arabic);
  const route = leg.from && leg.to ? `${leg.from} → ${leg.to}` : null;
  const airlineName = airline?.name ?? status.airlineName;
  const sandbox = compact && trip.bookingProgress?.test;
  const active = state === "open" || state === "soon" || state === "upcoming";

  const badge = {
    awaiting: <Badge>{t("After confirmation", "بعد التأكيد")}</Badge>,
    upcoming: <Badge>{t("Not open yet", "لم يُفتح بعد")}</Badge>,
    soon: <Badge tone="warning">{t("Opens soon", "يُفتح قريباً")}</Badge>,
    open: <Badge tone="success" dot>{t("Open now", "مفتوح الآن")}</Badge>,
    departed: <Badge>{t("Departed", "غادرت الرحلة")}</Badge>,
  }[state];
  const explanation = {
    awaiting: t(
      "Online check-in becomes available once the travel desk confirms your booking.",
      "يصبح تسجيل الوصول عبر الإنترنت متاحاً بعد أن يؤكد مكتب السفر حجزك.",
    ),
    upcoming: t(
      `Airlines usually open online check-in 24 to 48 hours before departure. Your flight is on ${date}.`,
      `تفتح شركات الطيران عادةً تسجيل الوصول عبر الإنترنت قبل ٢٤ إلى ٤٨ ساعة من المغادرة. رحلتك في ${date}.`,
    ),
    soon: t(
      `Check-in should open within the next day. Your flight is on ${date}.`,
      `من المتوقع أن يُفتح تسجيل الوصول خلال اليوم القادم. رحلتك في ${date}.`,
    ),
    open: t("Check in now to choose your seat and get your boarding pass.", "سجّل وصولك الآن لاختيار مقعدك والحصول على بطاقة الصعود."),
    departed: t("This flight has departed. We hope you had a wonderful trip.", "غادرت هذه الرحلة. نتمنى أن تكون قد استمتعت برحلتك."),
  }[state];

  return (
    <Card className="p-4">
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "grid size-11 shrink-0 place-items-center rounded-[14px]",
            state === "open" ? "bg-success/12 text-success" : state === "soon" ? "bg-warning/12 text-warning" : "bg-white/[0.06] text-fg-muted",
          )}
        >
          <TicketCheck aria-hidden className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[16px] font-semibold">{t("Online check-in", "تسجيل الوصول عبر الإنترنت")}</h2>
            {sandbox ? <Badge tone="warning">{t("Test only", "تجريبي")}</Badge> : badge}
          </div>
          <p className="mt-0.5 text-[12.5px] text-fg-muted">
            {route && <bdi dir="ltr">{route}</bdi>}
            {route && " · "}
            {date}
          </p>
        </div>
      </div>
      <p className="mt-3.5 text-[13.5px] leading-relaxed text-fg-muted">{sandbox ? t("This is a sample reservation. No ticket was issued and check-in is unavailable.", "هذا حجز تجريبي. لم تصدر تذكرة ولا يتوفر تسجيل الوصول.") : explanation}</p>

      {status.reference && state !== "departed" && (
        <div className="mt-4">
          <Reference
            label={airlineName ? t(`${airlineName} booking reference`, `مرجع الحجز لدى ${airlineName}`) : t("Booking reference", "مرجع الحجز")}
            value={status.reference}
          />
        </div>
      )}

      {!sandbox && state === "awaiting" && (
        <Button block variant="secondary" disabled className="mt-4">
          {t("Check in online", "سجّل الوصول عبر الإنترنت")}
        </Button>
      )}
      {!sandbox && active && airline && (
        <>
          <Button
            block
            variant={state === "open" ? "primary" : "secondary"}
            className="mt-4"
            iconEnd={<ArrowUpRight aria-hidden className="size-[18px]" />}
            onClick={() => void openExternal(airline.url)}
          >
            {t(`Check in with ${airline.name}`, `سجّل الوصول لدى ${airline.name}`)}
          </Button>
          <p className="mt-2 text-center text-[11.5px] text-fg-subtle">
            {t(
              `Opens ${hostOf(airline.url)} · you’ll need your booking reference and surname`,
              `يفتح ${hostOf(airline.url)} · ستحتاج إلى مرجع الحجز واسم العائلة`,
            )}
          </p>
          <button
            type="button"
            onClick={onAssist}
            className="mx-auto mt-3 block text-[13px] font-semibold text-orange-300 transition-colors hover:text-orange-200"
          >
            {t("Prefer us to do it? Ask the travel desk", "تفضّل أن نقوم بذلك؟ اطلب من مكتب السفر")}
          </button>
        </>
      )}
      {!sandbox && active && !airline && (
        <Button block variant={state === "open" ? "primary" : "secondary"} className="mt-4" onClick={onAssist}>
          {t("Ask the travel desk to check you in", "اطلب من مكتب السفر تسجيل وصولك")}
        </Button>
      )}

      {!sandbox && state !== "departed" && (
        <Tip>
          {t(
            "At the airport, allow at least 3 hours before international flights and bring the passport you booked with.",
            "في المطار، احرص على الوصول قبل ٣ ساعات على الأقل من الرحلات الدولية واحمل جواز السفر الذي حجزت به.",
          )}
        </Tip>
      )}
    </Card>
  );
}

function Moment({ icon, label, date, time }: { icon: ReactNode; label: string; date: string; time?: string | null }) {
  return (
    <div className="rounded-2xl bg-white/[0.045] px-3.5 py-3">
      <p className="flex items-center gap-1.5 text-[12px] text-fg-subtle [&_svg]:size-3.5">
        {icon}
        {label}
      </p>
      <p className="mt-1 text-[14.5px] font-semibold">{date}</p>
      {time && <p className="mt-0.5 text-[12px] text-fg-muted">{time}</p>}
    </div>
  );
}

/** Hotel arrival: check-in and check-out times, key collection and the reference to show at reception. */
export function StayCheckInCard({ trip }: { trip: Detail }) {
  const t = useText();
  const { num } = useI18n();
  const arabic = t("en", "ar") === "ar";
  const stay = trip.stayBooking;
  const arrival = stay?.checkIn ?? trip.departure;
  const days = Math.round((Date.parse(arrival + "T00:00:00Z") - Date.parse(today() + "T00:00:00Z")) / 86_400_000);
  const confirmed = Boolean(stay || trip.confirmation);
  const name = stay?.accommodation || trip.confirmation?.supplier || null;
  const reference = stay?.reference || trip.confirmation?.reference || null;
  const after = stay?.checkInAfter?.slice(0, 5);
  const before = stay?.checkInBefore?.slice(0, 5);
  const arrivalWindow = after && before
    ? t(`From ${after} to ${before}`, `من ${after} إلى ${before}`)
    : after
      ? t(`From ${after}`, `ابتداءً من ${after}`)
      : before
        ? t(`By ${before}`, `قبل ${before}`)
        : null;
  const countdown = days < 0 ? null : days === 0 ? t("Today", "اليوم") : days === 1 ? t("Tomorrow", "غداً") : t(`In ${days} days`, `بعد ${num(days)} يوماً`);

  return (
    <Card className="p-4">
      <div className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-[14px] bg-white/[0.06] text-fg-muted">
          <BedDouble aria-hidden className="size-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[16px] font-semibold">{t("Hotel check-in", "تسجيل الوصول في الفندق")}</h2>
            {countdown && <Badge tone={days <= 1 ? "success" : "neutral"} dot={days <= 1}>{countdown}</Badge>}
          </div>
          {name && <p dir="auto" className="mt-0.5 truncate text-[12.5px] text-fg-muted">{name}</p>}
        </div>
      </div>

      {confirmed ? (
        <>
          <div className={cn("mt-4 grid gap-2.5", stay && "grid-cols-2")}>
            <Moment icon={<DoorOpen aria-hidden />} label={t("Check-in", "تسجيل الوصول")} date={shortDate(arrival, arabic)} time={arrivalWindow} />
            {stay && (
              <Moment
                icon={<DoorClosed aria-hidden />}
                label={t("Check-out", "تسجيل المغادرة")}
                date={shortDate(stay.checkOut, arabic)}
                time={stay.checkOutBefore ? t(`By ${stay.checkOutBefore.slice(0, 5)}`, `قبل ${stay.checkOutBefore.slice(0, 5)}`) : null}
              />
            )}
          </div>
          {stay?.keyCollection && (
            <div className="mt-2.5 flex gap-3 rounded-2xl bg-white/[0.045] px-3.5 py-3">
              <KeyRound aria-hidden className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
              <div className="min-w-0">
                <p className="text-[12px] text-fg-subtle">{t("Key collection", "استلام المفتاح")}</p>
                <p dir="auto" className="mt-0.5 text-[13.5px] leading-relaxed">{stay.keyCollection}</p>
              </div>
            </div>
          )}
          {reference && (
            <div className="mt-2.5">
              <Reference label={t("Booking reference", "مرجع الحجز")} value={reference} />
            </div>
          )}
          <Tip>
            {t(
              "At reception, show your booking reference and the passport you booked with.",
              "في مكتب الاستقبال، أظهر مرجع الحجز وجواز السفر الذي حجزت به.",
            )}
          </Tip>
        </>
      ) : (
        <p className="mt-3.5 text-[13.5px] leading-relaxed text-fg-muted">
          {t(
            "Your arrival details and booking reference will appear here once your stay is confirmed.",
            "ستظهر هنا تفاصيل وصولك ومرجع الحجز بعد تأكيد إقامتك.",
          )}
        </p>
      )}
    </Card>
  );
}
