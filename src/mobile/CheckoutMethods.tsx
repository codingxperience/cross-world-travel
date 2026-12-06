import { CreditCard, Landmark, LockKeyhole, Smartphone } from "lucide-react";
import { useText } from "./ui";

export function CheckoutMethods({ compact = false }: { compact?: boolean }) {
  const t = useText();
  const methods = [
    { icon: CreditCard, title: t("Debit or credit card", "بطاقة خصم أو ائتمان") },
    { icon: Landmark, title: t("Bank payment", "دفع بنكي") },
    { icon: Smartphone, title: t("Mobile money or wallet", "دفع عبر الجوال أو محفظة") },
  ];
  return (
    <section className={compact ? "checkout-methods checkout-methods-compact" : "checkout-methods"}>
      <p className="checkout-methods-title"><LockKeyhole aria-hidden />{t("Pay securely with Flutterwave", "ادفع بأمان عبر Flutterwave")}</p>
      {!compact && <ul aria-label={t("Possible payment methods", "طرق الدفع المحتملة")}>{methods.map(({ icon: Icon, title }) => (
        <li key={title}><Icon aria-hidden /><span>{title}</span></li>
      ))}</ul>}
      <p>{t("Choose an available payment method on Flutterwave. Options depend on the currency and merchant settings.", "اختر إحدى طرق الدفع المتاحة على Flutterwave. تعتمد الخيارات على العملة وإعدادات التاجر.")}</p>
    </section>
  );
}
