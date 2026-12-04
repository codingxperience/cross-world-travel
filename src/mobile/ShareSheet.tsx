import { useState, type ReactNode } from "react";
import { Check, Copy, Mail, MessageSquareText, Share2 } from "lucide-react";
import { LogoMark } from "@/brand/Logo";
import { cn } from "@/lib/cn";
import { useToast } from "@/state/store";
import { WhatsAppIcon } from "@/ui/Icons";
import { Sheet } from "@/ui/Overlay";
import { canSystemShare, copyText, systemShare } from "./external";
import { useText } from "./ui";

export type ShareContent = { title: string; message: string; url: string; subject: string };

const touch = () => matchMedia("(pointer: coarse)").matches;

function Channel({ label, icon, tone, href, onClick }: {
  label: string;
  icon: ReactNode;
  tone: string;
  href?: string;
  onClick?: () => void;
}) {
  const inner = (
    <>
      <span className={cn("grid size-14 place-items-center rounded-[20px] transition-transform duration-200 group-active:scale-95 [&_svg]:size-6", tone)}>
        {icon}
      </span>
      <span className="text-[12.5px] font-medium text-fg-muted group-hover:text-fg">{label}</span>
    </>
  );
  const classes = "group flex flex-col items-center gap-2 rounded-2xl py-1 text-center";
  return href ? (
    <a href={href} target={href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className={classes}>
      {inner}
    </a>
  ) : (
    <button type="button" onClick={onClick} className={classes}>
      {inner}
    </button>
  );
}

/** Lets a traveller pass Cross World on through the channels they already use. */
export function ShareSheet({ open, onClose, heading, content }: {
  open: boolean;
  onClose: () => void;
  heading: string;
  content: ShareContent;
}) {
  const t = useText();
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const full = content.url ? `${content.message}\n${content.url}` : content.message;
  const encoded = encodeURIComponent(full);

  async function copy() {
    if (await copyText(full)) {
      setCopied(true);
      toast(t("Invitation copied", "تم نسخ الدعوة"));
      window.setTimeout(() => setCopied(false), 2400);
    } else {
      toast(t("Copy isn’t available here. Select the text above instead.", "النسخ غير متاح هنا. حدّد النص أعلاه بدلاً من ذلك."));
    }
  }

  return (
    <Sheet open={open} onClose={onClose} title={heading} label={heading}>
      <figure className="rounded-[22px] border border-white/[0.08] bg-[linear-gradient(135deg,rgba(22,69,137,0.45),rgba(255,255,255,0.03))] p-4">
        <div className="flex items-center gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-ink-950/60 ring-1 ring-white/10">
            <LogoMark className="h-6 w-auto" />
          </span>
          <figcaption className="min-w-0">
            <p className="truncate text-[14.5px] font-semibold">{content.title}</p>
            {content.url && <p dir="ltr" className="truncate text-[12.5px] text-orange-200 rtl:text-right">{content.url.replace(/^https?:\/\//, "")}</p>}
          </figcaption>
        </div>
        <p dir="auto" className="mt-3 select-text whitespace-pre-line text-[14px] leading-relaxed text-fg-muted">{content.message}</p>
      </figure>

      <div className="mt-6 grid grid-cols-[repeat(auto-fit,minmax(68px,1fr))] gap-2">
        <Channel label="WhatsApp" tone="bg-[#25D366]/15 text-[#5be38f]" icon={<WhatsAppIcon />} href={`https://wa.me/?text=${encoded}`} />
        {touch() ? (
          <Channel label={t("Messages", "الرسائل")} tone="bg-sky/12 text-sky" icon={<MessageSquareText />} href={`sms:?&body=${encoded}`} />
        ) : null}
        <Channel
          label={t("Email", "البريد")}
          tone="bg-white/[0.07] text-fg"
          icon={<Mail />}
          href={`mailto:?subject=${encodeURIComponent(content.subject)}&body=${encoded}`}
        />
        <Channel
          label={copied ? t("Copied", "تم النسخ") : t("Copy", "نسخ")}
          tone="bg-brand-orange/15 text-orange-300"
          icon={copied ? <Check /> : <Copy />}
          onClick={() => void copy()}
        />
        {canSystemShare() && (
          <Channel
            label={t("More", "المزيد")}
            tone="bg-white/[0.07] text-fg"
            icon={<Share2 />}
            onClick={() => void systemShare({ title: content.title, text: content.message, url: content.url || undefined })}
          />
        )}
      </div>
    </Sheet>
  );
}
