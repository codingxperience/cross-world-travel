import { CONTACT } from "@/data/contact";
import { useI18n } from "@/state/store";
import { WhatsAppIcon } from "@/ui/Icons";

export function FloatingWhatsApp({ aboveDock = false }: { aboveDock?: boolean }) {
  const { L } = useI18n();
  return (
    <a
      className="travel-whatsapp-float"
      data-above-dock={aboveDock || undefined}
      href={CONTACT.whatsappHref}
      target="_blank"
      rel="noreferrer"
      aria-label={L({ en: "Chat with Cross World Travel on WhatsApp", ar: "تواصل مع كروس وورلد عبر واتساب" })}
      title={L({ en: "Chat on WhatsApp", ar: "تواصل عبر واتساب" })}
    >
      <WhatsAppIcon className="size-7" />
    </a>
  );
}
