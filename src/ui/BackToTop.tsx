import { useEffect, useState, type RefObject } from "react";
import { ArrowUp } from "lucide-react";
import { useI18n } from "@/state/store";

export function BackToTopButton<T extends HTMLElement>({
  scrollContainer,
}: {
  scrollContainer: RefObject<T | null>;
}) {
  const [visible, setVisible] = useState(false);
  const { L } = useI18n();
  const label = L({ en: "Back to top", ar: "العودة إلى الأعلى" });

  useEffect(() => {
    const element = scrollContainer.current;
    if (!element || !element.closest(".travel-web")) return;

    const update = () => setVisible(element.scrollTop > 280);
    update();
    element.addEventListener("scroll", update, { passive: true });
    return () => element.removeEventListener("scroll", update);
  }, [scrollContainer]);

  if (!visible) return null;

  return (
    <button
      type="button"
      className="travel-back-to-top"
      aria-label={label}
      title={label}
      onClick={() => {
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        scrollContainer.current?.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
      }}
    >
      <ArrowUp size={19} aria-hidden="true" />
    </button>
  );
}
