import { ArrowUpRight, CalendarDays, UsersRound } from "lucide-react";
import { useI18n } from "@/state/store";
import { Img } from "@/ui/Img";
import type { Trip } from "./api";
import { useLoad } from "./Requests";
import { SERVICE_ICONS, tripPhoto } from "./tripPhoto";
import { listedApplicationStage } from "./RequestStatus";
import { services, shortDate, useText } from "./ui";

export function UpcomingTrips({ open }: { open: (page: string) => void }) {
  const t = useText();
  const { lang, num } = useI18n();
  const { data, error, refresh } = useLoad<{ trips: Trip[] }>("trips?period=upcoming&page=1");
  const next = data?.trips[0];
  const photo = next && tripPhoto(next);
  const Artwork = next ? SERVICE_ICONS[next.service] : SERVICE_ICONS.flight;
  const applicationStage = next && listedApplicationStage(next);
  const status = applicationStage ? t(...applicationStage) : next?.confirmed ? t("Confirmed", "مؤكد")
    : next?.quoted ? t("Quote issued", "تم إصدار العرض") : t("Request received", "تم استلام الطلب");

  return (
    <section className="profile-upcoming" aria-labelledby="profile-upcoming-title">
      <div className="profile-section-heading">
        <h2 id="profile-upcoming-title">{t("Upcoming trips", "الرحلات القادمة")}</h2>
        <button type="button" onClick={() => open("requests")}>{t("View all trips", "عرض جميع الرحلات")} <ArrowUpRight size={15} aria-hidden /></button>
      </div>
      {error ? <p role="alert">{error} <button type="button" onClick={refresh}>{t("Try again", "حاول مجدداً")}</button></p>
        : !data ? <p role="status">{t("Loading trips…", "جارٍ تحميل الرحلات…")}</p>
        : <div className="profile-itinerary">
          {photo ? <Img className="profile-itinerary-image" id={photo} width={880} height={360} alt="" />
            : <span className="profile-itinerary-art" aria-hidden><Artwork strokeWidth={1} /></span>}
          <div className="profile-itinerary-content">
            {next && <div className="profile-itinerary-labels">
              <span>{t(...services[next.service])}</span>
              <span className="profile-trip-status" data-confirmed={Boolean(next.confirmed || next.applicationStage === "approved")}>{status}</span>
            </div>}
            <h3 dir="auto">{next?.destination || t("No upcoming trips", "لا توجد رحلات قادمة")}</h3>
            {next && <div className="profile-itinerary-meta">
              <span><CalendarDays size={16} aria-hidden /><time dateTime={next.departure}>{shortDate(next.departure, lang === "ar")}</time></span>
              <span><UsersRound size={16} aria-hidden />{next.travellers === 1 ? t("1 traveller", "مسافر واحد") : t(`${num(next.travellers)} travellers`, `عدد المسافرين ${num(next.travellers)}`)}</span>
            </div>}
            <button type="button" onClick={() => open(next ? `trip/${next.id}` : "flights")}>
              {next ? t("View trip details", "عرض تفاصيل الرحلة") : t("Search flights", "ابحث عن رحلات")}
              <ArrowUpRight size={16} aria-hidden />
            </button>
          </div>
        </div>}
      {data && !error && data.trips.length > 1 && <ul>{data.trips.slice(1, 3).map(trip => (
        <li key={trip.id}><button type="button" className="profile-trip-row" onClick={() => open(`trip/${trip.id}`)}>
          <span><strong dir="auto">{trip.destination}</strong><small>{t(...services[trip.service])}</small></span>
          <time dateTime={trip.departure}>{shortDate(trip.departure, lang === "ar")}</time><ArrowUpRight size={17} aria-hidden />
        </button></li>
      ))}</ul>}
    </section>
  );
}
