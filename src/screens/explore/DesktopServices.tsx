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
            en: "Pick a city, your dates and the rooms you need. We’ll check availability and send you a quote.",
            ar: "اختر المدينة والتواريخ وعدد الغرف. سنتحقق من التوافر ونرسل لك عرض سعر.",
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
          title={{ en: "Explore stays by city", ar: "استكشف الإقامات حسب المدينة" }}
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
