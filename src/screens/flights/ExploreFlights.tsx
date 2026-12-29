import { useEffect, useState } from "react";
import { ArrowRight, Globe2, Plane } from "lucide-react";
import { countryNames, loadAirportDirectory, type AirportPlace } from "@/data/airportDirectory";
import { api } from "@/mobile/api";
import { useI18n } from "@/state/store";
import { Button } from "@/ui/Button";
import { Screen, ScreenHeader } from "@/ui/Screen";
import { useWideWeb } from "@/mobile/webLayout";
import type { Journey } from "./JourneyResults";

export type ExploreQuery = Pick<
  Journey,
  "adults" | "children" | "infants" | "childAges" | "infantAges" | "cabin"
> & {
  origin: string;
  date: string;
  returnDate: string | null;
  stops: "direct" | "any";
};

export function ExploreFlights({
  query,
  edit,
  choose,
  surfaceClassName,
}: {
  query: ExploreQuery;
  edit: () => void;
  choose: (journey: Journey) => void;
  surfaceClassName?: string;
}) {
  const { L, lang, date, range, t } = useI18n();
  const [codes, setCodes] = useState<string[]>();
  const [places, setPlaces] = useState<Map<string, AirportPlace>>(new Map());
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const title = L({ en: "Explore everywhere", ar: "استكشف كل الوجهات" });

  useEffect(() => {
    let active = true;
    api<{ destinations: string[] }>("flight-explore", {
      origin: query.origin,
      date: query.date,
      returnDate: query.returnDate,
      cabin: query.cabin,
      stops: query.stops,
      adults: query.adults,
      children: query.children,
      infants: query.infants,
    })
      .then((response) => {
        if (active) setCodes(response.destinations);
      })
      .catch((err: Error) => {
        if (active) setError(err.message);
      });
    loadAirportDirectory()
      .then((directory) => {
        if (active) setPlaces(new Map(directory.map((airport) => [airport.code, airport])));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [query, attempt]);

  const origin = places.get(query.origin);
  const options = { day: "numeric", month: "short", weekday: "short" } as const;
  function select(destination: string) {
    const { origin, date, returnDate, ...filters } = query;
    const legs = [{ from: origin, to: destination, date }];
    if (returnDate) legs.push({ from: destination, to: origin, date: returnDate });
    choose({ mode: returnDate ? "return" : "oneway", legs, window: "any", ...filters });
  }

  const wide = useWideWeb();
  return (
    <Screen
      label={title}
      header={!wide && <ScreenHeader title={t("flights.title")} onBack={edit} />}
      className="flight-explore px-5 pt-4"
      surfaceClassName={surfaceClassName}
      bottomInset={36}
    >
      <div className="flight-explore-heading">
        <Globe2 size={28} aria-hidden />
        <div>
          <h1>{title}</h1>
          <p>
            {origin ? L(origin.city) : query.origin} ·{" "}
            {query.returnDate
              ? range(query.date, query.returnDate, options)
              : date(query.date, options)}
          </p>
        </div>
        {wide && <button className="web-back-link ms-auto" onClick={edit}>{L({ en: "Edit search", ar: "تعديل البحث" })}</button>}
      </div>
      {error ? (
        <div role="alert" className="flight-explore-empty">
          <p>{error}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setError("");
              setAttempt((n) => n + 1);
            }}
          >
            {L({ en: "Retry", ar: "إعادة المحاولة" })}
          </Button>
        </div>
      ) : !codes ? (
        <p role="status">
          {L({ en: "Searching published routes…", ar: "جارٍ البحث عن المسارات المنشورة…" })}
        </p>
      ) : codes.length === 0 ? (
        <div className="flight-explore-empty">
          <h2>
            {L({
              en: "No published routes for these dates",
              ar: "لا توجد مسارات منشورة لهذه التواريخ",
            })}
          </h2>
          <p>
            {L({
              en: "Try different dates or edit your route to see other available flights.",
              ar: "جرّب تواريخ أخرى أو عدّل مسارك لرؤية رحلات متاحة أخرى.",
            })}
          </p>
          {!wide && <Button onClick={edit}>{L({ en: "Edit search", ar: "تعديل البحث" })}</Button>}
        </div>
      ) : (
        <ul className="flight-explore-results">
          {codes.map((code) => {
            const airport = places.get(code);
            return (
              <li key={code}>
                <button type="button" onClick={() => select(code)}>
                  <Plane size={21} aria-hidden />
                  <span>
                    <strong>{airport ? L(airport.city) : code}</strong>
                    <small>
                      {airport ? `${countryNames[lang].of(airport.country)} · ${code}` : code}
                    </small>
                  </span>
                  <ArrowRight size={18} className="rtl:rotate-180" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Screen>
  );
}
