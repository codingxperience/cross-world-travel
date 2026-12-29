import type { DeskStage, Detail } from "./api";

type Label = [string, string];
export const received: Label = ["Request received", "تم استلام الطلب"];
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
export type Progress = { label: Label; steps: Step[]; active: number; declined?: boolean; note?: string };
export type StatusUpdate = Detail["statusHistory"][number];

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

  const direct = trip.bookingProgress;
  const confirmed = visibleAt(trip.confirmation?.created);
  const confirmedLabel: Label = direct?.test
    ? ["Test booking confirmed", "تم تأكيد الحجز التجريبي"]
    : ["Booking confirmed", "تم تأكيد الحجز"];
  if (direct) {
    const booked = visibleAt(direct.bookedAt) || confirmed;
    const steps: Step[] = [
      { label: ["Checkout started", "بدء الدفع"], at: visibleAt(direct.startedAt) },
      { label: direct.test ? ["Test payment verified", "تم التحقق من الدفع التجريبي"] : ["Payment verified", "تم التحقق من الدفع"], at: visibleAt(direct.paidAt) },
      { label: trip.service === "flight" ? ["Airline booking started", "بدء الحجز مع شركة الطيران"] : ["Hotel booking started", "بدء حجز الفندق"], at: visibleAt(direct.bookingStartedAt) },
      { label: confirmedLabel, at: booked },
    ];
    // Older orders may have only a confirmation. Never invent a payment timestamp.
    const last = steps.reduce((index, step, i) => step.at ? i : index, -1);
    const milestones = steps.filter((step, i) => step.at || i > last);
    const review = !asOf && direct.needsReview;
    const label = booked ? confirmedLabel : review ? stageLabels.review
      : latest ? stageLabels[latest.stage] : steps[last]?.label ?? received;
    return { label, steps: milestones, active: booked || review ? -1 : milestones.findIndex(step => !step.at), note: latest?.note };
  }

  const quote = trip.quote;
  if (!quote && confirmed) {
    return { label: confirmedLabel, steps: [created, { label: confirmedLabel, at: confirmed }], active: -1, note: latest?.note };
  }
  const issued = visibleAt(quote?.issuedAt);
  const accepted = visibleAt(quote?.acceptedAt);
  const payment = quote?.payment;
  const paid = visibleAt(payment?.paidAt);
  const paidLabel: Label = payment?.test ? ["Test payment verified", "تم التحقق من الدفع التجريبي"] : ["Payment received", "تم استلام الدفع"];
  const steps: Step[] = [
    created,
    { label: ["Quote issued", "تم إصدار العرض"], at: issued },
    payment ? { label: paidLabel, at: paid } : { label: ["Quote accepted", "تم قبول العرض"], at: accepted },
    { label: confirmedLabel, at: confirmed },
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
