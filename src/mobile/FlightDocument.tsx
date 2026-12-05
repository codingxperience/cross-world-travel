import { Capacitor } from "@capacitor/core";
import { Download } from "lucide-react";
import { useState } from "react";
import { apiBlob } from "./api";
import { openExternal, publicAppUrl, systemShare } from "./external";
import { useText } from "./ui";

export function FlightDocument({ tripId }: { tripId: string }) {
  const t = useText();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const route = `trips/${tripId}/flight-document`;
  const label = t("Download confirmation and invoice (PDF)", "تنزيل تأكيد الحجز والفاتورة (PDF)");
  const style = "my-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-current px-4 py-2 text-sm font-semibold text-orange-200";
  if (!Capacitor.isNativePlatform()) {
    return <a className={style} href={`/api/${route}`} download><Download size={17} aria-hidden />{label}</a>;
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
  return <div><button type="button" disabled={busy} className={style} onClick={() => void save()}><Download size={17} aria-hidden />{label}</button>
    {error && <p role="alert">{error}</p>}</div>;
}
