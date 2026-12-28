import { CreditCard, LockKeyhole, Wallet } from "lucide-react";
import { useText } from "./ui";

export function CheckoutMethods({ compact = false }: { compact?: boolean }) {
  const t = useText();
  const methods = [
    { icon: CreditCard, title: t("Debit or credit card", "بطاقة خصم أو ائتمان") },
    { icon: Wallet, title: "Apple Pay" },
  ];
  return (
    <section className={compact ? "checkout-methods checkout-methods-compact" : "checkout-methods"}>
      <p className="checkout-methods-title"><LockKeyhole aria-hidden />{t("Pay securely with Stripe", "ادفع بأمان عبر Stripe")}</p>
      {!compact && <ul aria-label={t("Possible payment methods", "طرق الدفع المحتملة")}>{methods.map(({ icon: Icon, title }) => (
        <li key={title}><Icon aria-hidden /><span>{title}</span></li>
      ))}</ul>}
      <p>{t("Pay by card or use Apple Pay when it appears at checkout on a supported device.", "ادفع بالبطاقة أو استخدم Apple Pay عند ظهوره في صفحة الدفع على جهاز متوافق.")}</p>
    </section>
  );
}
