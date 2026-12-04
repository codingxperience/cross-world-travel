import type { ReactNode } from "react";
import { Banknote, CreditCard, Landmark, LockKeyhole, ReceiptText, ShieldCheck, Smartphone, Undo2, Wallet } from "lucide-react";
import { Button } from "@/ui/Button";
import { Badge, Card, ListRow } from "@/ui/Misc";
import type { PaymentRecord } from "./api";
import { useLoad } from "./Requests";
import { ProfilePage, SettingsGroup } from "./sections";
import { shortDate, useText } from "./ui";

function Method({ icon, title, body }: { icon: ReactNode; title: string; body: string }) {
  return (
    <div className="flex gap-3.5 px-4 py-3.5">
      <span className="grid size-10 shrink-0 place-items-center rounded-[14px] bg-white/[0.06] [&_svg]:size-[19px]">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[15px] font-medium">{title}</span>
        <span className="mt-0.5 block text-[12.5px] leading-relaxed text-fg-muted">{body}</span>
      </span>
    </div>
  );
}

function Step({ index, title, body }: { index: number; title: string; body: string }) {
  return (
    <li className="group relative flex gap-3.5 pb-5 last:pb-0">
      <span className="flex flex-col items-center">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-orange/15 text-[12.5px] font-semibold tabular-nums text-orange-300">
          {index}
        </span>
        <span aria-hidden className="mt-1.5 w-px flex-1 bg-white/10 group-last:hidden" />
      </span>
      <span className="min-w-0 pt-0.5">
        <span className="block text-[15px] font-medium">{title}</span>
        <span className="mt-0.5 block text-[13px] leading-relaxed text-fg-muted">{body}</span>
      </span>
    </li>
  );
}

function Pending({ label }: { label: string }) {
  return (
    <Card className="p-5">
      <div role="status" aria-label={label} className="space-y-3">
        <span className="block h-4 w-1/2 animate-pulse rounded-full bg-white/[0.08]" />
        <span className="block h-4 w-3/4 animate-pulse rounded-full bg-white/[0.06]" />
      </div>
    </Card>
  );
}

function History({ openTrip }: { openTrip: (id: string) => void }) {
  const t = useText();
  const arabic = t("en", "ar") === "ar";
  const { data, error, refresh } = useLoad<{ payments: PaymentRecord[] }>("profile/payments");
  const states: Record<PaymentRecord["status"], { label: string; tone: "success" | "warning" | "orange" }> = {
    paid: { label: t("Paid", "مدفوع"), tone: "success" },
    pending: { label: t("Confirming", "قيد التأكيد"), tone: "warning" },
    review: { label: t("Being checked", "قيد المراجعة"), tone: "orange" },
  };
  const icons = { flight: <CreditCard />, stay: <Wallet />, quote: <Banknote /> };
  const fallback = {
    flight: t("Flight booking", "حجز طيران"),
    stay: t("Hotel booking", "حجز فندق"),
    quote: t("Travel quote", "عرض سفر"),
  };

  if (!data) {
    if (!error) return <Pending label={t("Loading your payments", "جارٍ تحميل مدفوعاتك")} />;
    return (
      <Card className="p-5">
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm text-fg-muted">
          <span>{error}</span>
          <Button size="sm" variant="secondary" onClick={refresh}>{t("Try again", "إعادة المحاولة")}</Button>
        </div>
      </Card>
    );
  }
  if (!data.payments.length) {
    return (
      <Card className="flex items-start gap-3.5 p-5">
        <ReceiptText aria-hidden className="mt-0.5 size-5 shrink-0 text-fg-subtle" />
        <p className="text-[14px] leading-relaxed text-fg-muted">
          {t("No payments yet. Payments you make for quotes and bookings will appear here.", "لا توجد مدفوعات بعد. ستظهر هنا المدفوعات التي تجريها للعروض والحجوزات.")}
        </p>
      </Card>
    );
  }
  return (
    <Card className="divide-y divide-white/[0.06] overflow-hidden">
      {data.payments.map((payment) => {
        const state = states[payment.status];
        const amount = new Intl.NumberFormat(arabic ? "ar" : "en-GB", { style: "currency", currency: payment.currency }).format(Number(payment.amount));
        return (
          <ListRow
            key={`${payment.kind}-${payment.reference}`}
            icon={icons[payment.kind]}
            title={<span dir="auto">{payment.description || fallback[payment.kind]}</span>}
            subtitle={
              <>
                {shortDate(payment.at.slice(0, 10), arabic)} · <bdi dir="ltr">{payment.reference}</bdi>
              </>
            }
            trailing={
              <span className="flex shrink-0 flex-col items-end gap-1.5">
                <span className="text-[14.5px] font-semibold tabular-nums">{amount}</span>
                <span className="flex gap-1.5">
                  {payment.test && <Badge>{t("Test", "تجريبي")}</Badge>}
                  <Badge tone={state.tone} dot>{state.label}</Badge>
                </span>
              </span>
            }
            onClick={payment.tripId ? () => openTrip(payment.tripId!) : undefined}
          />
        );
      })}
    </Card>
  );
}

/** How payment works, honestly: Flutterwave hosted checkout, no stored cards, and the traveller's payment history. */
export function PaymentMethods({ signedIn, signIn, openTrip }: {
  /** Null while the session is still loading. */
  signedIn: boolean | null;
  signIn: () => void;
  openTrip: (id: string) => void;
}) {
  const t = useText();
  return (
    <ProfilePage
      title={t("Payment methods", "طرق الدفع")}
      intro={t("How you pay for your trips, and a record of what you’ve paid.", "كيفية الدفع مقابل رحلاتك، وسجل بما دفعته.")}
    >
      <Card className="relative mt-6 overflow-hidden p-5">
        <span aria-hidden className="pointer-events-none absolute -end-10 -top-12 size-40 rounded-full bg-brand-blue/40 blur-3xl" />
        <div className="relative flex gap-4">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-success/12 text-success">
            <ShieldCheck aria-hidden className="size-6" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[16.5px] font-semibold">{t("Secure checkout with Flutterwave", "دفع آمن عبر Flutterwave")}</h2>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-fg-muted">
              {t(
                "You pay on Flutterwave’s secure checkout page. Cross World never sees or stores your card details, so there are no cards to save in the app.",
                "تدفع عبر صفحة الدفع الآمنة من Flutterwave. لا ترى كروس وورلد تفاصيل بطاقتك ولا تحفظها، لذلك لا توجد بطاقات لحفظها في التطبيق.",
              )}
            </p>
          </div>
        </div>
      </Card>

      <SettingsGroup title={t("Ways to pay", "طرق الدفع المتاحة")}>
        <Method icon={<CreditCard />} title={t("Debit and credit cards", "بطاقات الخصم والائتمان")} body={t("Visa, Mastercard and other major cards.", "فيزا وماستركارد وغيرها من البطاقات الرئيسية.")} />
        <Method icon={<Landmark />} title={t("Bank transfer", "تحويل بنكي")} body={t("Pay from your bank account where available.", "ادفع من حسابك البنكي حيثما كان متاحاً.")} />
        <Method
          icon={<Smartphone />}
          title={t("Mobile money and wallets", "المحافظ الإلكترونية والدفع عبر الجوال")}
          body={t("Including mobile money in supported African countries.", "بما في ذلك الدفع عبر الجوال في الدول الأفريقية المدعومة.")}
        />
        <p className="px-4 py-3 text-[12.5px] leading-relaxed text-fg-subtle">
          {t("Checkout shows the options available for your quote’s currency and your country.", "تعرض صفحة الدفع الخيارات المتاحة لعملة عرضك وبلدك.")}
        </p>
      </SettingsGroup>

      <section className="mt-8">
        <h2 className="mb-2.5 px-1 text-[12.5px] font-semibold uppercase tracking-[0.12em] text-fg-subtle">{t("How payment works", "كيف يتم الدفع")}</h2>
        <Card className="p-5">
          <ol>
            <Step index={1} title={t("Accept your quote", "اقبل عرض السعر")} body={t("Open the trip and accept the price the travel desk sent you.", "افتح الرحلة واقبل السعر الذي أرسله مكتب السفر.")} />
            <Step index={2} title={t("Pay securely", "ادفع بأمان")} body={t("Continue to Flutterwave and choose how you’d like to pay.", "تابع إلى Flutterwave واختر طريقة الدفع المناسبة لك.")} />
            <Step index={3} title={t("Booking confirmed", "تأكيد الحجز")} body={t("Once payment is verified, your confirmation appears in My trips.", "بعد التحقق من الدفع، يظهر تأكيد الحجز في رحلاتي.")} />
          </ol>
        </Card>
      </section>

      <section className="mt-8">
        <h2 className="mb-2.5 px-1 text-[12.5px] font-semibold uppercase tracking-[0.12em] text-fg-subtle">{t("Payment history", "سجل المدفوعات")}</h2>
        {signedIn ? (
          <History openTrip={openTrip} />
        ) : signedIn === null ? (
          <Pending label={t("Loading your payments", "جارٍ تحميل مدفوعاتك")} />
        ) : (
          <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
            <p className="text-[14px] text-fg-muted">{t("Sign in to see your payments.", "سجّل الدخول لعرض مدفوعاتك.")}</p>
            <Button size="sm" onClick={signIn}>{t("Sign in", "تسجيل الدخول")}</Button>
          </Card>
        )}
      </section>

      <SettingsGroup title={t("Refunds and help", "الاسترداد والمساعدة")}>
        <Method
          icon={<Undo2 />}
          title={t("Refunds", "المبالغ المستردة")}
          body={t(
            "Refunds depend on your supplier’s terms. Once confirmed, they go back to the method you paid with.",
            "تعتمد المبالغ المستردة على شروط المورّد. بعد تأكيدها، تُعاد إلى وسيلة الدفع التي استخدمتها.",
          )}
        />
        <Method
          icon={<LockKeyhole />}
          title={t("Never pay twice", "لا تدفع مرتين")}
          body={t(
            "If a payment looks stuck, check the trip first or message the travel desk with the payment reference.",
            "إذا بدت الدفعة عالقة، تحقق من الرحلة أولاً أو راسل مكتب السفر مع مرجع الدفع.",
          )}
        />
      </SettingsGroup>
    </ProfilePage>
  );
}
