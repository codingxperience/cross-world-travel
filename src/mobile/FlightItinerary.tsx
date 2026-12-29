import { useEffect, useState } from "react";
import { Plane } from "lucide-react";
import { curatedAirports, loadAirportDirectory } from "@/data/airportDirectory";
import type { FlightSegment } from "./api";
import { shortDate, useText } from "./ui";

/** Supplier times are local to each airport. Never convert them to the viewer's zone. */
export function FlightItinerary({ segments, supplier }: { segments: FlightSegment[]; supplier?: string | null }) {
  const t = useText();
  const ar = t("en", "ar") === "ar";
  const [airports, setAirports] = useState(curatedAirports);
  useEffect(() => {
    let active = true;
    if (segments.some(s => [s.from, s.to].some(code => !curatedAirports.some(a => a.code === code)))) {
      loadAirportDirectory().then(rows => { if (active) setAirports(rows); }).catch(() => undefined);
    }
    return () => { active = false; };
  }, [segments]);

  function stop(code: string, at: string) {
    const airport = airports.find(item => item.code === code);
    return (
      <div className="journey-stop">
        <h3>{code}</h3>
        {airport && <span dir="auto">{airport.city[ar ? "ar" : "en"]}</span>}
        <time dateTime={at}><strong>{at.slice(11, 16)}</strong> <span>{shortDate(at.slice(0, 10), ar)}</span></time>
      </div>
    );
  }

  return <ol className="journey-segments" aria-label={t("Flight itinerary", "خط سير الرحلة")}>
    {segments.map((s, index) => (
      <li key={index} dir="ltr">
        {stop(s.from, s.departure)}
        <div className="journey-carrier">
          <span dir="auto">{s.carrier || supplier}</span>
          <div aria-hidden="true"><Plane /></div>
          <small>{t("Local times", "الأوقات المحلية")}</small>
        </div>
        {stop(s.to, s.arrival)}
      </li>
    ))}
  </ol>;
}
