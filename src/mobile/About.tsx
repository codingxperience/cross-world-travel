import type { ReactNode } from "react";
import { ChevronRight, FileText, Globe, Headset, Landmark, Languages, Mail, Phone, ShieldCheck, UsersRound } from "lucide-react";
import { LogoLockup } from "@/brand/Logo";
import { CONTACT } from "@/data/demo";
import { cn } from "@/lib/cn";
import { SERVICES } from "@/navigation/items";
import { useI18n } from "@/state/store";
import { Card, ListRow } from "@/ui/Misc";
import { FLIP_RTL } from "@/ui/motion";
import { APP_VERSION } from "./Profile";
import { ProfilePage, RowChevron, SettingsGroup } from "./sections";
import { useText } from "./ui";

function Commitment({ icon, title, body }: { icon: ReactNode; title: string; body: string }) {
  return (
    <div className="flex gap-3.5">
      <span className="grid size-10 shrink-0 place-items-center rounded-[14px] bg-brand-orange/14 text-orange-300 [&_svg]:size-[19px]">{icon}</span>
      <div className="min-w-0">
        <h3 className="text-[15px] font-semibold">{title}</h3>
        <p className="mt-0.5 text-[13px] leading-relaxed text-fg-muted">{body}</p>
      </div>
    </div>
  );
}

export function About({ open }: { open: (page: string) => void }) {
  const t = useText();
  const { t: copy } = useI18n();
  return (
    <ProfilePage title={t("About Cross World", "عن كروس وورلد")}>
      <Card className="relative mt-6 overflow-hidden px-6 py-8 text-center">
        <span aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(80%_70%_at_50%_0%,rgba(22,69,137,0.55),transparent_70%)]" />
        <div className="relative flex flex-col items-center">
          <LogoLockup className="w-[150px]" />
          <p className="mt-4 text-[13px] font-semibold text-fg-muted">
            <span lang="en">Your Journey, Our Priority</span>
            <span aria-hidden className="mx-2 text-fg-subtle">|</span>
            <span lang="ar">رحلتك، أولويتنا</span>
          </p>
          <p className="mt-4 max-w-[30rem] text-[14.5px] leading-relaxed text-fg-muted">
            {t(
              "Cross World Travel and Tourism is a London travel agency. Our travel desk plans flights, hotels, holidays, Umrah and Hajj, visa support and Egypt security approvals, and confirms every booking personally.",
              "كروس وورلد للسفر والسياحة وكالة سفر في لندن. يخطط مكتب السفر لدينا لرحلات الطيران والفنادق والعطلات والعمرة والحج ودعم التأشيرات والموافقات الأمنية لمصر، ويؤكد كل حجز بنفسه.",
            )}
          </p>
        </div>
      </Card>

      <section className="mt-8">
        <h2 className="mb-2.5 px-1 text-[12.5px] font-semibold uppercase tracking-[0.12em] text-fg-subtle">{t("What we arrange", "ما ننظمه لك")}</h2>
        <div className="grid grid-cols-2 gap-2.5">
          {SERVICES.map(({ id, icon: Icon, label }) => (
            <button
              key={id}
              type="button"
              onClick={() => open(id)}
              className="flex items-center gap-3 rounded-[20px] border border-white/[0.07] bg-white/[0.035] px-3.5 py-3 text-start transition-colors hover:bg-white/[0.06]"
            >
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/[0.06] text-orange-300">
                <Icon className="size-[18px]" />
              </span>
              <span className="min-w-0 flex-1 text-[13.5px] font-medium leading-snug">{copy(label)}</span>
              <ChevronRight aria-hidden className={cn("size-4 shrink-0 text-fg-subtle", FLIP_RTL)} />
            </button>
          ))}
        </div>
      </section>

      <section className="mt-8">
        <h2 className="mb-2.5 px-1 text-[12.5px] font-semibold uppercase tracking-[0.12em] text-fg-subtle">{t("Our promise", "وعدنا لك")}</h2>
        <Card className="space-y-5 p-5">
          <Commitment
            icon={<UsersRound />}
            title={t("Real people, start to finish", "أشخاص حقيقيون من البداية إلى النهاية")}
            body={t("A travel desk reviews every request, prepares your quote and confirms your booking.", "يراجع مكتب السفر كل طلب ويعد عرض السعر ويؤكد حجزك.")}
          />
          <Commitment
            icon={<ShieldCheck />}
            title={t("Secure by design", "آمن منذ التصميم")}
            body={t("Payments run through Flutterwave. Your documents and messages stay private to you and the desk.", "تتم المدفوعات عبر Flutterwave. تبقى مستنداتك ورسائلك خاصة بك وبمكتب السفر.")}
          />
          <Commitment
            icon={<Languages />}
            title={t("In English and Arabic", "بالعربية والإنجليزية")}
            body={t("Use the app and talk to the desk in the language you prefer.", "استخدم التطبيق وتحدث مع المكتب باللغة التي تفضلها.")}
          />
          <Commitment
            icon={<Headset />}
            title={t("Help while you travel", "مساعدة أثناء سفرك")}
            body={t("Message, call or WhatsApp the team about any trip.", "راسل الفريق أو اتصل به أو تواصل عبر واتساب بخصوص أي رحلة.")}
          />
        </Card>
      </section>

      <SettingsGroup title={t("Company", "الشركة")}>
        {/* Not a ListRow: the registration line must wrap rather than truncate. */}
        <div className="flex items-center gap-3.5 px-4 py-3.5">
          <span className="grid size-10 shrink-0 place-items-center rounded-[14px] bg-white/[0.06]">
            <Landmark aria-hidden className="size-[19px]" />
          </span>
          <span className="min-w-0">
            <span className="block text-[15px] font-medium leading-snug">{copy("brand.company")}</span>
            <span className="mt-0.5 block text-[12.5px] text-fg-muted">{copy("brand.location")}</span>
          </span>
        </div>
        <ListRow icon={<Phone />} title={t("Call us", "اتصل بنا")} subtitle={<span dir="ltr">{CONTACT.phone}</span>} trailing={<RowChevron />} href={CONTACT.phoneHref} />
        <ListRow icon={<Mail />} title={t("Email us", "راسلنا")} subtitle={CONTACT.email} trailing={<RowChevron />} href={CONTACT.emailHref} />
        <ListRow icon={<Globe />} title={t("Visit our website", "زر موقعنا")} subtitle={CONTACT.website} trailing={<RowChevron />} href={CONTACT.websiteHref} />
      </SettingsGroup>

      <SettingsGroup title={t("Legal", "الشؤون القانونية")}>
        <ListRow icon={<ShieldCheck />} title={t("Privacy", "الخصوصية")} trailing={<RowChevron />} onClick={() => open("privacy")} />
        <ListRow icon={<FileText />} title={t("Terms of use", "شروط الاستخدام")} trailing={<RowChevron />} onClick={() => open("terms")} />
      </SettingsGroup>

      <p className="mt-10 text-center text-[11.5px] text-fg-subtle">
        {t(`Cross World Travel · Version ${APP_VERSION}`, `كروس وورلد ترافل · الإصدار ${APP_VERSION}`)}
      </p>
    </ProfilePage>
  );
}
