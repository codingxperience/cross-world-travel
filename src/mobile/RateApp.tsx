import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Capacitor } from "@capacitor/core";
import { CircleCheck, Star } from "lucide-react";
import { cn } from "@/lib/cn";
import { useToast } from "@/state/store";
import { Button } from "@/ui/Button";
import { Sheet } from "@/ui/Overlay";
import { TextArea } from "@/ui/TextArea";
import { api, type AppRating } from "./api";
import { shortDate, useText } from "./ui";

const verdicts: [string, string][] = [
  ["Tap a star to rate", "اضغط على نجمة للتقييم"],
  ["Poor", "ضعيف"],
  ["Fair", "مقبول"],
  ["Good", "جيد"],
  ["Great", "رائع"],
  ["Excellent", "ممتاز"],
];

function Stars({ value, onChange, label }: { value: number; onChange: (value: number) => void; label: string }) {
  const t = useText();
  const [hover, setHover] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  function onKeyDown(event: KeyboardEvent) {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const rtl = document.documentElement.dir === "rtl" && (event.key === "ArrowRight" || event.key === "ArrowLeft");
    const next = Math.min(5, Math.max(1, (value || 0) + (rtl ? -step : step)));
    onChange(next);
    buttons.current[next - 1]?.focus();
  }
  return (
    <div role="radiogroup" aria-label={label} className="flex justify-center gap-1.5" onMouseLeave={() => setHover(0)} onKeyDown={onKeyDown}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          ref={(element) => {
            buttons.current[n - 1] = element;
          }}
          type="button"
          role="radio"
          aria-checked={value === n}
          aria-label={t(`${n} out of 5 stars`, `${n} من ٥ نجوم`)}
          tabIndex={value ? (value === n ? 0 : -1) : n === 1 ? 0 : -1}
          onMouseEnter={() => setHover(n)}
          onClick={() => onChange(n)}
          className="grid size-12 place-items-center rounded-full transition-transform duration-150 active:scale-90"
        >
          <Star
            aria-hidden
            className={cn(
              "size-9 transition-colors duration-150",
              (hover || value) >= n ? "fill-warning text-warning" : "text-white/25",
            )}
          />
        </button>
      ))}
    </div>
  );
}

/** In-app rating, kept once per traveller and visible to the travel desk. */
export function RateAppSheet({ open, onClose, signedIn, onSignIn }: {
  open: boolean;
  onClose: () => void;
  signedIn: boolean;
  onSignIn: () => void;
}) {
  const t = useText();
  const toast = useToast();
  const [saved, setSaved] = useState<AppRating | null>(null);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [thanked, setThanked] = useState(false);

  useEffect(() => {
    if (!open || !signedIn) return;
    let active = true;
    setThanked(false);
    setError("");
    api<{ rating: AppRating | null }>("feedback")
      .then(({ rating: current }) => {
        if (!active) return;
        setSaved(current);
        setRating(current?.rating ?? 0);
        setComment(current?.comment ?? "");
      })
      .catch(() => {
        // The form still works without the previous rating.
      });
    return () => {
      active = false;
    };
  }, [open, signedIn]);

  async function submit() {
    if (!rating || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ rating: AppRating }>("feedback/save", {
        rating,
        comment: comment.trim(),
        platform: Capacitor.getPlatform(),
      });
      setSaved(result.rating);
      setThanked(true);
      toast(t("Thank you for rating Cross World", "شكراً لتقييمك كروس وورلد"));
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const title = t("Rate this app", "قيّم التطبيق");
  const footer = !signedIn ? (
    <Button block onClick={onSignIn}>{t("Sign in to rate", "سجّل الدخول للتقييم")}</Button>
  ) : thanked ? (
    <Button block variant="secondary" onClick={onClose}>{t("Done", "تم")}</Button>
  ) : (
    <Button block loading={busy} disabled={!rating} onClick={() => void submit()}>
      {saved ? t("Update my rating", "تحديث تقييمي") : t("Send rating", "إرسال التقييم")}
    </Button>
  );

  return (
    <Sheet open={open} onClose={onClose} title={title} label={title} footer={footer}>
      {thanked ? (
        <div className="flex flex-col items-center py-6 text-center" role="status">
          <span className="grid size-16 place-items-center rounded-full bg-success/12 text-success">
            <CircleCheck className="size-8" aria-hidden />
          </span>
          <h3 className="mt-5 text-[19px] font-semibold">{t("Thank you", "شكراً لك")}</h3>
          <p className="mt-2 max-w-[19rem] text-[14px] leading-relaxed text-fg-muted">
            {t(
              "Your rating goes straight to our team and helps us improve every journey.",
              "يصل تقييمك مباشرة إلى فريقنا ويساعدنا على تحسين كل رحلة.",
            )}
          </p>
        </div>
      ) : (
        <div className="pb-1">
          <p className="text-center text-[14px] leading-relaxed text-fg-muted">
            {t("How are you finding Cross World?", "ما رأيك في تجربتك مع كروس وورلد؟")}
          </p>
          {signedIn ? (
            <>
              <div className="mt-5">
                <Stars value={rating} onChange={setRating} label={title} />
                <p className="mt-3 h-5 text-center text-[14px] font-semibold text-orange-200" aria-live="polite">
                  {t(...verdicts[rating])}
                </p>
              </div>
              <TextArea
                containerClassName="mt-6"
                label={rating && rating <= 3
                  ? t("What could we do better? (optional)", "ما الذي يمكننا تحسينه؟ (اختياري)")
                  : t("What do you enjoy most? (optional)", "ما الذي يعجبك أكثر؟ (اختياري)")}
                value={comment}
                onChange={setComment}
                maxLength={1000}
              />
              {saved && (
                <p className="mt-3 text-[12.5px] text-fg-subtle">
                  {t(
                    `You last rated us on ${shortDate(saved.updated.slice(0, 10), false)}. You can update it at any time.`,
                    `قيّمتنا آخر مرة في ${shortDate(saved.updated.slice(0, 10), true)}. يمكنك تحديث تقييمك في أي وقت.`,
                  )}
                </p>
              )}
              {error && <p role="alert" className="mt-4 rounded-2xl bg-danger/10 px-4 py-3 text-sm text-danger">{error}</p>}
            </>
          ) : (
            <p className="mt-6 rounded-2xl bg-white/[0.04] px-4 py-3 text-center text-[13.5px] text-fg-muted">
              {t("Sign in so we can keep your rating with your account.", "سجّل الدخول لنحفظ تقييمك مع حسابك.")}
            </p>
          )}
        </div>
      )}
    </Sheet>
  );
}
