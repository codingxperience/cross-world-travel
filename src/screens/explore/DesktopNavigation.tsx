import { BedDouble, Bookmark, ChevronDown, Ellipsis, Globe2, Headset, LogOut, Plane, ShieldCheck, TicketsPlane, TreePalm, UserRound } from "lucide-react";
import { useEffect, useRef, useState, type AnchorHTMLAttributes } from "react";
import { LogoMark } from "@/brand/Logo";
import { SERVICES } from "@/navigation/items";
import { useI18n, useToast } from "@/state/store";
import { useProfilePhoto } from "@/mobile/ProfileAvatar";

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

const primary = ["flights", "hotels", "egypt", "holidays"];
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
        aria-label={L({ en: "More services", ar: "خدمات أخرى" })}
        data-active={
          extraServices.some(({ id }) => id === section) || undefined
        }
      >
        <Ellipsis className="travel-service-icon" aria-hidden />
        <span>{L({ en: "More", ar: "المزيد" })}</span>
        <ChevronDown className="travel-service-chevron stroke-[2.5] text-orange-300" size={17} aria-hidden />
      </summary>
      <div className="travel-menu-list">
        {extraServices.map(({ id, label, icon: Icon }) => (
          <WebLink
            key={id}
            open={visit}
            page={id}
            aria-current={section === id ? "page" : undefined}
          >
            <span aria-hidden="true"><Icon className="size-[18px]" /></span>
            {t(label)}
          </WebLink>
        ))}

      </div>
    </details>
  );
}

export function DesktopMasthead({
  page,
  email,
  fullName,
  toggleLang,
  open,
  onSignOut,
}: {
  page: string;
  email: string | null;
  fullName: string | null;
  toggleLang: () => void;
  open: OpenPage;
  onSignOut: () => Promise<void>;
}) {
  const { lang, t, L } = useI18n();
  const toast = useToast();
  const { src: photo } = useProfilePhoto();
  const section = page === "home" ? "flights" : page.split("/")[0];
  const account = email ? t("nav.profile") : L({ en: "Sign in", ar: "تسجيل الدخول" });
  const accountMenu = useRef<HTMLDetailsElement>(null);
  const accountTrigger = useRef<HTMLElement>(null);
  const [signingOut, setSigningOut] = useState(false);
  const displayName = fullName?.trim() || email?.split("@")[0] || L({ en: "Traveller", ar: "مسافر" });
  const initials = displayName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (accountMenu.current?.open && event.target instanceof Node && !accountMenu.current.contains(event.target))
        accountMenu.current.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);
  function visit(target: string) {
    if (accountMenu.current) accountMenu.current.open = false;
    open(target);
  }
  async function signOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await onSignOut();
      if (accountMenu.current) accountMenu.current.open = false;
    } catch (error) {
      toast(error instanceof Error ? error.message : L({ en: "Could not sign out. Try again.", ar: "تعذّر تسجيل الخروج. حاول مجدداً." }));
    } finally {
      setSigningOut(false);
    }
  }
  return (
    <header className="travel-masthead">
      <div className="travel-masthead-inner">
        <WebLink
          page="home"
          open={open}
          className="travel-masthead-brand"
          aria-label={L({ en: "Cross World Travel home", ar: "الصفحة الرئيسية لكروس وورلد للسفر" })}
        >
          <LogoMark tone="dark" className="w-14 shrink-0" />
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
            <Plane className="travel-service-icon" aria-hidden />
            <span>{t("service.flights")}</span>
          </WebLink>
          <WebLink
            page="hotels"
            open={open}
            aria-current={section === "hotels" ? "page" : undefined}
          >
            <BedDouble className="travel-service-icon" aria-hidden />
            <span>{t("service.hotels")}</span>
          </WebLink>
          <WebLink
            page="egypt"
            open={open}
            aria-current={["egypt", "approval"].includes(section) ? "page" : undefined}
            aria-label={L({ en: "Egypt approval", ar: "الموافقة الأمنية لمصر" })}
          >
            <ShieldCheck className="travel-service-icon" aria-hidden />
            <span className="travel-egypt-label">{L({ en: "Egypt approval", ar: "الموافقة الأمنية لمصر" })}</span>
            <span className="travel-egypt-short" aria-hidden="true">{L({ en: "Egypt", ar: "مصر" })}</span>
          </WebLink>
          <WebLink page="holidays" open={open} aria-current={section === "holidays" ? "page" : undefined}>
            <TreePalm className="travel-service-icon" aria-hidden />
            <span>{t("service.holidays")}</span>
          </WebLink>
          <MoreServices key={page} section={section} open={open} />
        </nav>
        <div className="travel-masthead-actions">
          <WebLink page="requests" open={open} aria-label={t("nav.trips")}
            aria-current={section === "requests" || section === "trip" ? "page" : undefined}>
            <TicketsPlane size={18} aria-hidden />
            <span>{t("nav.trips")}</span>
          </WebLink>
          <WebLink
            page="support"
            aria-current={section === "support" ? "page" : undefined}
            open={open}
            aria-label={t("nav.support")}
            title={t("nav.support")}
          >
            <Headset size={18} aria-hidden />
            <span>{t("nav.support")}</span>
          </WebLink>
          <button type="button" onClick={toggleLang}>
            <Globe2 size={16} aria-hidden />
            {lang === "ar" ? "English" : "العربية"}
          </button>
          {email ? (
            <details
              ref={accountMenu}
              className="travel-account-menu"
              onBlur={(event) => {
                if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
                  event.currentTarget.open = false;
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape" && accountMenu.current?.open) {
                  accountMenu.current.open = false;
                  accountTrigger.current?.focus();
                }
              }}
            >
              <summary ref={accountTrigger} className="travel-account-link" aria-label={L({ en: "Account menu", ar: "قائمة الحساب" })}>
                <span className="travel-account-avatar" aria-hidden="true">{photo ? <img src={photo} alt="" /> : initials || <UserRound size={16} />}</span>
                <span className="travel-account-trigger-label">{fullName?.trim().split(/\s+/)[0] || account}</span>
                <ChevronDown className="stroke-[2.5] text-orange-300" size={17} aria-hidden="true" />
              </summary>
              <div className="travel-account-popover">
                <div className="travel-account-summary">
                  <span className="travel-account-avatar travel-account-avatar-large" aria-hidden="true">{photo ? <img src={photo} alt="" /> : initials || <UserRound size={18} />}</span>
                  <span className="travel-account-identity">
                    <strong>{displayName}</strong>
                    <small>{email}</small>
                  </span>
                </div>
                <nav aria-label={L({ en: "Account links", ar: "روابط الحساب" })}>
                  <WebLink page="requests" open={visit}><TicketsPlane size={17} aria-hidden="true" />{L({ en: "My trips", ar: "رحلاتي" })}</WebLink>
                  <WebLink page="profile" open={visit}><UserRound size={17} aria-hidden="true" />{L({ en: "Manage account", ar: "إدارة الحساب" })}</WebLink>
                  <WebLink page="saved" open={visit}><Bookmark size={17} aria-hidden="true" />{L({ en: "Saved places", ar: "الأماكن المحفوظة" })}</WebLink>
                  <button type="button" disabled={signingOut} onClick={() => void signOut()}>
                    <LogOut size={17} aria-hidden="true" />{signingOut ? L({ en: "Signing out…", ar: "جارٍ تسجيل الخروج…" }) : L({ en: "Sign out", ar: "تسجيل الخروج" })}
                  </button>
                </nav>
              </div>
            </details>
          ) : (
            <WebLink page="account" open={open} className="travel-account-link" aria-label={account}>
              <UserRound size={16} aria-hidden />
              {account}
            </WebLink>
          )}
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
          <LogoMark tone="dark" className="w-8" />
          <strong>{t("brand.company")}</strong>
        </div>
        <a href="/privacy">{L({ en: "Privacy policy", ar: "سياسة الخصوصية" })}</a>
        <a href="/terms">{L({ en: "Terms of service", ar: "شروط الخدمة" })}</a>
      </div>
    </footer>
  );
}
