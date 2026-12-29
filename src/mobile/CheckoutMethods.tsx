import { CreditCard, LockKeyhole, Wallet } from "lucide-react";
import { useText } from "./ui";

export function CheckoutMethods() {
  const t = useText();
  const methods = [
    { icon: CreditCard, title: t("Debit or credit card", "بطاقة خصم أو ائتمان") },
    { icon: Wallet, title: "Apple Pay" },
  ];
  return (
    <section className="checkout-methods">
      <p className="checkout-methods-title"><LockKeyhole aria-hidden />{t("Accepted payment methods", "طرق الدفع المقبولة")}</p>
      <ul aria-label={t("Possible payment methods", "طرق الدفع المحتملة")}>{methods.map(({ icon: Icon, title }) => (
        <li key={title}><Icon aria-hidden /><span>{title}</span></li>
      ))}</ul>
      <p>{t("Apple Pay appears on supported devices.", "ادفع بالبطاقة أو استخدم Apple Pay عند ظهوره في صفحة الدفع على جهاز متوافق.")}</p>
    </section>
  );
}
