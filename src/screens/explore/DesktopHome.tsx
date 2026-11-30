import { useState } from "react";
import {
  ArrowRight,
  BedDouble,
  ChevronRight,
  Globe2,
  Headset,
  Plane,
  Search,
  ShieldCheck,
  TicketsPlane,
  UserRound,
} from "lucide-react";
import { LogoMark } from "@/brand/Logo";
import { getDestination } from "@/data/destinations";
import { PHOTOS } from "@/lib/images";
import { SERVICES } from "@/navigation/items";
import { SERVICE_ROUTES } from "@/state/routes";
import { useI18n, useNav } from "@/state/store";
import { Img } from "@/ui/Img";
import { Screen } from "@/ui/Screen";
import { FlightSearchForm, type FlightSelection } from "../flights/FlightSearch";
import { HotelSearchForm, type HotelSearch } from "../services/Hotels";

const featured = ["cairo", "istanbul", "dubai", "zanzibar"].map(getDestination);

export function DesktopMasthead({
  page,
  email,
  toggleLang,
  open,
}: {
  page: string;
  email: string | null;
  toggleLang: () => void;
  open: (page: string) => void;
}) {
  const { lang, t, L } = useI18n();
  const navItems = [
    { page: "home", label: t("nav.explore") },
    { page: "flights", label: t("service.flights") },
    { page: "hotels", label: t("service.hotels") },
    { page: "holidays", label: t("service.holidays") },
  ];
  return (
    <header className="travel-masthead">
      <div className="travel-masthead-inner">
        <button
          type="button"
          className="travel-masthead-brand"
          onClick={() => open("home")}
          aria-label={L({ en: "Cross World Travel home", ar: "الصفحة الرئيسية لكروس وورلد للسفر" })}
        >
          <LogoMark className="w-10 shrink-0" />
          <span>
            {L({ en: "Cross World", ar: "كروس وورلد" })}
            <small>{L({ en: "Travel & Tourism", ar: "للسفر والسياحة" })}</small>
          </span>
        </button>
        <nav className="travel-masthead-links" aria-label={t("nav.explore")}>
          {navItems.map((item) => (
            <button
              type="button"
              key={item.page}
              onClick={() => open(item.page)}
              aria-current={page === item.page ? "page" : undefined}
            >
              {item.label}
            </button>
          ))}
        </nav>
        <div className="travel-masthead-actions">
          <button
            type="button"
            className="travel-masthead-action"
            onClick={() => open("support")}
            aria-label={t("nav.support")}
          >
            <Headset size={18} aria-hidden />
            <span>{t("nav.support")}</span>
          </button>
          <button
            type="button"
            className="travel-masthead-action"
            onClick={() => open("requests")}
            aria-label={t("nav.trips")}
          >
            <TicketsPlane size={18} aria-hidden />
            <span>{t("nav.trips")}</span>
          </button>
          <button type="button" className="travel-masthead-action" onClick={toggleLang}>
            <Globe2 size={17} aria-hidden />
            {lang === "ar" ? "English" : "العربية"}
          </button>
          <button
            type="button"
            className="travel-masthead-account"
            onClick={() => open(email ? "profile" : "account")}
          >
            <UserRound size={17} aria-hidden />
            {email ? t("nav.profile") : L({ en: "Sign in", ar: "تسجيل الدخول" })}
          </button>
        </div>
      </div>
    </header>
  );
}

export function DesktopHome({
  searchFlights,
  searchHotels,
  openPolicy,
}: {
  searchFlights: (selection: FlightSelection) => void;
  searchHotels: (search: HotelSearch) => void;
  openPolicy: (page: "privacy" | "terms") => void;
}) {
  const { t, L } = useI18n();
  const { push } = useNav();
  const [search, setSearch] = useState<"flights" | "hotels">("flights");
  return (
    <Screen className="travel-desktop-home" label={t("nav.explore")} bottomInset={30}>
      <div className="travel-web-hero">
        <Img id={PHOTOS.feluccaSunset} alt="" width={1440} height={580} priority />
        <div className="travel-web-hero-copy">
          <h1>{L({ en: "Where are you headed?", ar: "إلى أين تود السفر؟" })}</h1>
          <p>
            {L({
              en: "Find flights, explore stays and plan your next trip with Cross World Travel.",
              ar: "ابحث عن رحلات الطيران والإقامة وخطط لرحلتك القادمة مع كروس وورلد للسفر.",
            })}
          </p>
        </div>
      </div>

      <section
        className="travel-web-search-panel"
        aria-label={L({ en: "Plan your trip", ar: "خطط لرحلتك" })}
      >
        <div className="travel-web-service-bar" role="group" aria-label={t("home.services")}>
          {SERVICES.map((service) => {
            const Icon = service.icon;
            const isSearch = service.id === "flights" || service.id === "hotels";
            return (
              <button
                type="button"
                key={service.id}
                aria-pressed={isSearch ? search === service.id : undefined}
                onClick={() => {
                  if (service.id === "flights" || service.id === "hotels") setSearch(service.id);
                  else push(SERVICE_ROUTES[service.id]);
                }}
              >
                <Icon className="size-5" />
                <span>{t(service.label)}</span>
              </button>
            );
          })}
        </div>
        <div className="travel-web-search-body" hidden={search !== "flights"}>
          <FlightSearchForm onSearch={searchFlights} />
        </div>
        <div className="travel-web-search-body" hidden={search !== "hotels"}>
          <HotelSearchForm onSearch={searchHotels} />
        </div>
      </section>

      <section className="travel-web-section" aria-labelledby="desktop-destinations">
        <div className="travel-web-section-head">
          <h2 id="desktop-destinations">
            {L({ en: "Explore destinations", ar: "استكشف الوجهات" })}
          </h2>
          <button type="button" onClick={() => push({ name: "search" })}>
            <Search size={16} aria-hidden />
            {L({ en: "Find a place", ar: "ابحث عن مكان" })}
          </button>
        </div>
        <div className="travel-web-destination-grid">
          {featured.map((destination) => (
            <button
              type="button"
              className="travel-web-destination"
              key={destination.id}
              onClick={() => push({ name: "destination", id: destination.id })}
            >
              <Img id={destination.image} alt="" width={500} height={350} />
              <span className="travel-web-destination-copy">
                <small>{L(destination.region)}</small>
                <strong>{L(destination.name)}</strong>
              </span>
              <ArrowRight size={19} className="travel-web-card-arrow rtl:rotate-180" aria-hidden />
            </button>
          ))}
        </div>
      </section>

      <section className="travel-web-section" aria-labelledby="desktop-travel-services">
        <div className="travel-web-section-head">
          <h2 id="desktop-travel-services">
            {L({ en: "Plan beyond the flight", ar: "خطط لبقية رحلتك" })}
          </h2>
        </div>
        <div className="travel-web-feature-grid">
          {(
            [
              {
                route: "egypt",
                icon: ShieldCheck,
                label: "service.egypt",
                description: "service.egypt.desc",
                image: PHOTOS.pyramidsSky,
              },
              {
                route: "umrah",
                icon: Plane,
                label: "service.umrah",
                description: "service.umrah.desc",
                image: PHOTOS.kaabaCourtyard,
              },
              {
                route: "hotels",
                icon: BedDouble,
                label: "service.hotels",
                description: "service.hotels.desc",
                image: PHOTOS.hotelBright,
              },
            ] as const
          ).map(({ route, icon: Icon, label, description, image }) => (
            <button
              type="button"
              className="travel-web-feature"
              key={route}
              onClick={() => push({ name: route })}
            >
              <Img id={image} alt="" width={520} height={300} />
              <span className="travel-web-feature-copy">
                <span className="travel-web-feature-icon">
                  <Icon size={19} aria-hidden />
                </span>
                <span>
                  <strong>{t(label)}</strong>
                  <small>{t(description)}</small>
                </span>
                <ChevronRight size={17} className="shrink-0 rtl:rotate-180" aria-hidden />
              </span>
            </button>
          ))}
        </div>
      </section>

      <footer className="travel-web-footer">
        <div>
          <LogoMark className="w-11" />
          <span>{t("brand.company")}</span>
        </div>
        <div>
          <button type="button" onClick={() => push(SERVICE_ROUTES.visa)}>
            {t("service.visa")}
          </button>
          <button type="button" onClick={() => openPolicy("privacy")}>
            {L({ en: "Privacy policy", ar: "سياسة الخصوصية" })}
          </button>
          <button type="button" onClick={() => openPolicy("terms")}>
            {L({ en: "Terms of service", ar: "شروط الخدمة" })}
          </button>
        </div>
      </footer>
    </Screen>
  );
}
