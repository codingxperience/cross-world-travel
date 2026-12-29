import { Capacitor } from "@capacitor/core";
import { Download, FileText } from "lucide-react";
import { useState } from "react";
import { apiBlob } from "./api";
import { openExternal, publicAppUrl, systemShare } from "./external";
import { useWideWeb } from "./webLayout";
import { useText } from "./ui";

export function FlightDocument({ tripId }: { tripId: string }) {
  const t = useText();
  const wide = useWideWeb();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const route = `trips/${tripId}/flight-document`;
  const label = t("Download confirmation and invoice (PDF)", "تنزيل تأكيد الحجز والفاتورة (PDF)");
  const style = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-current px-4 py-2 text-sm font-semibold text-orange-200 hover:bg-orange-200/10";
  if (!Capacitor.isNativePlatform()) {
    const url = `/api/${route}.pdf`;
    if (wide) return (
      <div className="journey-doc" role="group" aria-label={t("Travel documents", "مستندات السفر")}>
        <FileText aria-hidden />
        <strong>{t("Confirmation and invoice", "تأكيد الحجز والفاتورة")}</strong>
        <a href={`${url}?view=1`} target="_blank" rel="noopener noreferrer">{t("View PDF", "عرض PDF")}</a>
        <a href={url} aria-label={label}><Download aria-hidden />{t("Download PDF", "تنزيل PDF")}</a>
      </div>
    );
    return (
      <div className="my-3 space-y-2" role="group" aria-label={t("Confirmation and invoice", "تأكيد الحجز والفاتورة")}>
        <p className="text-sm font-semibold">{t("Confirmation and invoice", "تأكيد الحجز والفاتورة")}</p>
        <div className="flex flex-wrap gap-2">
          <a className={style} href={`${url}?view=1`} target="_blank" rel="noopener noreferrer">
            <FileText size={17} aria-hidden />{t("View PDF", "عرض PDF")}
          </a>
          <a className={style} href={url} aria-label={label}>
            <Download size={17} aria-hidden />{t("Download PDF", "تنزيل PDF")}
          </a>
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
    {error && <p role="alert">{error}</p>}</div>;
}
