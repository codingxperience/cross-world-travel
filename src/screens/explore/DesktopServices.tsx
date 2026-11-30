import {
  ArrowRight,
  CalendarCheck2,
  Globe2,
  Headset,
  Plane,
  ReceiptText,
  Search,
  Users,
} from "lucide-react";
import { getDestination } from "@/data/destinations";
import { HOTEL_CITIES } from "@/data/hotels";
import type { Localized } from "@/lib/i18n";
import { PHOTOS } from "@/lib/images";
import { useI18n } from "@/state/store";
import { Img } from "@/ui/Img";
import { Screen } from "@/ui/Screen";
import { FlightSearchForm, type FlightSelection } from "../flights/FlightSearch";
import { HotelSearchForm, makeHotelSearch, type HotelSearch } from "../services/Hotels";
import { Places, TravelQuestions, WebHero, type PlaceCard } from "./DesktopCatalog";
import { DesktopFooter, WebLink, type OpenPage } from "./DesktopNavigation";

export const flightPlaces: PlaceCard[] = ["cairo", "dubai", "istanbul", "zanzibar"].map((id) => {
  const destination = getDestination(id);
  return {
    title: destination.name,
    region: destination.region,
    image: destination.image,
    code: destination.airport,
    page: "flights?to=" + destination.airport,
  };
});

export const stayPlaces: PlaceCard[] = HOTEL_CITIES.map((city) => {
  const destination = getDestination(city.destinationId);
  return {
    title: city.name,
    region: destination.region,
    image: destination.image,
    page: "hotels?city=" + city.id,
  };
});

export const flightIntro = {
  title: { en: "Find a flight that fits", ar: "اعثر على الرحلة التي تناسبك" },
  description: {
    en: "Search worldwide airports, build a multi-city itinerary and ask the travel desk for a quote.",
    ar: "ابحث في مطارات العالم وخطط لرحلة عبر عدة مدن واطلب عرض سعر من مكتب السفر.",
  },
};

export const hotelIntro = {
  title: { en: "Find your next stay", ar: "اعثر على إقامتك القادمة" },
  description: {
    en: "Explore stays by destination and ask the travel desk to check rooms for your dates.",
    ar: "استكشف خيارات الإقامة حسب الوجهة واطلب من مكتب السفر التحقق من الغرف المتاحة في تواريخك.",
  },
};

const flightFacts = [
  {
    icon: Globe2,
    title: { en: "Search worldwide", ar: "ابحث حول العالم" },
    body: {
      en: "Look up departure and arrival airports by city, country, name or IATA code.",
      ar: "ابحث عن مطاري المغادرة والوصول باسم المدينة أو الدولة أو المطار أو رمز إياتا.",
    },
  },
  {
    icon: Plane,
    title: { en: "Build your itinerary", ar: "خطط لمسار رحلتك" },
    body: {
      en: "Choose a return, one-way or multi-city trip and set your cabin and stop preferences.",
      ar: "اختر رحلة ذهاب وعودة أو ذهاب فقط أو عدة مدن، وحدد فئة المقعد وعدد التوقفات.",
    },
  },
  {
    icon: ReceiptText,
    title: { en: "Get a quote", ar: "احصل على عرض سعر" },
    body: {
      en: "Send your itinerary to the desk to confirm availability and review a fare.",
      ar: "أرسل مسار رحلتك إلى المكتب للتحقق من التوافر ومراجعة السعر.",
    },
  },
];

const stayFacts = [
  {
    icon: Search,
    title: { en: "Choose your area", ar: "اختر المنطقة المناسبة" },
    body: {
      en: "Browse stays by city and compare the neighbourhood and facilities.",
      ar: "تصفح الإقامات حسب المدينة وقارن بين الأحياء والمرافق.",
    },
  },
  {
    icon: Users,
    title: { en: "Set rooms and guests", ar: "حدد الغرف والضيوف" },
    body: {
      en: "Include the rooms, guests and dates when you send your enquiry.",
      ar: "أدرج عدد الغرف والضيوف وتواريخ الإقامة عند إرسال استفسارك.",
    },
  },
  {
    icon: CalendarCheck2,
    title: { en: "Confirm your stay", ar: "أكّد إقامتك" },
    body: {
      en: "The desk checks availability. You can review the quote and reply in Trips.",
      ar: "يتحقق المكتب من التوافر. يمكنك مراجعة العرض والرد في قسم الرحلات.",
    },
  },
];

const flightQuestions = [
  {
    question: {
      en: "Can I search for flights as a guest?",
      ar: "هل يمكنني البحث عن رحلات الطيران كزائر؟",
    },
    answer: {
      en: "Yes. Search airports and published routes as a guest. Sign in when you want to submit a quote request or track it.",
      ar: "نعم. يمكنك البحث عن المطارات والمسارات المنشورة كزائر. سجّل الدخول لإرسال طلب عرض سعر أو متابعته.",
    },
  },
  {
    question: { en: "What does Everywhere show?", ar: "ما الذي يظهر عند اختيار كل الوجهات؟" },
    answer: {
      en: "Choose a departure airport and dates to see destinations with flights published by the travel desk. Return searches check availability in both directions.",
      ar: "اختر مطار المغادرة والتواريخ لعرض وجهات الرحلات التي نشرها مكتب السفر. يتحقق بحث الذهاب والعودة من الاتجاهين.",
    },
  },
  {
    question: { en: "How can I get a fare for my route?", ar: "كيف أحصل على سعر لرحلتي؟" },
    answer: {
      en: "Search your route and select Request flight quote. The desk can check the itinerary and share a quote in Trips.",
      ar: "ابحث عن مسارك واختر طلب عرض طيران. يمكن للمكتب التحقق من مسار الرحلة ومشاركة عرض في قسم الرحلات.",
    },
  },
];

const hotelQuestions = [
  {
    question: { en: "How do I request a hotel?", ar: "كيف أطلب حجز فندق؟" },
    answer: {
      en: "Choose a city, dates and room count. Open a stay from the results and send an enquiry. The desk will check availability for your dates.",
      ar: "اختر المدينة والتواريخ وعدد الغرف. افتح أحد خيارات الإقامة وأرسل استفساراً ليتحقق المكتب من التوافر في تواريخك.",
    },
  },
  {
    question: { en: "Can I request several rooms together?", ar: "هل يمكنني طلب عدة غرف معاً؟" },
    answer: {
      en: "Yes. Set the adult and room counts in the guest picker. The travel desk receives both with your enquiry.",
      ar: "نعم. حدد عدد البالغين والغرف في قائمة الضيوف ليصل العددان إلى مكتب السفر مع استفسارك.",
    },
  },
  {
    question: {
      en: "Where do I see the price or update a request?",
      ar: "أين أجد السعر أو أعدّل طلبي؟",
    },
    answer: {
      en: "Open the hotel request in Trips to see your quote and message the desk about changes.",
      ar: "افتح طلب الفندق في قسم الرحلات لعرض السعر ومراسلة المكتب بشأن أي تعديل.",
    },
  },
];

function ServiceDetails({ facts, title }: { facts: typeof flightFacts; title: Localized }) {
  const { L } = useI18n();
  return (
    <section className="travel-web-section">
      <h2>{L(title)}</h2>
      <div className="travel-service-facts">
        {facts.map(({ icon: Icon, title, body }) => (
          <article key={title.en}>
            <span className="travel-fact-icon">
              <Icon size={22} aria-hidden />
            </span>
            <h3>{L(title)}</h3>
            <p>{L(body)}</p>
          </article>
        ))}
      </div>
    </section>
  );
}

function ServiceQuestions({ type, open }: { type: "flights" | "hotels"; open: OpenPage }) {
  const { L } = useI18n();
  return (
    <TravelQuestions
      title={
        type === "flights"
          ? { en: "Flight questions", ar: "أسئلة حول رحلات الطيران" }
          : { en: "Hotel questions", ar: "أسئلة حول الفنادق" }
      }
      items={type === "flights" ? flightQuestions : hotelQuestions}
      aside={
        <WebLink page="support" open={open} className="travel-text-link">
          <Headset size={17} aria-hidden />
          {L({ en: "Talk to the travel desk", ar: "تواصل مع مكتب السفر" })}
          <ArrowRight size={16} className="rtl:rotate-180" aria-hidden />
        </WebLink>
      }
    />
  );
}

export function DesktopFlights({
  open,
  to,
  search,
}: {
  open: OpenPage;
  to?: string;
  search: (value: FlightSelection) => void;
}) {
  const { t } = useI18n();
  const morePlaces = ["makkah", "marrakech", "capetown", "maldives"].map((id) => {
    const d = getDestination(id);
    return {
      page: "flights?to=" + d.airport,
      title: d.name,
      region: d.region,
      image: d.image,
      code: d.airport,
    };
  });
  return (
    <Screen
      label={t("service.flights")}
      surfaceClassName="travel-public-surface"
      className="travel-web-catalog"
    >
      <WebHero image={PHOTOS.wingSunset} {...flightIntro}>
        <section className="travel-web-search-panel" aria-label={t("flights.title")}>
          <FlightSearchForm to={to} onSearch={search} />
        </section>
      </WebHero>
      <div className="travel-catalog-content">
        <Places
          title={{ en: "Where to fly", ar: "وجهات الطيران" }}
          places={flightPlaces}
          open={open}
        />
        <ServiceDetails
          title={{ en: "From your search to a quote", ar: "من البحث إلى عرض السعر" }}
          facts={flightFacts}
        />
        <Places
          title={{ en: "Explore more routes", ar: "استكشف مزيداً من المسارات" }}
          places={morePlaces}
          open={open}
        />
        <ServiceQuestions type="flights" open={open} />
      </div>
      <DesktopFooter open={open} />
    </Screen>
  );
}

export function DesktopHotels({
  open,
  cityId,
  search,
}: {
  open: OpenPage;
  cityId?: string;
  search: (value: HotelSearch) => void;
}) {
  const { t, L } = useI18n();
  const stayAreas = [
    {
      city: "cairo",
      title: { en: "City stays in Cairo", ar: "إقامات في القاهرة" },
      image: PHOTOS.feluccaSunset,
      body: {
        en: "Explore the Nile, central Cairo and the Giza area.",
        ar: "استكشف النيل ووسط القاهرة ومنطقة الجيزة.",
      },
    },
    {
      city: "makkah",
      title: { en: "Stays for Umrah", ar: "إقامات للعمرة" },
      image: PHOTOS.kaabaCourtyard,
      body: {
        en: "Compare areas near Masjid al-Haram for your journey.",
        ar: "قارن بين المناطق القريبة من المسجد الحرام لرحلتك.",
      },
    },
  ];
  return (
    <Screen
      label={t("service.hotels")}
      surfaceClassName="travel-public-surface"
      className="travel-web-catalog"
    >
      <WebHero image={PHOTOS.resortPool} {...hotelIntro}>
        <section className="travel-web-search-panel" aria-label={t("hotels.title")}>
          <HotelSearchForm initial={makeHotelSearch(cityId)} onSearch={search} />
        </section>
      </WebHero>
      <div className="travel-catalog-content">
        <Places
          title={{ en: "Browse stays by destination", ar: "تصفح الإقامات حسب الوجهة" }}
          places={stayPlaces}
          open={open}
        />
        <section className="travel-web-section">
          <h2>
            {L({ en: "Choose the right area for your trip", ar: "اختر المنطقة المناسبة لرحلتك" })}
          </h2>
          <div className="travel-editorial-grid">
            {stayAreas.map(({ city, title, image, body }) => (
              <TravelFeature
                key={city}
                page={"hotels?city=" + city}
                open={open}
                title={title}
                image={image}
                description={body}
              />
            ))}
          </div>
        </section>
        <ServiceDetails
          title={{ en: "How hotel enquiries work", ar: "كيف تعمل استفسارات الفنادق" }}
          facts={stayFacts}
        />
        <ServiceQuestions type="hotels" open={open} />
      </div>
      <DesktopFooter open={open} />
    </Screen>
  );
}

export function TravelFeature({
  page,
  open,
  title,
  description,
  image,
}: {
  page: string;
  open: OpenPage;
  title: Localized;
  description: Localized;
  image: string;
}) {
  const { L } = useI18n();
  return (
    <WebLink page={page} open={open} className="travel-editorial-card">
      <Img id={image} alt="" width={740} height={420} />
      <span>
        <strong>{L(title)}</strong>
        <small>{L(description)}</small>
      </span>
      <ArrowRight size={19} className="rtl:rotate-180" aria-hidden />
    </WebLink>
  );
}
