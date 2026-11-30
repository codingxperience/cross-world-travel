import {
  ArrowRight,
  Compass,
  Globe2,
  Headset,
  PanelLeft,
  Search,
  TicketsPlane,
  UserRound,
} from "lucide-react";
import type { AnchorHTMLAttributes } from "react";
import { LogoMark } from "@/brand/Logo";
import { SERVICES } from "@/navigation/items";
import type { Localized } from "@/lib/i18n";
import type { ServiceId } from "@/state/routes";
import { useI18n } from "@/state/store";

export type OpenPage = (page: string) => void;

export function WebLink({
  page,
  open,
  onClick,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & {
  page: string;
  open: OpenPage;
}) {
  return (
    <a
      {...props}
      href={"#" + page}
      onClick={(event) => {
        onClick?.(event);
        if (
          event.defaultPrevented ||
          event.metaKey ||
          event.ctrlKey ||
          event.altKey ||
          event.shiftKey
        )
          return;
        event.preventDefault();
        open(page);
      }}
    />
  );
}

export function DesktopMasthead({
  page,
  email,
  toggleLang,
  open,
  toggleRail,
  railExpanded,
}: {
  page: string;
  email: string | null;
  toggleLang: () => void;
  open: OpenPage;
  toggleRail?: () => void;
  railExpanded: boolean;
}) {
  const { lang, t, L } = useI18n();
  const account = email ? t("nav.profile") : L({ en: "Sign in", ar: "تسجيل الدخول" });
  const section = page.split("/")[0];
  return (
    <header className="travel-masthead">
      <div className="travel-masthead-inner">
        <div className="travel-masthead-start">
          {toggleRail && (
            <button
              type="button"
              className="travel-masthead-action travel-rail-toggle"
              onClick={toggleRail}
              aria-expanded={railExpanded}
              aria-controls="travel-service-rail"
              aria-label={L({
                en: "Toggle service navigation",
                ar: "توسيع أو طي قائمة الخدمات",
              })}
            >
              <PanelLeft size={20} aria-hidden />
            </button>
          )}
          <WebLink
            page="home"
            open={open}
            className="travel-masthead-brand"
            aria-label={L({
              en: "Cross World Travel home",
              ar: "الصفحة الرئيسية لكروس وورلد للسفر",
            })}
          >
            <LogoMark tone="light" className="w-10 shrink-0" />
            <span>
              {L({ en: "Cross World", ar: "كروس وورلد" })}
              <small>{L({ en: "Travel & Tourism", ar: "للسفر والسياحة" })}</small>
            </span>
          </WebLink>
        </div>
        {page === "home" ? (
          <WebLink page="search" open={open} className="travel-masthead-search">
            <Search size={17} aria-hidden />
            {L({ en: "Find a destination or service", ar: "ابحث عن وجهة أو خدمة" })}
          </WebLink>
        ) : (
          <nav className="travel-masthead-links" aria-label={t("home.services")}>
            {["flights", "hotels", "holidays", "egypt"].map((id) => {
              const service = SERVICES.find((item) => item.id === id)!;
              return (
                <WebLink
                  key={id}
                  page={id}
                  open={open}
                  aria-current={section === id ? "page" : undefined}
                >
                  {t(service.label)}
                </WebLink>
              );
            })}
          </nav>
        )}
        <div className="travel-masthead-actions">
          <WebLink
            page="support"
            open={open}
            className="travel-masthead-action"
            aria-label={t("nav.support")}
          >
            <Headset size={18} aria-hidden />
            <span>{t("nav.support")}</span>
          </WebLink>
          <WebLink
            page="requests"
            open={open}
            className="travel-masthead-action"
            aria-label={t("nav.trips")}
          >
            <TicketsPlane size={18} aria-hidden />
            <span>{t("nav.trips")}</span>
          </WebLink>
          <button
            type="button"
            className="travel-masthead-action travel-language"
            onClick={toggleLang}
          >
            <Globe2 size={17} aria-hidden />
            {lang === "ar" ? "English" : "العربية"}
          </button>
          <WebLink
            page={email ? "profile" : "account"}
            open={open}
            className="travel-masthead-account"
            aria-label={account}
          >
            <UserRound size={17} aria-hidden />
            <span>{account}</span>
          </WebLink>
        </div>
      </div>
    </header>
  );
}

const compactLabels: Partial<Record<ServiceId, Localized>> = {
  umrah: { en: "Umrah", ar: "العمرة" },
  visa: { en: "Visas", ar: "التأشيرات" },
  egypt: { en: "Egypt", ar: "مصر" },
};

export function DesktopServiceRail({ open, compact }: { open: OpenPage; compact: boolean }) {
  const { t, L } = useI18n();
  const utilities = [
    {
      page: "search",
      icon: Search,
      label: L({ en: "Find a destination", ar: "ابحث عن وجهة" }),
      short: L({ en: "Find", ar: "ابحث" }),
    },
    { page: "requests", icon: TicketsPlane, label: t("nav.trips") },
    { page: "support", icon: Headset, label: t("nav.support") },
  ];
  return (
    <nav className="travel-service-rail" id="travel-service-rail" aria-label={t("home.services")}>
      <div className="travel-rail-group">
        <WebLink page="home" open={open} aria-current="page" title={t("nav.explore")}>
          <Compass size={19} aria-hidden />
          <span>{t("nav.explore")}</span>
        </WebLink>
      </div>
      <div className="travel-rail-group">
        {SERVICES.map(({ id, label, icon: Icon }) => (
          <WebLink key={id} page={id} open={open} title={t(label)} aria-label={t(label)}>
            <Icon className="size-[19px]" />
            <span>{compact && compactLabels[id] ? L(compactLabels[id]) : t(label)}</span>
          </WebLink>
        ))}
      </div>
      <div className="travel-rail-group">
        {utilities.map(({ page, icon: Icon, label, short }) => (
          <WebLink key={page} page={page} open={open} title={label} aria-label={label}>
            <Icon size={19} aria-hidden />
            <span>{compact && short ? short : label}</span>
          </WebLink>
        ))}
      </div>
    </nav>
  );
}

export function DesktopFooter({ open }: { open: OpenPage }) {
  const { t, L } = useI18n();
  return (
    <footer className="travel-web-footer">
      <div className="travel-footer-inner">
        <div className="travel-footer-brand">
          <LogoMark className="w-11" />
          <strong>{t("brand.company")}</strong>
          <small>{t("brand.location")}</small>
        </div>
        <div>
          <h2>{t("home.services")}</h2>
          <ul>
            {SERVICES.map(({ id, label }) => (
              <li key={id}>
                <WebLink page={id} open={open}>
                  {t(label)}
                </WebLink>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2>{L({ en: "Your trip", ar: "رحلتك" })}</h2>
          <ul>
            <li>
              <WebLink page="requests" open={open}>
                {t("nav.trips")}
              </WebLink>
            </li>
            <li>
              <WebLink page="support" open={open}>
                {t("nav.support")} <ArrowRight size={14} className="rtl:rotate-180" aria-hidden />
              </WebLink>
            </li>
          </ul>
        </div>
        <div>
          <h2>{L({ en: "Company", ar: "الشركة" })}</h2>
          <ul>
            <li>
              <a href="/privacy">{L({ en: "Privacy policy", ar: "سياسة الخصوصية" })}</a>
            </li>
            <li>
              <a href="/terms">{L({ en: "Terms of service", ar: "شروط الخدمة" })}</a>
            </li>
          </ul>
        </div>
      </div>
    </footer>
  );
}
