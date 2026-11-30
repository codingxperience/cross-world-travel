import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Clock3, Globe2, LocateFixed, Plane, Route, Search, X } from "lucide-react";
import {
  type AirportPlace,
  countryNames,
  curatedAirports,
  findAirports,
  indexAirports,
  loadAirportDirectory,
  nearbyAirports,
  recentAirports,
  rememberAirport,
} from "@/data/airportDirectory";
import { useI18n, useLiveApp } from "@/state/store";
import { IconButton } from "@/ui/Button";
import { OverlayPortal } from "@/ui/Overlay";

const suggestedCodes = ["EBB", "NBO", "CAI", "LHR", "DXB", "IST", "JED", "JFK", "CDG"];
const pageSize = 30;

export function AirportPicker({
  field,
  selected,
  exclude,
  onSelect,
  onClose,
  onEverywhere,
  onMultiCity,
}: {
  field: "from" | "to";
  selected: string;
  exclude?: string;
  onSelect: (airport: AirportPlace) => void;
  onClose: () => void;
  onEverywhere?: () => void;
  onMultiCity?: () => void;
}) {
  const { L, lang, num, t } = useI18n();
  const live = useLiveApp();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(pageSize);
  const [directory, setDirectory] = useState<AirportPlace[]>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [location, setLocation] = useState<GeolocationCoordinates>();
  const [locating, setLocating] = useState(false);
  const [locationFailed, setLocationFailed] = useState(false);
  const [recent] = useState(recentAirports);
  const available = directory ?? curatedAirports;
  const index = useMemo(() => indexAirports(available), [available]);
  const byCode = useMemo(
    () => new Map(available.map((airport) => [airport.code, airport])),
    [available],
  );
  const nearby = useMemo(
    () => (location ? nearbyAirports(available, location) : []),
    [available, location],
  );
  const term = query.trim();
  const matches = useMemo(
    () => (term ? findAirports(index, term).filter((airport) => airport.code !== exclude) : []),
    [index, term, exclude],
  );
  const title =
    field === "from"
      ? L({ en: "Where from?", ar: "من أين؟" })
      : L({ en: "Where to?", ar: "إلى أين؟" });
  const placeholder = L({ en: "Country, city or airport", ar: "الدولة أو المدينة أو المطار" });

  useEffect(() => {
    const panel = dialog.current;
    if (!panel) return;
    panel.showModal();
    input.current?.focus();
    return () => panel.close();
  }, []);

  useEffect(() => {
    if (!live) return;
    let active = true;
    loadAirportDirectory()
      .then((rows) => {
        if (active) setDirectory(rows);
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      });
    return () => {
      active = false;
    };
  }, [live, attempt]);

  function locate() {
    if (!navigator.geolocation) {
      setLocationFailed(true);
      return;
    }
    setLocating(true);
    setLocationFailed(false);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocation(coords);
        setLocating(false);
      },
      () => {
        setLocationFailed(true);
        setLocating(false);
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 },
    );
  }

  function row(airport: AirportPlace, distance?: number, isRecent = false) {
    const Icon = isRecent ? Clock3 : Plane;
    return (
      <li key={airport.code}>
        <button
          type="button"
          className="airport-picker-row"
          onClick={() => {
            if (live) rememberAirport(airport.code);
            onSelect(airport);
            onClose();
          }}
        >
          <span className="airport-picker-icon">
            <Icon size={19} aria-hidden />
          </span>
          <span className="airport-picker-description">
            <strong>{L(airport.city)}</strong>
            <span>
              {L(airport.name)} · {countryNames[lang].of(airport.country)}
            </span>
          </span>
          {distance != null && (
            <small>
              {num(distance)} {L({ en: "km", ar: "كم" })}
            </small>
          )}
          <span className="airport-picker-code" dir="ltr">
            {airport.code}
          </span>
          {selected === airport.code && (
            <Check size={16} className="shrink-0 text-orange-300" aria-hidden />
          )}
        </button>
      </li>
    );
  }

  const recentPlaces = recent.flatMap((code) => {
    const airport = byCode.get(code);
    return airport && code !== exclude ? [airport] : [];
  });
  const suggested = (
    directory
      ? (suggestedCodes.map((code) => byCode.get(code)).filter(Boolean) as AirportPlace[])
      : curatedAirports
  )
    .filter((airport) => airport.code !== exclude && !recent.includes(airport.code))
    .slice(0, 7);

  return (
    <OverlayPortal>
      <dialog
        ref={dialog}
        className="airport-picker"
        aria-labelledby="airport-picker-title"
        onCancel={(event) => {
          event.preventDefault();
          onClose();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <div className="airport-picker-panel">
          <header>
            <h2 id="airport-picker-title">{title}</h2>
            <IconButton label={t("common.close")} size="sm" onClick={onClose}>
              <X />
            </IconButton>
          </header>
          <label className="airport-picker-search">
            <Search size={20} aria-hidden />
            <input
              ref={input}
              type="search"
              aria-label={placeholder}
              placeholder={placeholder}
              value={query}
              autoComplete="off"
              maxLength={100}
              enterKeyHint="search"
              onChange={(event) => {
                setQuery(event.target.value);
                setLimit(pageSize);
              }}
            />
          </label>
          <div className="airport-picker-scroll">
            {!term && (
              <>
                {live && field === "from" && (
                  <button
                    type="button"
                    className="airport-picker-row"
                    onClick={locate}
                    disabled={locating}
                  >
                    <span className="airport-picker-icon">
                      <LocateFixed size={19} aria-hidden />
                    </span>
                    <span className="airport-picker-description">
                      <strong>{L({ en: "Use my location", ar: "استخدم موقعي" })}</strong>
                      <span>
                        {locating
                          ? L({
                              en: "Finding nearby airports…",
                              ar: "جارٍ البحث عن المطارات القريبة…",
                            })
                          : L({
                              en: "Find departure airports nearby",
                              ar: "اعثر على مطارات المغادرة القريبة",
                            })}
                      </span>
                    </span>
                  </button>
                )}
                {onEverywhere && (
                  <button
                    type="button"
                    className="airport-picker-row"
                    onClick={() => {
                      onEverywhere();
                      onClose();
                    }}
                  >
                    <span className="airport-picker-icon">
                      <Globe2 size={19} aria-hidden />
                    </span>
                    <span className="airport-picker-description">
                      <strong>{L({ en: "Everywhere", ar: "كل الوجهات" })}</strong>
                      <span>
                        {L({
                          en: "Explore published routes from your airport",
                          ar: "استكشف الرحلات المنشورة من مطارك",
                        })}
                      </span>
                    </span>
                  </button>
                )}
                {onMultiCity && (
                  <button
                    type="button"
                    className="airport-picker-row"
                    onClick={() => {
                      onMultiCity();
                      onClose();
                    }}
                  >
                    <span className="airport-picker-icon">
                      <Route size={19} aria-hidden />
                    </span>
                    <span className="airport-picker-description">
                      <strong>{L({ en: "Multi-city", ar: "مدن متعددة" })}</strong>
                      <span>
                        {L({
                          en: "Plan flights to more than one destination",
                          ar: "خطط لرحلات إلى أكثر من وجهة",
                        })}
                      </span>
                    </span>
                  </button>
                )}
                {locationFailed && (
                  <p role="status" className="airport-picker-note">
                    {L({
                      en: "Location is unavailable. You can still search by city or airport code.",
                      ar: "الموقع غير متاح. يمكنك البحث باسم المدينة أو رمز المطار.",
                    })}
                  </p>
                )}
                {location &&
                  directory &&
                  !nearby.some(({ airport }) => airport.code !== exclude) && (
                    <p role="status" className="airport-picker-note">
                      {L({
                        en: "No scheduled airports found nearby. Try a city or airport code.",
                        ar: "لم نجد مطارات قريبة برحلات مجدولة. ابحث باسم مدينة أو رمز مطار.",
                      })}
                    </p>
                  )}
                {nearby.some(({ airport }) => airport.code !== exclude) && (
                  <section>
                    <h3>{L({ en: "Nearby airports", ar: "مطارات قريبة" })}</h3>
                    <ul>
                      {nearby
                        .filter(({ airport }) => airport.code !== exclude)
                        .map(({ airport, km }) => row(airport, km))}
                    </ul>
                  </section>
                )}
                {recentPlaces.length > 0 && (
                  <section>
                    <h3>{L({ en: "Recent airports", ar: "مطارات حديثة" })}</h3>
                    <ul>{recentPlaces.map((airport) => row(airport, undefined, true))}</ul>
                  </section>
                )}
                {suggested.length > 0 && (
                  <section>
                    <h3>{L({ en: "Suggested airports", ar: "مطارات مقترحة" })}</h3>
                    <ul>{suggested.map((airport) => row(airport))}</ul>
                  </section>
                )}
              </>
            )}
            {live && !directory && !loadFailed && (
              <p role="status" className="airport-picker-note">
                {L({ en: "Loading worldwide airports…", ar: "جارٍ تحميل مطارات العالم…" })}
              </p>
            )}
            {loadFailed && (
              <p role="alert" className="airport-picker-note">
                {L({
                  en: "The worldwide directory couldn’t load.",
                  ar: "تعذر تحميل دليل المطارات العالمي.",
                })}{" "}
                <button
                  type="button"
                  className="text-orange-300 underline"
                  onClick={() => {
                    setLoadFailed(false);
                    setAttempt((count) => count + 1);
                  }}
                >
                  {L({ en: "Retry", ar: "إعادة المحاولة" })}
                </button>
              </p>
            )}
            {term && matches.length === 0 && (directory || !live) && (
              <p role="status" className="airport-picker-note">
                {L({
                  en: "No matching airports. Try a nearby city or a three-letter airport code.",
                  ar: "لم نجد مطارات مطابقة. جرّب مدينة قريبة أو رمز مطار من ثلاثة أحرف.",
                })}
              </p>
            )}
            {term && matches.length > 0 && (
              <section>
                <h3 aria-live="polite">
                  {L({ en: "Matching airports", ar: "المطارات المطابقة" })} · {num(matches.length)}
                </h3>
                <ul>{matches.slice(0, limit).map((airport) => row(airport))}</ul>
                {matches.length > limit && (
                  <button
                    type="button"
                    className="airport-picker-more"
                    onClick={() => setLimit(limit + pageSize)}
                  >
                    {L({ en: "Show more airports", ar: "عرض المزيد من المطارات" })}
                  </button>
                )}
              </section>
            )}
          </div>
        </div>
      </dialog>
    </OverlayPortal>
  );
}
