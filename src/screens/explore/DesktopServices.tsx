import { getDestination } from "@/data/destinations";
import { HOTEL_CITIES, HOTELS } from "@/data/hotels";
import { PHOTOS } from "@/lib/images";
import { useI18n } from "@/state/store";
import { Screen } from "@/ui/Screen";
import { FlightSearchForm, type FlightSelection } from "../flights/FlightSearch";
import { HotelSearchForm, makeHotelSearch, type HotelSearch } from "../services/Hotels";
import { BookingDesk, Places, TravelQuestions, type PlaceCard } from "./DesktopCatalog";
import { DesktopFooter, type OpenPage } from "./DesktopNavigation";

const flightPlaces: PlaceCard[] = ["cairo", "istanbul", "marrakech", "capetown"].map((id) => {
  const place = getDestination(id);
  return {
    title: place.name,
    detail: place.highlights[0],
    image: place.image,
    code: place.airport,
    page: "flights?to=" + place.airport,
  };
});

const flightHeroWords = [
  { en: "fly", ar: "ستسافر" },
  { en: "wander", ar: "ستتجول" },
  { en: "land", ar: "ستهبط" },
];

const stayPlaces: PlaceCard[] = HOTEL_CITIES.map((city) => {
  const areas = HOTELS.filter((hotel) => hotel.cityId === city.id).slice(0, 2);
  return {
    title: city.name,
    detail: {
      en: Array.from(new Set(areas.map(({ area }) => area.en.split(" · ")[0]))).join(" · "),
      ar: Array.from(new Set(areas.map(({ area }) => area.ar.split(" · ")[0]))).join(" · "),
    },
    image: getDestination(city.destinationId).image,
    page: "hotels?city=" + city.id,
  };
});

const flightQuestions = [
  {
    question: {
      en: "Can I search for flights as a guest?",
      ar: "هل يمكنني البحث عن رحلات الطيران كزائر؟",
    },
    answer: {
      en: "Yes. Search airports and available routes as a guest. Sign in when you’re ready to book or want to follow your booking.",
      ar: "نعم. ابحث عن المطارات والمسارات المتاحة كزائر. سجّل الدخول عندما تكون مستعداً للحجز أو لمتابعة حجزك.",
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
    question: { en: "How do I book a flight?", ar: "كيف أحجز رحلة طيران؟" },
    answer: {
      en: "Choose a fare with online booking, enter the traveller details and review the final total and airline rules. Pay securely to place the booking. If a fare is not bookable online, contact the travel desk for help.",
      ar: "اختر سعراً متاحاً للحجز عبر الإنترنت، وأدخل بيانات المسافرين، ثم راجع الإجمالي النهائي وشروط شركة الطيران. ادفع بأمان لإتمام الحجز. إذا تعذر حجز سعر عبر الإنترنت، تواصل مع مكتب السفر للمساعدة.",
    },
  },
];

const hotelQuestions = [
  {
    question: { en: "How do I request a hotel?", ar: "كيف أطلب حجز فندق؟" },
    answer: {
      en: "Search live hotel and accommodation availability, choose a room rate, enter the lead guest for each room and continue to secure payment. We confirm the reservation with the accommodation provider after payment.",
      ar: "ابحث عن النزل المتاحة مباشرة، واختر سعر الغرفة، وأدخل بيانات الضيف الأساسي لكل غرفة، ثم تابع إلى الدفع الآمن. نؤكد الحجز مع مزود الإقامة بعد الدفع.",
    },
  },
  {
    question: { en: "Can I request several rooms together?", ar: "هل يمكنني طلب عدة غرف معاً؟" },
    answer: {
      en: "Yes. Set the adult and room counts before searching. The available rates are matched to your dates and group size.",
      ar: "نعم. حدد عدد البالغين والغرف قبل البحث. تتم مطابقة الأسعار المتاحة مع تواريخك وعدد الضيوف.",
    },
  },
  {
    question: {
      en: "Where do I see the price or update a request?",
      ar: "أين أجد السعر أو أعدّل طلبي؟",
    },
    answer: {
      en: "Your booking status and confirmed provider reference appear in Trips. The amount due at the property is shown separately before you pay.",
      ar: "تظهر حالة الحجز ومرجع المزود المؤكد في قسم الرحلات. ويُعرض المبلغ المستحق في مكان الإقامة بشكل منفصل قبل الدفع.",
    },
  },
];

export function DesktopFlights({
  open,
  to,
  initial,
  search,
}: {
  open: OpenPage;
  to?: string;
  initial?: FlightSelection;
  search: (value: FlightSelection) => void;
}) {
  const { t } = useI18n();
  return (
    <Screen
      label={t("service.flights")}
      surfaceClassName="travel-public-surface"
      className="travel-web-catalog"
    >
      <div className="travel-catalog-content">
        <BookingDesk
          title={{ en: "Where will you", ar: "إلى أين" }}
          accent={{ en: "fly next?", ar: "ستسافر؟" }}
          rotatingAccent={{
            words: flightHeroWords,
            tail: { en: " next?", ar: "؟" },
          }}
          description={{
            en: "Choose your airports and dates. Our travel desk can help you build the rest of your itinerary.",
            ar: "اختر المطارات وتواريخ السفر. يساعدك مكتب السفر في ترتيب بقية تفاصيل رحلتك.",
          }}
          feature={{
            page: "flights?to=ZNZ",
            image: PHOTOS.zanzibarDhow,
            title: { en: "Fly to Zanzibar", ar: "سافر إلى زنجبار" },
            detail: { en: "Tanzania · ZNZ", ar: "تنزانيا · ZNZ" },
          }}
          open={open}
        >
          <FlightSearchForm initial={initial} to={to} onSearch={search} />
        </BookingDesk>
        <Places
          title={{ en: "Choose a flight destination", ar: "اختر وجهة رحلتك" }}
          places={flightPlaces}
          open={open}
        />
        <TravelQuestions
          title={{ en: "Before you fly", ar: "قبل السفر" }}
          items={flightQuestions}
        />
      </div>
      <DesktopFooter />
    </Screen>
  );
}

export function DesktopHotels({
  open,
  cityId,
  initial,
  search,
}: {
  open: OpenPage;
  cityId?: string;
  initial?: HotelSearch;
  search: (value: HotelSearch) => void;
}) {
  const { t } = useI18n();
  return (
    <Screen
      label={t("service.hotels")}
      surfaceClassName="travel-public-surface"
      className="travel-web-catalog travel-stays-catalog"
    >
      <div className="travel-catalog-content">
        <BookingDesk
          title={{ en: "Find a place", ar: "أين تحب" }}
          accent={{ en: "to stay.", ar: "أن تقيم؟" }}
          description={{
            en: "Search places to stay worldwide, compare room rates and book online in a few clear steps.",
            ar: "ابحث عن النزل المتاحة حول العالم، وقارن أسعار الغرف، واحجز عبر الإنترنت بخطوات واضحة.",
          }}
          feature={{
            page: "hotels?city=istanbul",
            image: PHOTOS.istanbulAerial,
            title: { en: "Stay in Istanbul", ar: "أقم في إسطنبول" },
            detail: { en: "Türkiye", ar: "تركيا" },
          }}
          open={open}
        >
          <HotelSearchForm initial={initial ?? makeHotelSearch(cityId)} onSearch={search} />
        </BookingDesk>
        <Places
          title={{ en: "Popular places to stay", ar: "وجهات النزل الشائعة" }}
          places={stayPlaces}
          open={open}
        />
        <TravelQuestions
          title={{ en: "Planning your stay", ar: "خطط لإقامتك" }}
          items={hotelQuestions}
        />
      </div>
      <DesktopFooter />
    </Screen>
  );
}
