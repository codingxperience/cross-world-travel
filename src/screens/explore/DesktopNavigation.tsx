import { ChevronDown, Globe2, Headset, Search, TicketsPlane, UserRound } from "lucide-react";
import { useEffect, useRef, type AnchorHTMLAttributes } from "react";
import { LogoMark } from "@/brand/Logo";
import { SERVICES } from "@/navigation/items";
import { useI18n } from "@/state/store";

export type OpenPage = (page: string) => void;

export function WebLink({
  page,
  open,
  onClick,
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { page: string; open: OpenPage }) {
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

const primary = ["flights", "hotels", "egypt"];
const extraServices = SERVICES.filter(({ id }) => !primary.includes(id));

function MoreServices({ section, open }: { section: string; open: OpenPage }) {
  const { t, L } = useI18n();
  const menu = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  useEffect(() => {
    const closeOutside = (e: PointerEvent) => {
      if (menu.current?.open && e.target instanceof Node && !menu.current.contains(e.target))
        menu.current.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);
  function visit(page: string) {
    if (menu.current) menu.current.open = false;
    open(page);
  }
  return (
    <details
      ref={menu}
      className="travel-service-menu"
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))
          e.currentTarget.open = false;
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape" && menu.current?.open) {
          menu.current.open = false;
          trigger.current?.focus();
        }
      }}
    >
      <summary
        ref={trigger}
        data-active={
          extraServices.some(({ id }) => id === section) || section === "search" || undefined
        }
      >
        {L({ en: "More services", ar: "خدمات أخرى" })}
        <ChevronDown size={15} aria-hidden />
      </summary>
      <div className="travel-menu-list">
        {extraServices.map(({ id, label, icon: Icon }) => (
          <WebLink
            key={id}
            open={visit}
            page={id}
            aria-current={section === id ? "page" : undefined}
          >
            <Icon className="size-[18px]" />
            {t(label)}
          </WebLink>
        ))}
        <WebLink
          open={visit}
          page="search"
          aria-current={section === "search" ? "page" : undefined}
        >
          <Search size={18} aria-hidden />
          {L({ en: "Find a destination", ar: "ابحث عن وجهة" })}
        </WebLink>
      </div>
    </details>
  );
}

export function DesktopMasthead({
  page,
  email,
  toggleLang,
  open,
}: {
  page: string;
  email: string | null;
  toggleLang: () => void;
  open: OpenPage;
}) {
  const { lang, t, L } = useI18n();
  const section = page === "home" ? "flights" : page.split("/")[0];
  const account = email ? t("nav.profile") : L({ en: "Sign in", ar: "تسجيل الدخول" });
  return (
    <header className="travel-masthead">
      <div className="travel-masthead-inner">
        <WebLink
          page="home"
          open={open}
          className="travel-masthead-brand"
          aria-label={L({ en: "Cross World Travel home", ar: "الصفحة الرئيسية لكروس وورلد للسفر" })}
        >
          <LogoMark tone="light" className="w-11 shrink-0" />
          <span>
            {L({ en: "Cross World", ar: "كروس وورلد" })}
            <small>{L({ en: "Travel & Tourism", ar: "للسفر والسياحة" })}</small>
          </span>
        </WebLink>
        <nav className="travel-service-nav" aria-label={t("home.services")}>
          <WebLink
            page="flights"
            open={open}
            aria-current={section === "flights" ? "page" : undefined}
          >
            {t("service.flights")}
          </WebLink>
          <WebLink
            page="hotels"
            open={open}
            aria-current={section === "hotels" ? "page" : undefined}
          >
            {t("service.hotels")}
          </WebLink>
          <WebLink
            page="egypt"
            open={open}
            aria-current={["egypt", "approval"].includes(section) ? "page" : undefined}
          >
            {L({ en: "Egypt approval", ar: "الموافقة الأمنية لمصر" })}
          </WebLink>
          <MoreServices key={page} section={section} open={open} />
        </nav>
        <div className="travel-masthead-actions">
          <WebLink
            page="support"
            open={open}
            aria-label={t("nav.support")}
            title={t("nav.support")}
          >
            <Headset size={18} aria-hidden />
            <span>{t("nav.support")}</span>
          </WebLink>
          <WebLink page="requests" open={open} aria-label={t("nav.trips")} title={t("nav.trips")}>
            <TicketsPlane size={18} aria-hidden />
            <span>{t("nav.trips")}</span>
          </WebLink>
          <button type="button" onClick={toggleLang}>
            <Globe2 size={16} aria-hidden />
            {lang === "ar" ? "English" : "العربية"}
          </button>
          <WebLink
            page={email ? "profile" : "account"}
            open={open}
            className="travel-account-link"
            aria-label={account}
          >
            <UserRound size={16} aria-hidden />
            {account}
          </WebLink>
        </div>
      </div>
    </header>
  );
}

export function DesktopFooter() {
  const { t, L } = useI18n();
  return (
    <footer className="travel-web-footer">
      <div className="travel-footer-inner">
        <div>
          <LogoMark tone="light" className="w-8" />
          <strong>{t("brand.company")}</strong>
        </div>
        <a href="/privacy">{L({ en: "Privacy policy", ar: "سياسة الخصوصية" })}</a>
        <a href="/terms">{L({ en: "Terms of service", ar: "شروط الخدمة" })}</a>
      </div>
    </footer>
  );
}
