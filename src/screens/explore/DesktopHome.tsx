import { ArrowRight, CalendarDays, Headset, Search, ShieldCheck } from "lucide-react";
import { getDestination } from "@/data/destinations";
import type { Localized } from "@/lib/i18n";
import { PHOTOS } from "@/lib/images";
import { SERVICES } from "@/navigation/items";
import type { ServiceId } from "@/state/routes";
import { useI18n } from "@/state/store";
import { Screen } from "@/ui/Screen";
import { FlightSearchForm, type FlightSelection } from "../flights/FlightSearch";
import { HotelSearchForm, type HotelSearch } from "../services/Hotels";
import { Places, WebHero } from "./DesktopCatalog";
import { DesktopFooter, WebLink, type OpenPage } from "./DesktopNavigation";
import {
  flightIntro,
  flightPlaces,
  hotelIntro,
  stayPlaces,
  TravelFeature,
} from "./DesktopServices";

type ServiceCard = {
  title: Localized;
  description: Localized;
  image: string;
  action: Localized;
  details: Localized;
};

const services: Record<Exclude<ServiceId, "flights" | "hotels">, ServiceCard> = {
  holidays: {
    title: { en: "Make time for a getaway", ar: "خصص وقتاً لعطلة" },
    description: {
      en: "Explore city breaks, beach stays and itineraries you can discuss with the travel desk.",
      ar: "استكشف عطلات المدن والشواطئ وبرامج الرحلات التي يمكنك مناقشتها مع مكتب السفر.",
    },
    image: PHOTOS.redSeaBeach,
    details: {
      en: "Choose a package to ask the desk about dates and availability.",
      ar: "اختر باقة للاستفسار من المكتب عن التواريخ والتوافر.",
    },
    action: { en: "Browse holiday packages", ar: "تصفح باقات العطلات" },
  },
  umrah: {
    title: { en: "Plan your pilgrimage", ar: "خطط لرحلتك المقدسة" },
    description: {
      en: "Review Umrah packages or speak to the desk about your Hajj plans.",
      ar: "راجع باقات العمرة أو تحدث إلى المكتب بشأن خطط الحج.",
    },
    image: PHOTOS.kaabaCourtyard,
    details: {
      en: "Ask about an Umrah package or open a separate Hajj enquiry.",
      ar: "استفسر عن باقة عمرة أو أرسل استفساراً منفصلاً عن الحج.",
    },
    action: { en: "Explore Umrah and Hajj", ar: "استكشف العمرة والحج" },
  },
  visa: {
    title: { en: "Get help with your visa", ar: "احصل على مساعدة بشأن التأشيرة" },
    description: {
      en: "Choose a destination and ask the travel desk which documents you need.",
      ar: "اختر الوجهة واسأل مكتب السفر عن المستندات المطلوبة.",
    },
    image: PHOTOS.passportStamps,
    details: {
      en: "Have your passport nationality and planned travel dates on hand.",
      ar: "جهّز بيانات جنسية جواز السفر وتواريخ السفر المخطط لها.",
    },
    action: { en: "Browse visa destinations", ar: "تصفح وجهات التأشيرات" },
  },
  egypt: {
    title: { en: "Apply for Egypt security approval", ar: "قدّم طلب الموافقة الأمنية لمصر" },
    description: {
      en: "Check your passport eligibility, apply online and track progress in Trips.",
      ar: "تحقق من أهلية جواز سفرك وقدّم طلبك إلكترونياً وتابع التقدم في قسم الرحلات.",
    },
    image: PHOTOS.sphinxPyramid,
    details: {
      en: "Have your passport, passport photo and flight ticket ready.",
      ar: "جهّز جواز السفر والصورة الشخصية وتذكرة الطيران.",
    },
    action: { en: "Check passport eligibility", ar: "تحقق من أهلية جواز السفر" },
  },
};

const explorePlaces = ["cairo", "zanzibar", "istanbul", "dubai"].map((id) => {
  const destination = getDestination(id);
  return {
    page: "destination/" + id,
    title: destination.name,
    region: destination.region,
    image: destination.image,
  };
});

const homeFacts = [
  {
    icon: Search,
    title: { en: "Explore as a guest", ar: "استكشف كزائر" },
    description: {
      en: "Browse flights, stays and travel services before you sign in.",
      ar: "تصفح رحلات الطيران والإقامات وخدمات السفر قبل تسجيل الدخول.",
    },
  },
  {
    icon: CalendarDays,
    title: { en: "Manage your requests", ar: "تابع طلباتك" },
    description: {
      en: "See updates, quotes and messages from the desk in Trips.",
      ar: "اعرض التحديثات والعروض ورسائل المكتب في قسم الرحلات.",
    },
  },
  {
    icon: ShieldCheck,
    title: { en: "Upload your travel documents", ar: "ارفع مستندات سفرك" },
    description: {
      en: "Upload the requested paperwork from your application or travel request.",
      ar: "ارفع المستندات المطلوبة من داخل طلب السفر أو الطلب الإلكتروني.",
    },
  },
];

export function DesktopHome({
  active,
  selectService,
  open,
  flightDraft,
  hotelDraft,
  searchFlights,
  searchHotels,
}: {
  active: ServiceId;
  selectService: (service: ServiceId) => void;
  open: OpenPage;
  flightDraft?: FlightSelection;
  hotelDraft?: HotelSearch;
  searchFlights: (selection: FlightSelection) => void;
  searchHotels: (search: HotelSearch) => void;
}) {
  const { t, L } = useI18n();
  const service = active === "flights" || active === "hotels" ? null : services[active];
  const hero =
    active === "flights"
      ? {
          ...flightIntro,
          image: PHOTOS.istanbulAerial,
          title: { en: "Where will you fly next?", ar: "إلى أين ستسافر بعد ذلك؟" },
        }
      : active === "hotels"
        ? {
            ...hotelIntro,
            image: PHOTOS.hotelBright,
            title: { en: "Make yourself at home", ar: "إقامة تشعرك وكأنك في بيتك" },
          }
        : service!;

  return (
    <Screen
      className="travel-desktop-home travel-web-catalog"
      surfaceClassName="travel-public-surface"
      label={t("nav.explore")}
    >
      <div className="travel-catalog-content travel-home-start">
        <WebHero image={hero.image} title={hero.title} description={hero.description} home />
        <section
          className="travel-web-search-panel travel-web-home-panel"
          aria-label={L({ en: "Plan your trip", ar: "خطط لرحلتك" })}
        >
          <div className="travel-web-service-bar" role="group" aria-label={t("home.services")}>
            {SERVICES.map(({ id, label, icon: Icon }) => (
              <button
                type="button"
                key={id}
                onClick={() => selectService(id)}
                aria-pressed={active === id}
                aria-controls="home-active-service"
              >
                <span className="travel-service-icon">
                  <Icon className="size-[21px]" />
                </span>
                <span>{t(label)}</span>
              </button>
            ))}
          </div>
          <div id="home-active-service" className="travel-web-search-body">
            <div hidden={active !== "flights"}>
              <FlightSearchForm initial={flightDraft} onSearch={searchFlights} />
            </div>
            <div hidden={active !== "hotels"}>
              <HotelSearchForm initial={hotelDraft} onSearch={searchHotels} />
            </div>
            {service && (
              <div className="travel-home-action">
                <p>{L(service.details)}</p>
                <WebLink page={active} open={open} className="travel-primary-link">
                  {L(service.action)}{" "}
                  <ArrowRight size={18} className="rtl:rotate-180" aria-hidden />
                </WebLink>
              </div>
            )}
          </div>
        </section>

        {active === "flights" && (
          <Places
            title={{ en: "Explore flight destinations", ar: "استكشف وجهات الطيران" }}
            places={flightPlaces}
            open={open}
          />
        )}
        {active === "hotels" && (
          <Places
            title={{ en: "Where to stay", ar: "أماكن الإقامة" }}
            places={stayPlaces}
            open={open}
          />
        )}
        {service && (
          <Places
            title={{ en: "Explore destinations", ar: "استكشف الوجهات" }}
            places={explorePlaces}
            open={open}
          >
            <WebLink page="search" open={open} className="travel-text-link">
              <Search size={17} aria-hidden />
              {L({ en: "Find a destination", ar: "ابحث عن وجهة" })}
            </WebLink>
          </Places>
        )}

        <section className="travel-web-section">
          <h2>{L({ en: "Plan the rest of your journey", ar: "خطط لبقية رحلتك" })}</h2>
          <div className="travel-editorial-grid">
            {(["egypt", "umrah", "holidays", "visa"] as const)
              .filter((id) => id !== active)
              .slice(0, 2)
              .map((id) => (
                <TravelFeature key={id} page={id} open={open} {...services[id]} />
              ))}
          </div>
        </section>

        <section className="travel-web-section travel-home-facts">
          <div className="travel-web-section-head">
            <h2>{L({ en: "From planning to departure", ar: "من التخطيط إلى المغادرة" })}</h2>
            <WebLink page="support" open={open} className="travel-text-link">
              <Headset size={17} aria-hidden />
              {t("nav.support")}
            </WebLink>
          </div>
          <div className="travel-service-facts">
            {homeFacts.map(({ icon: Icon, title, description }) => (
              <article key={title.en}>
                <span className="travel-fact-icon">
                  <Icon size={22} aria-hidden />
                </span>
                <h3>{L(title)}</h3>
                <p>{L(description)}</p>
              </article>
            ))}
          </div>
        </section>
      </div>
      <DesktopFooter open={open} />
    </Screen>
  );
}
