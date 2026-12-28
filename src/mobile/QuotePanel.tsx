import { openCheckout } from "@/mobile/checkout";
import { useEffect, useState } from "react";
import { ArrowUpRight, CircleCheck, LockKeyhole } from "lucide-react";
import { api, type Detail, type QuotePayment } from "./api";
import { shortDate, useText } from "./ui";
import { CheckoutMethods } from "./CheckoutMethods";

type Quote = NonNullable<Detail["quote"]>;
type Result = "received" | "pending" | "unconfirmed" | "review";
type PaymentResponse = { payment: QuotePayment; checkoutUrl?: string; result?: Result };

const feedback: Record<Result, [string, string]> = {
  received: ["", ""],
  pending: ["Your payment is still processing. Check again shortly.", "لا تزال دفعتك قيد المعالجة. تحقق مرة أخرى بعد قليل."],
  unconfirmed: ["Payment hasn't been confirmed. If your account was debited, check again before paying.", "لم يتم تأكيد استلام دفعة. إذا خُصم المبلغ من حسابك، فتحقق مجدداً قبل الدفع."],
  review: ["The travel desk needs to check this payment. Share the payment reference with them.", "يحتاج مكتب السفر إلى مراجعة هذه الدفعة. شارك معه مرجع الدفع."],
};

export function QuotePanel({ quote, route, arabic, busy, onAccept, refresh, paymentReturn, confirmed, approval }: {
  quote: Quote;
  route: string;
  arabic: boolean;
  busy: boolean;
  onAccept: () => void;
  refresh: () => void;
  paymentReturn?: string;
  confirmed: boolean;
  approval?: boolean;
}) {
  const t = useText();
  const [operation, setOperation] = useState<"starting" | "checking" | null>(null);
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState("");
  const [checked, setChecked] = useState<QuotePayment>();
  const payment = checked ?? quote.payment;
  const shouldVerify = Boolean(quote.accepted && payment?.available && payment.status !== "paid");
  const amount = new Intl.NumberFormat(arabic ? "ar" : "en-GB", {
    style: "currency", currency: quote.currency, currencyDisplay: "code",
  }).format(Number(quote.amount));

  useEffect(() => {
    if (paymentReturn === undefined || !shouldVerify) return;
    let active = true;
    setOperation("checking");
    void api<PaymentResponse>(`${route}/payment/check`, { transactionId: paymentReturn })
      .then((reply) => {
        if (!active) return;
        setOperation(null);
        setChecked(reply.payment);
        setResult(reply.result);
        refresh();
      })
      .catch((failure: Error) => { if (active) setError(failure.message); })
      .finally(() => { if (active) setOperation(null); });
    return () => { active = false; };
  }, [paymentReturn, shouldVerify, route, refresh]);

  async function act(action: "start" | "check") {
    if (operation) return;
    setOperation(action === "start" ? "starting" : "checking");
    setError("");
    setResult(undefined);
    try {
      const reply = await api<PaymentResponse>(`${route}/payment/${action}`, action === "start"
        ? { quoteId: quote.id }
        : { transactionId: "" });
      if (reply.checkoutUrl) {
        await openCheckout(reply.checkoutUrl, "trip/" + route.split("/").pop());
        return;
      }
      setChecked(reply.payment);
      setResult(reply.result);
      refresh();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setOperation(null);
    }
  }

  useEffect(() => {
    const check = () => void act("check");
    window.addEventListener("checkout-closed", check);
    return () => window.removeEventListener("checkout-closed", check);
  });

  const paid = payment?.status === "paid";
  const pending = payment?.status === "pending" || payment?.status === "preparing";
  const canStart = payment?.processor === "stripe" && payment.available && !quote.expired && !confirmed && (payment.status === "ready" || payment.status === "open");
  const canCheck = payment?.available && payment.status !== "ready" && !paid;
  const locked = busy || operation !== null;

  return (
    <section className="offer mt-5 space-y-4" aria-labelledby="quote-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="quote-heading">{approval ? t("Service fee and payment", "رسوم الخدمة والدفع") : t("Your quote", "عرض السعر")}</h2>
          <small>{t("Valid through", "صالح حتى")} {shortDate(quote.until, arabic)}</small>
        </div>
        <strong dir="ltr" className="tabular-nums">{amount}</strong>
      </div>
      <p className="whitespace-pre-wrap" dir="auto">{quote.details}</p>

      {payment?.test && (
        <div className="rounded-xl border border-orange-300/25 bg-orange-300/10 px-3 py-2 text-sm text-orange-200">
          {t("Test checkout. No money is collected.", "دفع تجريبي. لن يُحصّل أي مبلغ.")}
        </div>
      )}

      {!quote.accepted && !quote.expired && (
        <button type="button" className="primary" disabled={locked} onClick={onAccept}>
          {t("Accept this quote", "قبول العرض")}
        </button>
      )}

      {paid && (
        <div className="rounded-xl border border-emerald-300/15 bg-emerald-300/10 px-3 py-3">
          <div className="flex items-center gap-2 font-semibold text-emerald-200">
            <CircleCheck className="size-4" aria-hidden />
            {payment.test ? t("Test payment verified", "تم التحقق من الدفع التجريبي") : t("Payment received", "تم استلام الدفع")}
          </div>
          {!confirmed && !payment.test && !approval && <p className="mt-1 text-sm">{t("The travel desk will add your booking confirmation here.", "سيضيف مكتب السفر تأكيد الحجز هنا.")}</p>}
        </div>
      )}

      {quote.accepted && !paid && (
        <div className="space-y-3">
          {canStart && (
            <>
              <CheckoutMethods compact />
              <button type="button" className="primary flex items-center justify-center gap-2" disabled={locked} onClick={() => void act("start")}>
                <LockKeyhole aria-hidden className="size-4" />
                {payment.status === "open" ? t("Resume Stripe checkout", "متابعة الدفع عبر Stripe") : t("Continue to Stripe", "المتابعة إلى Stripe")}
                <ArrowUpRight aria-hidden className="size-4" />
              </button>
              <small>{approval
                ? t("This payment covers the service fee. The authority decides your application.", "يغطي هذا الدفع رسوم الخدمة. تتخذ الجهة المختصة القرار بشأن طلبك.")
                : t("The travel desk confirms your booking separately.", "يؤكد مكتب السفر الحجز بشكل منفصل.")}</small>
            </>
          )}
          {!payment && <small>{t("The travel desk will share payment instructions for this quote.", "سيشارك مكتب السفر تعليمات الدفع لهذا العرض.")}</small>}
          {payment && !payment.available && <small>{t("Contact the travel desk about this payment.", "تواصل مع مكتب السفر بشأن هذه الدفعة.")}</small>}
          {payment?.status === "review" && !result && <small>{t(...feedback.review)}</small>}
          {pending && !result && <small>{t(...feedback.pending)}</small>}
          {canCheck && <button type="button" className="text-button" disabled={locked} onClick={() => void act("check")}>{t("Check payment status", "التحقق من حالة الدفع")}</button>}
        </div>
      )}

      {quote.expired && !paid && !confirmed && <small>{t("This quote has expired. Contact the travel desk for an updated price.", "انتهت صلاحية هذا العرض. اطلب سعراً محدثاً من مكتب السفر.")}</small>}
      {operation && <p role="status">{operation === "starting" ? t("Opening checkout…", "جارٍ فتح صفحة الدفع…") : t("Checking payment…", "جارٍ التحقق من الدفع…")}</p>}
      {!operation && !paid && result && result !== "received" && <p role="status">{t(...feedback[result])}</p>}
      {error && <p role="alert" className="text-danger">{error}</p>}
      {payment && (paid || payment.status !== "ready") && (
        <small className="block break-all">{t("Payment reference", "مرجع الدفع")} <bdi>{payment.reference}</bdi></small>
      )}
    </section>
  );
}
