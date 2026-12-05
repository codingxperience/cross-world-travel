import { ArrowUpRight } from "lucide-react";
import type { Trip } from "./api";
import { useLoad } from "./Requests";
import { services, shortDate, useText } from "./ui";

export function UpcomingTrips({ open }: { open: (page: string) => void }) {
  const t = useText();
  const arabic = t("en", "ar") === "ar";
  const { data, error, refresh } = useLoad<{ trips: Trip[] }>("trips?period=upcoming&page=1");
  return (
    <section className="profile-upcoming" aria-labelledby="profile-upcoming-title">
      <div className="profile-section-heading">
        <h2 id="profile-upcoming-title">{t("Upcoming trips", "الرحلات القادمة")}</h2>
        <button onClick={() => open("requests")}>{t("View all trips", "عرض جميع الرحلات")}</button>
      </div>
      {error ? <p role="alert">{error} <button onClick={refresh}>{t("Try again", "حاول مجدداً")}</button></p>
        : !data ? <p role="status">{t("Loading trips…", "جارٍ تحميل الرحلات…")}</p>
        : data.trips.length === 0 ? <p>{t("You have no upcoming trips.", "ليس لديك رحلات قادمة.")}</p>
        : <ul>{data.trips.slice(0, 3).map(trip => (
          <li key={trip.id}><button className="profile-trip-row" onClick={() => open(`trip/${trip.id}`)}>
            <span><strong dir="auto">{trip.destination}</strong><small>{t(...services[trip.service])}</small></span>
            <span>{shortDate(trip.departure, arabic)}</span><ArrowUpRight size={17} aria-hidden />
          </button></li>
        ))}</ul>}
    </section>
  );
}
