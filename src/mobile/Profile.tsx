import { useState } from "react";
import {
  BadgePercent,
  Bookmark,
  CreditCard,
  Earth,
  FileText,
  Gift,
  Info,
  Languages,
  LayoutGrid,
  LogOut,
  Mail,
  MessageCircle,
  Phone,
  Share2,
  ShieldCheck,
  Star,
  TicketsPlane,
  UserRound,
} from "lucide-react";
import { version } from "../../package.json";
import { LogoLockup } from "@/brand/Logo";
import { CONTACT } from "@/data/contact";
import { cn } from "@/lib/cn";
import { translate, type Lang } from "@/lib/i18n";
import { TAB_BAR_SPACE } from "@/navigation/BottomNav";
import type { NavStyle } from "@/state/routes";
import { useAppState, useDispatch, useI18n, useNav, useToast } from "@/state/store";
import { Button } from "@/ui/Button";
import { Segmented } from "@/ui/Controls";
import { CountryFlag } from "@/ui/CountryFlag";
import { Heading } from "@/ui/Heading";
import { ListRow } from "@/ui/Misc";
import { Sheet } from "@/ui/Overlay";
import { Screen } from "@/ui/Screen";
import { publicAppUrl, systemShare } from "./external";
import { UpcomingTrips } from "./UpcomingTrips";
import { ProfileAvatar } from "./ProfileAvatar";
import { RateAppSheet } from "./RateApp";
import { RegionSheet, regionName } from "./RegionSheet";
import { RowChevron, SettingsGroup } from "./sections";
import { ShareSheet, type ShareContent } from "./ShareSheet";
import { useText } from "./ui";

export const APP_VERSION = version;

export function TravellerProfile({ web, loading, email, fullName, open, onSignOut }: {
  web: boolean;
  /** The session is still loading, so it is not yet known whether the traveller is signed in. */
  loading: boolean;
  email: string | null;
  fullName: string | null;
  open: (page: string) => void;
  onSignOut: () => Promise<void>;
}) {
  const t = useText();
  const { lang, num } = useI18n();
  const { currency, navStyle, saved, region } = useAppState();
  const dispatch = useDispatch();
  const { push, setTab } = useNav();
  const toast = useToast();
  const [sheet, setSheet] = useState<"region" | "invite" | "share" | "rate" | "signout" | null>(null);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const close = () => setSheet(null);
  const areas = [
    { id: "account", label: t("Overview", "نظرة عامة"), icon: TicketsPlane },
    { id: "payments", label: t("Payments", "المدفوعات"), icon: CreditCard },
    { id: "preferences", label: t("Preferences", "التفضيلات"), icon: Languages },
    { id: "offers", label: t("Offers & sharing", "العروض والمشاركة"), icon: Gift },
    { id: "help", label: t("Help & contact", "المساعدة والتواصل"), icon: MessageCircle },
    { id: "about", label: t("About", "حول"), icon: Info },
  ];
  const [area, setArea] = useState("account");

  const name = fullName || email?.split("@")[0] || t("Traveller", "مسافر");
  const firstName = fullName?.trim().split(/\s+/)[0];
  const url = publicAppUrl();
  const invitation: ShareContent = {
    title: t("Join me on Cross World Travel", "انضم إليّ في كروس وورلد ترافل"),
    subject: firstName
      ? t(`${firstName} invited you to Cross World Travel`, `${firstName} يدعوك إلى كروس وورلد ترافل`)
      : t("You’re invited to Cross World Travel", "أنت مدعو إلى كروس وورلد ترافل"),
    message: t(
      `${firstName ? `It’s ${firstName}. ` : ""}I plan my trips with Cross World Travel: flights, hotels, holidays, Umrah and Hajj, and visa help, arranged by a real travel desk. Sign up with Google, or ask their team for an invitation code.`,
      `${firstName ? `معك ${firstName}. ` : ""}أخطط لرحلاتي مع كروس وورلد ترافل: رحلات طيران وفنادق وعطلات وعمرة وحج ومساعدة في التأشيرات، ينظمها مكتب سفر حقيقي. سجّل باستخدام Google أو اطلب رمز دعوة من فريقهم.`,
    ),
    url,
  };
  const appShare: ShareContent = {
    title: "Cross World Travel",
    subject: "Cross World Travel",
    message: t(
      "Cross World Travel: flights, hotels, holidays, Umrah and Hajj, visas and Egypt security approvals, planned with a real travel desk.",
      "كروس وورلد ترافل: رحلات طيران وفنادق وعطلات وعمرة وحج وتأشيرات وموافقات أمنية لمصر، يخطط لها مكتب سفر حقيقي.",
    ),
    url,
  };

  async function shareApp() {
    const result = await systemShare({ title: appShare.title, text: appShare.message, url: url || undefined });
    if (result === "unavailable") setSheet("share");
  }

  const setLang = (value: Lang) => {
    if (value === lang) return;
    dispatch({ type: "SET_LANG", lang: value });
    toast(translate(value, "lang.changed"));
  };

  async function signOut() {
    setSigningOut(true);
    setSignOutError("");
    try {
      await onSignOut();
      close();
    } catch (failure) {
      setSignOutError((failure as Error).message);
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <Screen bottomInset={TAB_BAR_SPACE} label={t("Profile", "حسابي")} className={cn("px-5", web && "live-profile")}>
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[380px] bg-[radial-gradient(90%_70%_at_50%_0%,rgba(22,69,137,0.75),rgba(8,18,38,0)_75%)]" />

      <header className="live-profile-identity relative flex flex-col items-center pt-[calc(var(--sat)+28px)] text-center">
        {email ? (
          <ProfileAvatar key={email} name={name} />
        ) : (
          <div className="relative">
            <span aria-hidden className="absolute -inset-1.5 rounded-full bg-[conic-gradient(from_210deg,#f36324,#ffb27a,#164589,#f36324)]" />
            <span className="relative grid size-[96px] place-items-center rounded-full bg-brand-blue ring-4 ring-ink-900">
              <UserRound aria-hidden className="size-12 text-white" />
            </span>
          </div>
        )}
        <div className="live-profile-name mt-5 min-w-0">
          {loading ? (
            <div role="status" aria-label={t("Loading your profile", "جارٍ تحميل ملفك الشخصي")} className="flex flex-col items-center gap-2.5 py-1">
              <span className="h-6 w-44 animate-pulse rounded-full bg-white/[0.08]" />
              <span className="h-4 w-56 animate-pulse rounded-full bg-white/[0.06]" />
            </div>
          ) : (
            <>
              <Heading as="h1" size="lg" className="break-words">{email ? name : t("Welcome to Cross World", "مرحباً بك في كروس وورلد")}</Heading>
              <p className="mt-1 break-all text-[13.5px] text-fg-muted">
                {email || t("Sign in to manage your trips, payments and account.", "سجّل الدخول لإدارة رحلاتك ومدفوعاتك وحسابك.")}
              </p>
            </>
          )}
          {region && (
            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] px-2.5 py-1 text-[12px] text-fg-muted">
              <CountryFlag code={region} className="size-4" />
              {regionName(region, lang)}
            </p>
          )}
        </div>
        {!email && !loading && (
          <div className="live-profile-actions mt-6 grid w-full max-w-sm grid-cols-2 gap-3">
            <Button size="md" onClick={() => open("account")}>{t("Sign in", "تسجيل الدخول")}</Button>
            <Button size="md" variant="secondary" onClick={() => open("signup")}>{t("Create account", "إنشاء حساب")}</Button>
          </div>
        )}
      </header>

      <div className={web ? "profile-workspace" : undefined}>
        {web && <nav className="profile-rail" aria-label={t("My account", "حسابي")}>
          {areas.map(({ id, label, icon: Icon }) => <button type="button" key={id} aria-current={area === id ? "page" : undefined}
            aria-controls="profile-work-area" onClick={() => setArea(id)}><Icon size={18} aria-hidden />{label}</button>)}
          {email && <button type="button" onClick={() => setSheet("signout")}><LogOut size={18} aria-hidden />{t("Sign out", "تسجيل الخروج")}</button>}
        </nav>}
        <div id="profile-work-area" className="live-profile-groups">
          {(!web || area === "account") && email && <UpcomingTrips key={email} open={open} />}
          {web && area === "account" && email && (
            <section aria-label={t("Account shortcuts", "اختصارات الحساب")} className="profile-shortcuts">
              <button type="button" onClick={() => open("account")}><UserRound aria-hidden /><strong>{t("Manage account", "إدارة الحساب")}</strong><small>{t("Personal details and sign-in", "البيانات الشخصية وتسجيل الدخول")}</small></button>
              <button type="button" onClick={() => open("payments")}><CreditCard aria-hidden /><strong>{t("Payments", "المدفوعات")}</strong><small>{t("View payment history", "عرض سجل المدفوعات")}</small></button>
              <button type="button" onClick={() => push({ name: "saved" })}><Bookmark aria-hidden /><strong>{t("Saved places", "الأماكن المحفوظة")}</strong><small>{t(`Saved destinations · ${num(saved.length)}`, `الوجهات المحفوظة · ${num(saved.length)}`)}</small></button>
            </section>
          )}
        {(!web || (area === "account" && !email)) && <SettingsGroup title={t("Account", "الحساب")} className="live-profile-account">
          {email && (
            <ListRow
              icon={<UserRound />}
              title={t("Manage account", "إدارة الحساب")}
              subtitle={t("Personal details, password and sign-in", "البيانات الشخصية وكلمة المرور")}
              trailing={<RowChevron />}
              onClick={() => open("account")}
            />
          )}
          <ListRow
            icon={<TicketsPlane />}
            title={t("My trips", "رحلاتي")}
            subtitle={t("Manage bookings and check in", "إدارة الحجوزات وتسجيل الوصول")}
            trailing={<RowChevron />}
            onClick={() => open("requests")}
          />
          <ListRow
            icon={<Bookmark />}
            title={t("Saved places", "الأماكن المحفوظة")}
            trailing={<span className="flex items-center gap-2 text-[13px] text-fg-muted">{num(saved.length)}<RowChevron /></span>}
            onClick={() => push({ name: "saved" })}
          />
        </SettingsGroup>}

        {(!web || area === "offers") && <SettingsGroup title={t("Offers & sharing", "العروض والمشاركة")} className="live-profile-offers">
          <ListRow
            icon={<BadgePercent />}
            title={t("Offers", "العروض")}
            subtitle={t("Seasonal deals from our travel desk", "عروض موسمية من مكتب السفر")}
            trailing={<RowChevron />}
            onClick={() => open("offers")}
          />
          <ListRow
            icon={<Gift />}
            title={t("Invite a friend", "ادعُ صديقاً")}
            subtitle={t("Send a personal invitation", "أرسل دعوة شخصية")}
            trailing={<RowChevron />}
            onClick={() => setSheet("invite")}
          />
          <ListRow
            icon={<Share2 />}
            title={t("Share Cross World", "شارك كروس وورلد")}
            subtitle={t("Send the app link", "أرسل رابط التطبيق")}
            trailing={<RowChevron />}
            onClick={() => void shareApp()}
          />
        </SettingsGroup>}

        {(!web || area === "payments") && <SettingsGroup title={t("Payments", "المدفوعات")} className="live-profile-payments">
          <ListRow
            icon={<CreditCard />}
            title={t("Payment methods", "طرق الدفع")}
            subtitle={t("How you pay and your payment history", "طرق الدفع وسجل مدفوعاتك")}
            trailing={<RowChevron />}
            onClick={() => open("payments")}
          />
        </SettingsGroup>}

        {(!web || area === "preferences") && <SettingsGroup title={t("Preferences", "التفضيلات")} className="live-profile-preferences">
          <div className="px-4 py-4">
            <p className="mb-3 flex items-center gap-2.5 text-[15px] font-medium">
              <Languages aria-hidden className="size-[19px] text-fg-muted" />
              {t("Language", "اللغة")}
            </p>
            <Segmented
              label={t("Language", "اللغة")}
              value={lang}
              onChange={setLang}
              options={[
                { value: "en", label: <span lang="en">English</span> },
                { value: "ar", label: <span lang="ar">العربية</span> },
              ]}
            />
          </div>
          <ListRow
            icon={<Earth />}
            title={t("Region", "المنطقة")}
            subtitle={region ? regionName(region, lang) : t("Not set", "غير محددة")}
            trailing={<span className="flex items-center gap-2">{region && <CountryFlag code={region} className="size-6" />}<RowChevron /></span>}
            onClick={() => setSheet("region")}
          />
          <div className="px-4 py-4">
            <p className="mb-3 flex items-center gap-2.5 text-[15px] font-medium">
              <CreditCard aria-hidden className="size-[19px] text-fg-muted" />
              {t("Currency", "العملة")}
            </p>
            <Segmented
              label={t("Currency", "العملة")}
              value={currency}
              options={[{ value: "GBP", label: "GBP (£)" }, { value: "USD", label: "USD ($)" }]}
              onChange={(value) => dispatch({ type: "SET_CURRENCY", currency: value })}
            />
            <p className="mt-2.5 text-[12.5px] text-fg-subtle">{t("Preferred currency for new quotes.", "العملة المفضلة للعروض الجديدة.")}</p>
          </div>
          <div className="px-4 py-4">
            <p className="mb-3 flex items-center gap-2.5 text-[15px] font-medium">
              <LayoutGrid aria-hidden className="size-[19px] text-fg-muted" />
              {t("Navigation style", "نمط التنقل")}
            </p>
            <Segmented<NavStyle>
              label={t("Navigation style", "نمط التنقل")}
              value={navStyle}
              onChange={(value) => dispatch({ type: "SET_NAV_STYLE", navStyle: value })}
              options={[
                { value: "orbit", label: translate(lang, "nav.style.orbit") },
                { value: "capsule", label: translate(lang, "nav.style.capsule") },
                { value: "ticket", label: translate(lang, "nav.style.ticket") },
              ]}
            />
            <p className="mt-2.5 text-[12.5px] leading-relaxed text-fg-subtle">{translate(lang, `nav.style.${navStyle}.desc`)}</p>
          </div>
        </SettingsGroup>}

        {(!web || area === "help") && <SettingsGroup title={t("Help & contact", "المساعدة والتواصل")} className="live-profile-help">
          <ListRow icon={<MessageCircle />} title={t("Chat with us", "تحدث معنا")} trailing={<RowChevron />} onClick={() => setTab("support")} />
          <ListRow icon={<Phone />} title={t("Call us", "اتصل بنا")} subtitle={<span dir="ltr">{CONTACT.phone}</span>} trailing={<RowChevron />} href={CONTACT.phoneHref} />
          <ListRow icon={<Mail />} title={t("Email us", "راسلنا")} subtitle={CONTACT.email} trailing={<RowChevron />} href={CONTACT.emailHref} />
        </SettingsGroup>}

        {(!web || area === "about") && <SettingsGroup title={t("About", "حول")} className="live-profile-about">
          <ListRow icon={<Info />} title={t("About Cross World", "عن كروس وورلد")} trailing={<RowChevron />} onClick={() => open("about")} />
          <ListRow
            icon={<Star />}
            title={t("Rate this app", "قيّم التطبيق")}
            subtitle={t("Tell us how we’re doing", "أخبرنا برأيك في خدمتنا")}
            trailing={<RowChevron />}
            onClick={() => setSheet("rate")}
          />
          <ListRow icon={<ShieldCheck />} title={t("Privacy", "الخصوصية")} trailing={<RowChevron />} onClick={() => open("privacy")} />
          <ListRow icon={<FileText />} title={t("Terms of use", "شروط الاستخدام")} trailing={<RowChevron />} onClick={() => open("terms")} />
        </SettingsGroup>}
      </div>

      </div>

      {email && !web && (
        <Button variant="danger" block className="live-profile-signout mt-8" icon={<LogOut className="size-5" />} onClick={() => setSheet("signout")}>
          {t("Sign out", "تسجيل الخروج")}
        </Button>
      )}

      <footer className="live-profile-footer mt-10 flex flex-col items-center pb-4 text-center">
        <LogoLockup className="w-[104px] opacity-90" />
        <p className="mt-1.5 text-[11.5px] text-fg-subtle">{t(`Version ${APP_VERSION}`, `الإصدار ${APP_VERSION}`)}</p>
      </footer>

      <RegionSheet open={sheet === "region"} onClose={close} />
      <ShareSheet open={sheet === "invite"} onClose={close} heading={t("Invite a friend", "ادعُ صديقاً")} content={invitation} />
      <ShareSheet open={sheet === "share"} onClose={close} heading={t("Share Cross World", "شارك كروس وورلد")} content={appShare} />
      <RateAppSheet open={sheet === "rate"} onClose={close} signedIn={Boolean(email)} onSignIn={() => { close(); open("account"); }} />
      <Sheet
        open={sheet === "signout"}
        onClose={close}
        title={t("Sign out of Cross World?", "تسجيل الخروج من كروس وورلد؟")}
        label={t("Sign out", "تسجيل الخروج")}
        footer={
          <div className="grid grid-cols-2 gap-3">
            <Button variant="secondary" onClick={close}>{t("Cancel", "إلغاء")}</Button>
            <Button loading={signingOut} onClick={() => void signOut()}>{t("Sign out", "تسجيل الخروج")}</Button>
          </div>
        }
      >
        <p className="text-[14.5px] leading-relaxed text-fg-muted">
          {t("Your trips stay safe in your account. Sign back in any time.", "تبقى رحلاتك محفوظة في حسابك. يمكنك تسجيل الدخول مجدداً في أي وقت.")}
        </p>
        {signOutError && <p role="alert" className="mt-4 rounded-2xl bg-danger/10 px-4 py-3 text-sm text-danger">{signOutError}</p>}
      </Sheet>
    </Screen>
  );
}
