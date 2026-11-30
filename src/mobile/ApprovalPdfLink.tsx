import { Download, FileText } from "lucide-react";
import { useI18n } from "@/state/store";

export function ApprovalPdfLink({ route }: { route: string }) {
  const { L } = useI18n();
  return (
    <a
      href={`/api/${route}`}
      download
      className="my-2 flex items-center gap-3 rounded-xl border border-white/10 bg-ink-850/80 px-3 py-2.5 text-[13px] font-semibold text-orange-200 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-orange-300"
    >
      <FileText className="size-5 shrink-0" aria-hidden />
      <span className="flex-1">{L({ en: "Download Egypt approval PDF", ar: "تنزيل ملف الموافقة الأمنية لمصر" })}</span>
      <Download className="size-4 shrink-0" aria-hidden />
    </a>
  );
}
