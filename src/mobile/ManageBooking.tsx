import { useEffect, useState, type ReactNode } from "react";
import { CalendarSync, CircleX, MessageCircle, Share2, Sparkles, UsersRound } from "lucide-react";
import { addDays, TODAY_ISO } from "@/lib/dates";
import { cn } from "@/lib/cn";
import { useI18n, useToast } from "@/state/store";
import { Button } from "@/ui/Button";
import { Calendar } from "@/ui/Calendar";
import { Chip, RadioMark, Stepper, Switch } from "@/ui/Controls";
import { Card, ListRow } from "@/ui/Misc";
import { Sheet } from "@/ui/Overlay";
import { TextArea } from "@/ui/TextArea";
import { api, type Detail } from "./api";
import { flightCheckIn } from "./airlineCheckIn";
import { RowChevron } from "./sections";
import { shortDate, useText } from "./ui";

export type ManageKind = "dates" | "travellers" | "requests" | "cancel" | "checkin";

type Choice = [string, string];
const flightRequests: Choice[] = [
  ["Seat preference", "تفضيل المقعد"],
  ["Extra baggage", "أمتعة إضافية"],
  ["Special meal", "وجبة خاصة"],
  ["Wheelchair or mobility help", "كرسي متحرك أو مساعدة في التنقل"],
  ["Travelling with an infant", "السفر مع رضيع"],
];
const stayRequests: Choice[] = [
  ["Early check-in", "تسجيل وصول مبكر"],
  ["Late check-out", "تسجيل مغادرة متأخر"],
  ["Accessible room", "غرفة مهيأة لذوي الاحتياجات"],
  ["Airport transfer", "التنقل من وإلى المطار"],
  ["Celebrating something special", "احتفال بمناسبة خاصة"],
];
const reasons: Choice[] = [
  ["Change of plans", "تغيّر الخطط"],
  ["Found another option", "وجدت خياراً آخر"],
  ["Visa or document issue", "مشكلة في التأشيرة أو المستندات"],
  ["Health or emergency", "ظرف صحي أو طارئ"],
  ["Something else", "سبب آخر"],
];

function Tile({ icon, title, body, danger, onClick }: { icon: ReactNode; title: string; body: string; danger?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex min-h-[118px] flex-col items-start rounded-[22px] border p-4 text-start transition-colors",
        danger ? "border-danger/15 bg-danger/[0.05] hover:bg-danger/[0.09]" : "border-white/[0.07] bg-white/[0.035] hover:bg-white/[0.06]",
      )}
    >
      <span
        className={cn(
          "grid size-10 place-items-center rounded-[14px] [&_svg]:size-[19px]",
          danger ? "bg-danger/12 text-danger" : "bg-brand-orange/14 text-orange-300",
        )}
      >
        {icon}
      </span>
      <span className={cn("mt-auto block pt-3 text-[14.5px] font-semibold", danger && "text-danger")}>{title}</span>
      <span className="mt-0.5 block text-[12px] leading-snug text-fg-muted">{body}</span>
    </button>
  );
}

/** Self-service changes for a booking. Each one reaches the travel desk as a structured message on the trip. */
export function ManageActions({ trip, compact, onSelect, onShare, onMessage }: {
  trip: Detail;
  compact?: boolean;
  onSelect: (kind: ManageKind) => void;
  onShare: () => void;
  onMessage: () => void;
}) {
  const t = useText();
  const confirmed = Boolean(trip.confirmation || trip.flightBooking || trip.stayBooking);
  return (
    <>
      <div className="journey-actions grid grid-cols-2 gap-2.5">
        <Tile icon={<CalendarSync />} title={t("Change dates", "تغيير التواريخ")} body={t("Ask to move your trip", "اطلب تغيير موعد رحلتك")} onClick={() => onSelect("dates")} />
        <Tile icon={<UsersRound />} title={t("Change travellers", "تغيير المسافرين")} body={t("Add or remove people", "أضف أشخاصاً أو احذفهم")} onClick={() => onSelect("travellers")} />
        <Tile
          icon={<Sparkles />}
          title={t("Special requests", "طلبات خاصة")}
          body={trip.service === "hotel" ? t("Rooms, arrival and extras", "الغرف والوصول والإضافات") : t("Seats, meals and assistance", "المقاعد والوجبات والمساعدة")}
          onClick={() => onSelect("requests")}
        />
        <Tile
          danger
          icon={<CircleX />}
          title={confirmed ? t("Cancel booking", "إلغاء الحجز") : t("Cancel request", "إلغاء الطلب")}
          body={confirmed ? t("We confirm any fees first", "نؤكد أي رسوم أولاً") : t("Withdraw this request", "اسحب هذا الطلب")}
          onClick={() => onSelect("cancel")}
        />
      </div>
      {!compact && <Card className="mt-2.5 divide-y divide-white/[0.06] overflow-hidden">
        <ListRow
          icon={<MessageCircle />}
          title={t("Message the travel desk", "راسل مكتب السفر")}
          subtitle={t("Ask about anything else", "اسأل عن أي شيء آخر")}
          trailing={<RowChevron />}
          onClick={onMessage}
        />
        <ListRow
          icon={<Share2 />}
          title={t("Share booking details", "مشاركة تفاصيل الحجز")}
          subtitle={t("Send to your travel companions", "أرسلها إلى رفاق سفرك")}
          trailing={<RowChevron />}
          onClick={onShare}
        />
      </Card>}
    </>
  );
}

export function ManageSheet({ kind, trip, onClose, onSent }: {
  kind: ManageKind | null;
  trip: Detail;
  onClose: () => void;
  onSent: () => void;
}) {
  const t = useText();
  const { num } = useI18n();
  const toast = useToast();
  // Keep the last kind while the sheet animates closed.
  const [shown, setShown] = useState<ManageKind>(kind ?? "dates");
  if (kind && kind !== shown) setShown(kind);
  const [date, setDate] = useState("");
  const [flexible, setFlexible] = useState(false);
  const [people, setPeople] = useState(trip.travellers);
  const [choices, setChoices] = useState<string[]>([]);
  const [reason, setReason] = useState<number | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!kind) return;
    setDate("");
    setFlexible(false);
    setPeople(trip.travellers);
    setChoices([]);
    setReason(null);
    setNote("");
    setError("");
  }, [kind, trip.travellers]);

  const confirmed = Boolean(trip.confirmation || trip.flightBooking || trip.stayBooking);
  const count = (value: number) => (value === 1 ? t("1 traveller", "مسافر واحد") : t(`${value} travellers`, `${num(value)} مسافرين`));
  // Messages are written in the traveller's language, so the desk replies in kind.
  const tripLine = t(`Trip: ${trip.destination} · ${trip.reference}`, `الرحلة: ${trip.destination} · ${trip.reference}`);
  const noteLine = note.trim() && t(`Note: ${note.trim()}`, `ملاحظة: ${note.trim()}`);
  const arabic = t("en", "ar") === "ar";
  const options = trip.service === "hotel" ? stayRequests : flightRequests;

  const content: Record<ManageKind, { title: string; intro: string; action: string; ready: boolean; lines: (string | false | null | undefined)[] }> = {
    dates: {
      title: t("Change dates", "تغيير التواريخ"),
      intro: t(
        "Choose the date you’d like to travel instead. The travel desk checks availability and any price difference before changing anything.",
        "اختر التاريخ الذي تفضل السفر فيه بدلاً من ذلك. يتحقق مكتب السفر من التوفر وأي فرق في السعر قبل تغيير أي شيء.",
      ),
      action: t("Send date change request", "إرسال طلب تغيير التاريخ"),
      ready: Boolean(date) && date !== trip.departure,
      lines: [
        t("Date change request", "طلب تغيير التاريخ"),
        tripLine,
        t(`Current date: ${shortDate(trip.departure, false)}`, `التاريخ الحالي: ${shortDate(trip.departure, true)}`),
        date && t(`Requested date: ${shortDate(date, false)}`, `التاريخ المطلوب: ${shortDate(date, true)}`),
        flexible && t("My dates are flexible by a few days.", "تواريخي مرنة ببضعة أيام."),
        noteLine,
      ],
    },
    travellers: {
      title: t("Change travellers", "تغيير المسافرين"),
      intro: t(
        "Tell us how many people are travelling now. The desk confirms availability and the new price before updating your booking.",
        "أخبرنا بعدد المسافرين الآن. يؤكد المكتب التوفر والسعر الجديد قبل تحديث حجزك.",
      ),
      action: t("Send traveller change request", "إرسال طلب تغيير المسافرين"),
      ready: people !== trip.travellers,
      lines: [
        t("Traveller change request", "طلب تغيير المسافرين"),
        tripLine,
        t(`Current: ${count(trip.travellers)}`, `الحالي: ${count(trip.travellers)}`),
        t(`Requested: ${count(people)}`, `المطلوب: ${count(people)}`),
        noteLine,
      ],
    },
    requests: {
      title: t("Special requests", "طلبات خاصة"),
      intro: t(
        "Choose anything that would make your trip easier. Requests depend on the supplier and some may have a cost; we’ll confirm before booking them.",
        "اختر ما يجعل رحلتك أسهل. تعتمد الطلبات على المورّد وقد يكون لبعضها تكلفة، وسنؤكد ذلك قبل حجزها.",
      ),
      action: t("Send requests", "إرسال الطلبات"),
      ready: choices.length > 0 || Boolean(note.trim()),
      lines: [
        t("Special requests", "طلبات خاصة"),
        tripLine,
        ...choices.map((choice) => `• ${choice}`),
        noteLine,
      ],
    },
    cancel: {
      title: confirmed ? t("Cancel booking", "إلغاء الحجز") : t("Cancel request", "إلغاء الطلب"),
      intro: confirmed
        ? t(
            "Cancellation terms depend on your supplier. The travel desk will tell you about any fees or refund and nothing is cancelled until you agree.",
            "تعتمد شروط الإلغاء على المورّد. سيخبرك مكتب السفر بأي رسوم أو مبلغ مسترد، ولن يُلغى أي شيء قبل موافقتك.",
          )
        : t(
            "We’ll stop working on this request. If you’ve already paid, the travel desk will contact you about a refund.",
            "سنتوقف عن العمل على هذا الطلب. إذا كنت قد دفعت بالفعل، سيتواصل معك مكتب السفر بشأن استرداد المبلغ.",
          ),
      action: confirmed ? t("Request cancellation", "طلب الإلغاء") : t("Cancel this request", "إلغاء هذا الطلب"),
      ready: reason !== null,
      lines: [
        confirmed ? t("Cancellation request", "طلب إلغاء") : t("Please cancel this request", "يرجى إلغاء هذا الطلب"),
        tripLine,
        reason !== null && t(`Reason: ${reasons[reason][0]}`, `السبب: ${reasons[reason][1]}`),
        noteLine,
        confirmed && t("Please confirm any fees or refund before cancelling.", "يرجى تأكيد أي رسوم أو مبلغ مسترد قبل الإلغاء."),
      ],
    },
    checkin: (() => {
      const status = flightCheckIn(trip);
      const route = status.leg.from && status.leg.to ? `${status.leg.from} → ${status.leg.to}` : "";
      return {
        title: t("Help with check-in", "المساعدة في تسجيل الوصول"),
        intro: t(
          "Ask the travel desk to check you in or send your boarding passes when check-in opens.",
          "اطلب من مكتب السفر تسجيل وصولك أو إرسال بطاقات الصعود عند فتح باب تسجيل الوصول.",
        ),
        action: t("Ask for check-in help", "طلب المساعدة في تسجيل الوصول"),
        ready: true,
        lines: [
          t("Check-in help", "المساعدة في تسجيل الوصول"),
          tripLine,
          t(
            `Flight: ${route ? `${route} on ` : ""}${shortDate(status.leg.date, false)}`,
            `الرحلة: ${route ? `${route} في ` : ""}${shortDate(status.leg.date, true)}`,
          ),
          status.airlineName && t(`Airline: ${status.airlineName}`, `شركة الطيران: ${status.airlineName}`),
          status.reference && t(`Booking reference: ${status.reference}`, `مرجع الحجز: ${status.reference}`),
          t("Please help me check in and send my boarding passes.", "يرجى مساعدتي في تسجيل الوصول وإرسال بطاقات الصعود."),
          noteLine,
        ],
      };
    })(),
  };
  const current = content[shown];

  async function send() {
    setBusy(true);
    setError("");
    try {
      await api(`trips/${trip.id}/messages`, { body: current.lines.filter(Boolean).join("\n").slice(0, 1000) });
      toast(t("Sent to the travel desk. We’ll reply in your conversation.", "تم الإرسال إلى مكتب السفر. سنرد في محادثتك."));
      onSent();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet
      open={Boolean(kind)}
      onClose={onClose}
      title={current.title}
      label={current.title}
      footer={
        <Button block variant={shown === "cancel" ? "danger" : "primary"} disabled={!current.ready} loading={busy} onClick={() => void send()}>
          {current.action}
        </Button>
      }
    >
      <div className="space-y-5 pb-1">
        <p className="text-[14px] leading-relaxed text-fg-muted">{current.intro}</p>

        {shown === "dates" && (
          <>
            <p className="flex flex-wrap items-center gap-2 text-[13px] text-fg-muted">
              {t("Current date", "التاريخ الحالي")}
              <span className="inline-flex h-8 items-center rounded-full border border-white/10 bg-white/[0.04] px-3 font-medium text-fg">
                {shortDate(trip.departure, arabic)}
              </span>
            </p>
            <Card className="p-4">
              <Calendar mode="single" start={date || undefined} min={addDays(TODAY_ISO, 1)} max={addDays(TODAY_ISO, 730)} onChange={setDate} />
            </Card>
            <p aria-live="polite" className="text-[13.5px] text-fg-muted">
              {date ? (
                <>
                  {t("New date:", "التاريخ الجديد:")} <strong className="font-semibold text-fg">{shortDate(date, arabic)}</strong>
                </>
              ) : (
                t("Choose a new date above.", "اختر تاريخاً جديداً أعلاه.")
              )}
            </p>
            <label className="flex items-center justify-between gap-4 rounded-2xl bg-white/[0.04] px-4 py-3">
              <span className="text-[14.5px] font-medium">{t("My dates are flexible", "تواريخي مرنة")}</span>
              <Switch checked={flexible} onChange={setFlexible} label={t("My dates are flexible", "تواريخي مرنة")} />
            </label>
          </>
        )}

        {shown === "travellers" && (
          <div className="flex items-center justify-between gap-4 rounded-2xl bg-white/[0.04] px-4 py-3.5">
            <span>
              <span className="block text-[15px] font-medium">{t("Travellers", "المسافرون")}</span>
              <span className="mt-0.5 block text-[12.5px] text-fg-muted">{t(`Currently ${trip.travellers}`, `حالياً ${num(trip.travellers)}`)}</span>
            </span>
            <Stepper value={people} onChange={setPeople} min={1} max={9} label={t("Travellers", "المسافرون")} />
          </div>
        )}

        {shown === "requests" && (
          <div className="flex flex-wrap gap-2">
            {options.map(([en, ar]) => {
              const value = arabic ? ar : en;
              const selected = choices.includes(value);
              return (
                <Chip
                  key={en}
                  selected={selected}
                  onClick={() => setChoices((list) => (selected ? list.filter((item) => item !== value) : [...list, value]))}
                >
                  {value}
                </Chip>
              );
            })}
          </div>
        )}

        {shown === "cancel" && (
          <div role="radiogroup" aria-label={t("Reason for cancelling", "سبب الإلغاء")} className="space-y-2">
            {reasons.map(([en, ar], index) => (
              <button
                key={en}
                type="button"
                role="radio"
                aria-checked={reason === index}
                onClick={() => setReason(index)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-start text-[14.5px] transition-colors",
                  reason === index ? "border-brand-orange/50 bg-brand-orange/[0.08]" : "border-white/[0.07] bg-white/[0.03] hover:bg-white/[0.05]",
                )}
              >
                <RadioMark checked={reason === index} />
                {arabic ? ar : en}
              </button>
            ))}
          </div>
        )}

        <TextArea
          label={shown === "checkin" ? t("Seat or other preferences (optional)", "تفضيلات المقعد أو غيرها (اختياري)") : t("Anything else we should know? (optional)", "هل هناك ما يجب أن نعرفه؟ (اختياري)")}
          value={note}
          onChange={setNote}
          maxLength={500}
          rows={3}
        />
        {error && <p role="alert" className="rounded-2xl bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p>}
      </div>
    </Sheet>
  );
}
