import { Capacitor } from "@capacitor/core";
import { Download, FileText, Mail } from "lucide-react";
import { useState } from "react";
import { api, apiBlob, type DocumentKind } from "./api";
import { openExternal, publicAppUrl, systemShare } from "./external";
import { useWideWeb } from "./webLayout";
import { useText } from "./ui";

export function TripDocument({ tripId, kind = "invoice" }: { tripId: string; kind?: DocumentKind }) {
  const t = useText();
  const wide = useWideWeb();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const route = `trips/${tripId}/document`;
  const titles: Record<DocumentKind, string> = {
    invoice: t("Confirmation and invoice", "تأكيد الحجز والفاتورة"),
    booking: t("Booking confirmation", "تأكيد الحجز"),
    application: t("Application summary", "ملخص الطلب"),
    receipt: t("Payment receipt", "إيصال الدفع"),
    request: t("Request summary", "ملخص الطلب"),
    review: t("Service summary", "ملخص الخدمة"),
  };
  const title = titles[kind];
  const label = t(`Download ${title.toLowerCase()} (PDF)`, `تنزيل ${title} (PDF)`);
  const style = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-current px-4 py-2 text-sm font-semibold text-orange-200 hover:bg-orange-200/10";
  const [mail, setMail] = useState<"idle" | "sending" | "sent" | "error">("idle");
  async function emailLink() {
    setMail("sending");
    try {
      await api(`${route}/email`, {});
      setMail("sent");
    } catch {
      setMail("error");
    }
  }
  const email = <>
    <button type="button" className={style} onClick={() => void emailLink()} disabled={mail === "sending" || mail === "sent"} aria-live="polite">
      <Mail size={16} aria-hidden />
      {mail === "sending" ? t("Sending…", "جارٍ الإرسال…") : mail === "sent" ? t("Link sent", "تم إرسال الرابط") : t("Email me a link", "أرسل الرابط إلى بريدي")}
    </button>
    {mail === "error" && <span className="w-full text-sm" role="alert">{t("Email unavailable. Try again later or download the PDF.", "تعذر إرسال البريد. حاول لاحقًا أو نزّل ملف PDF.")}</span>}
  </>;
  if (!Capacitor.isNativePlatform()) {
    const url = `/api/${route}.pdf`;
    if (wide) return (
      <div className="journey-doc" role="group" aria-label={t("Travel documents", "مستندات السفر")}>
        <FileText aria-hidden />
        <strong>{title}</strong>
        {email}
        <a href={`${url}?view=1`} target="_blank" rel="noopener noreferrer">{t("View PDF", "عرض PDF")}</a>
        <a href={url} aria-label={label}><Download aria-hidden />{t("Download PDF", "تنزيل PDF")}</a>
      </div>
    );
    return (
      <div className="my-3 space-y-2" role="group" aria-label={title}>
        <p className="text-sm font-semibold">{title}</p>
        <div className="flex flex-wrap gap-2">
          <a className={style} href={`${url}?view=1`} target="_blank" rel="noopener noreferrer">
            <FileText size={17} aria-hidden />{t("View PDF", "عرض PDF")}
          </a>
          <a className={style} href={url} aria-label={label}>
            <Download size={17} aria-hidden />{t("Download PDF", "تنزيل PDF")}
          </a>
          {email}
        </div>
      </div>
    );
  }
  async function save() {
    setBusy(true);
    setError("");
    try {
      const file = new File([await apiBlob(route)], `Cross-World-${tripId}.pdf`, { type: "application/pdf" });
      if (await systemShare({ files: [file] }) === "unavailable") {
        await openExternal(`${publicAppUrl()}/#trip/${tripId}`);
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("Please try again.", "يرجى المحاولة مرة أخرى."));
    } finally {
      setBusy(false);
    }
  }
  return <div className="my-3"><button type="button" disabled={busy} className={style} onClick={() => void save()}><Download size={17} aria-hidden />{label}</button>
    <div className="mt-2">{email}</div>
    {error && <p role="alert">{error}</p>}</div>;
}
