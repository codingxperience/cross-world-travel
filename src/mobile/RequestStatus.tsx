import { Check, CircleAlert, TicketsPlane } from "lucide-react";
import type { ApplicationStatus } from "@/data/types";
import { cn } from "@/lib/cn";
import { StatusProgress } from "@/screens/services/status";
import { StatusCard } from "@/screens/support/StatusCard";
import { Flag } from "@/ui/Flag";
import type { DeskStage, Detail } from "./api";
import { services, useText } from "./ui";

type Label = [string, string];
const received: Label = ["Request received", "تم استلام الطلب"];
const stageLabels: Record<DeskStage, Label> = {
  reviewing: ["Travel desk reviewing", "مكتب السفر يراجع الطلب"],
  waiting: ["Waiting for traveller", "بانتظار رد المسافر"],
  documents: ["Documents verified", "تم التحقق من المستندات"],
  review: ["Under review", "قيد المراجعة"],
  approved: ["Approved", "تمت الموافقة"],
  declined: ["Not approved", "لم تتم الموافقة"],
};

export function listedApplicationStage(trip: Pick<Detail, "service" | "applicationStage">) {
  if (trip.service !== "approval" && trip.service !== "visa") return null;
  return trip.applicationStage ? stageLabels[trip.applicationStage] : ["Submitted", "تم الإرسال"] as Label;
}

type Step = { label: Label; at?: string | null };
type Progress = { label: Label; steps: Step[]; active: number; declined?: boolean; note?: string };
type StatusUpdate = Detail["statusHistory"][number];

export function progressFor(trip: Detail, asOf?: StatusUpdate): Progress {
  const history = (trip.statusHistory ?? []).filter((update) => !asOf || update.id < asOf.id);
  if (asOf) history.push(asOf);
  const latest = history.at(-1);
  const stamps = Object.fromEntries(history.map((update) => [update.stage, update.at]));
  const created = { label: received, at: trip.created };
  const cutoff = asOf ? Date.parse(asOf.at) : Infinity;
  const visibleAt = (at: string | null | undefined) => at && Date.parse(at) <= cutoff ? at : null;

  if (trip.service === "approval" || trip.service === "visa") {
    const declined = latest?.stage === "declined";
    const decision = latest?.stage === "approved" || declined ? latest.at : undefined;
    const steps = [
      created,
      { label: stageLabels.documents, at: stamps.documents },
      { label: stageLabels.review, at: stamps.review },
      { label: declined ? stageLabels.declined : stageLabels.approved, at: decision },
    ];
    return { label: latest ? stageLabels[latest.stage] : received, steps, active: latest?.stage === "review" ? 2 : -1, declined, note: latest?.note };
  }

  const quote = trip.quote;
  const issued = visibleAt(quote?.issuedAt);
  const accepted = visibleAt(quote?.acceptedAt);
  const payment = quote?.payment;
  const paid = visibleAt(payment?.paidAt);
  const confirmed = visibleAt(trip.confirmation?.created);
  const paidLabel: Label = payment?.test ? ["Test payment verified", "تم التحقق من الدفع التجريبي"] : ["Payment received", "تم استلام الدفع"];
  const steps: Step[] = [
    created,
    { label: ["Quote issued", "تم إصدار العرض"], at: issued },
    payment ? { label: paidLabel, at: paid } : { label: ["Quote accepted", "تم قبول العرض"], at: accepted },
    { label: ["Booking confirmed", "تم تأكيد الحجز"], at: confirmed },
  ];
  const recent = latest && (asOf || Date.parse(latest.at) > Date.parse(paid || accepted || issued || trip.created));
  const label: Label = confirmed ? steps[3].label
    : recent ? stageLabels[latest.stage]
    : paid ? paidLabel
    : accepted && payment && !quote?.expired ? ["Awaiting payment", "بانتظار الدفع"]
    : (accepted || issued) && quote?.expired ? ["Quote expired", "انتهت صلاحية العرض"]
    : accepted ? ["Quote accepted", "تم قبول العرض"]
    : issued ? ["Quote ready", "عرض السعر جاهز"]
    : latest ? stageLabels[latest.stage] : received;
  return { label, steps, active: accepted && payment && !paid && !quote?.expired ? 2 : -1, note: latest?.note };
}

export function Segments({ progress }: { progress: Progress }) {
  const t = useText();
  return (
    <>
      <div className="flex gap-1.5" aria-hidden>
        {progress.steps.map((step, index, steps) => (
          <span key={step.label[0]} className={cn("h-1 flex-1 rounded-full", index === steps.length - 1 && progress.declined
            ? "bg-danger" : index === progress.active
              ? "bg-warning" : step.at ? "bg-success" : "bg-white/10")} />
        ))}
      </div>
      <p className="mt-2 text-[12px] leading-snug text-fg-muted">{t(...progress.label)}</p>
    </>
  );
}

export function approvalStatus(trip: Detail, update?: StatusUpdate) {
  const progress = progressFor(trip, update);
  const [submitted, documents, review, approved] = progress.steps;
  const status: ApplicationStatus = approved.at ? "approved" : review.at ? "review" : documents.at ? "documents" : "submitted";
  const stamps = {
    submitted: Date.parse(trip.created),
    documents: documents.at ? Date.parse(documents.at) : undefined,
    review: review.at ? Date.parse(review.at) : undefined,
    approved: approved.at ? Date.parse(approved.at) : undefined,
  };
  return {
    status,
    stamps,
    label: progress.label === received ? [ "Submitted", "تم الإرسال" ] as Label : progress.label,
    updatedAt: Date.parse(update?.at ?? trip.statusHistory?.at(-1)?.at ?? submitted.at ?? trip.created),
    note: progress.note,
    declined: Boolean(progress.declined),
  };
}

export function RequestStatusCard({ trip, onOpen, update }: { trip: Detail; onOpen: () => void; update?: StatusUpdate }) {
  const t = useText();
  const approval = trip.service === "approval" ? approvalStatus(trip, update) : null;
  return (
    <StatusCard
      className={approval ? "" : "w-[260px]"}
      icon={trip.service === "approval" ? <Flag code="eg" className="size-7" /> : <TicketsPlane aria-hidden className="size-5 shrink-0 text-orange-200" />}
      title={approval ? t(...services.approval) : trip.destination}
      reference={trip.reference}
      progress={approval
        ? <StatusProgress status={approval.status} stamps={approval.stamps} label={t(...approval.label)} declined={approval.declined} />
        : <Segments progress={progressFor(trip, update)} />}
      action={t("View status", "عرض الحالة")}
      onOpen={onOpen}
    />
  );
}

/** Every milestone of a request, with when it happened and the desk's latest note. */
export function RequestStatusSteps({ trip }: { trip: Detail }) {
  const t = useText();
  const progress = progressFor(trip);
  const format = new Intl.DateTimeFormat(t("en-GB", "ar"), { dateStyle: "medium", timeStyle: "short" });
  return (
    <div>
      <ol className="space-y-4">
        {progress.steps.map((step, index, steps) => {
          const declined = progress.declined && index === steps.length - 1;
          return (
            <li key={step.label[0]} className="flex gap-3">
              <span className={cn("grid size-7 shrink-0 place-items-center rounded-full", declined ? "bg-danger/15 text-danger" : step.at ? "bg-success/15 text-success" : index === progress.active ? "bg-warning/15 text-warning" : "bg-white/5 text-fg-subtle")}>
                {declined ? <CircleAlert aria-hidden className="size-4" /> : step.at ? <Check aria-hidden className="size-4" /> : <span aria-hidden className="size-1.5 rounded-full bg-current" />}
              </span>
              <div>
                <p className="text-sm font-medium">{t(...step.label)}</p>
                {step.at && <time dateTime={step.at} className="text-xs text-fg-muted">{format.format(new Date(step.at))}</time>}
              </div>
            </li>
          );
        })}
      </ol>
      {progress.note && (
        <div className="mt-4 rounded-2xl bg-white/5 px-4 py-3">
          <p className="text-[11.5px] font-semibold uppercase tracking-[0.1em] text-fg-subtle">{t("Latest desk note", "آخر ملاحظة من المكتب")}</p>
          <p className="mt-1 text-sm leading-relaxed text-fg-muted" dir="auto">{progress.note}</p>
        </div>
      )}
    </div>
  );
}
