import { Check, CircleAlert, TicketsPlane } from "lucide-react";
import type { ApplicationStatus } from "@/data/types";
import { cn } from "@/lib/cn";
import { StatusProgress } from "@/screens/services/status";
import { StatusCard } from "@/screens/support/StatusCard";
import { Flag } from "@/ui/Flag";
import type { Detail } from "./api";
import { progressFor, received, type Progress, type StatusUpdate } from "./requestProgress";
import { services, useText } from "./ui";

export { listedApplicationStage, progressFor } from "./requestProgress";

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
    label: progress.label === received ? ["Submitted", "تم الإرسال"] as Progress["label"] : progress.label,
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
