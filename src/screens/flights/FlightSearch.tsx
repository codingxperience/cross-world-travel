import { useEffect, useState } from "react";
import {
  ArrowLeftRight,
  CalendarDays,
  Globe2,
  PlaneLanding,
  PlaneTakeoff,
  Plus,
  Search,
  Users,
  X,
} from "lucide-react";
import { curatedAirports, loadAirportDirectory, type AirportPlace } from "@/data/airportDirectory";
import type { Cabin } from "@/data/types";
import { fromToday, TODAY_ISO } from "@/lib/dates";
import { useI18n, useLiveApp } from "@/state/store";
import { Button } from "@/ui/Button";
import { Segmented } from "@/ui/Controls";
import { PickerField } from "@/ui/Field";
import { Heading } from "@/ui/Heading";
import { Screen, ScreenHeader } from "@/ui/Screen";
import { AirportPicker } from "./AirportPicker";
import { ExploreFlights, type ExploreQuery } from "./ExploreFlights";
import { JourneyResults, type Journey, type Leg } from "./JourneyResults";
import { cabinKey, DatesSheet, PassengersSheet } from "./parts";

export type FlightSelection =
  | { kind: "journey"; query: Journey }
  | { kind: "explore"; query: ExploreQuery };

type AirportField = { field: "from" | "to"; index: number };
type Passengers = {
  adults: number;
  children: number;
  infants: number;
  childAges: (number | null)[];
  infantAges: (number | null)[];
  cabin: Cabin;
};
const defaultPassengers: Passengers = {
  adults: 1,
  children: 0,
  infants: 0,
  childAges: [],
  infantAges: [],
  cabin: "economy",
};
const normaliseAges = (ages: (number | null)[] | undefined, count: number) =>
  Array.from({ length: count }, (_, index) => ages?.[index] ?? null);

export function FlightSearchForm({
  to: initialTo,
  initial,
  onSearch,
}: {
  to?: string;
  initial?: FlightSelection;
  onSearch: (selection: FlightSelection) => void;
}) {
  const { t, tp, L, date } = useI18n();
  const live = useLiveApp();
  const journey = initial?.kind === "journey" ? initial.query : undefined;
  const explore = initial?.kind === "explore" ? initial.query : undefined;
  const [tripType, setTripType] = useState<Journey["mode"]>(
    journey?.mode ?? (explore && !explore.returnDate ? "oneway" : "return"),
  );
  const [first, setFirst] = useState<Leg>(
    journey?.legs[0] ?? {
      from: explore?.origin ?? (live ? "" : "LHR"),
      to: initialTo ?? (live ? "" : "CAI"),
      date: explore?.date ?? fromToday(21),
    },
  );
  const [ret, setRet] = useState(
    journey?.mode === "return" ? journey.legs[1].date : (explore?.returnDate ?? fromToday(28)),
  );
  const [pax, setPax] = useState<Passengers>(() => {
    const query = journey ?? explore;
    return query
      ? {
          adults: query.adults,
          children: query.children,
          infants: query.infants,
          childAges: normaliseAges(query.childAges, query.children),
          infantAges: normaliseAges(query.infantAges, query.infants),
          cabin: query.cabin,
        }
      : defaultPassengers;
  });
  const [everywhere, setEverywhere] = useState(Boolean(explore));
  const [direct, setDirect] = useState((journey ?? explore)?.stops === "direct");
  const [sheet, setSheet] = useState<"dates" | "pax" | AirportField | null>(null);
  const [extra, setExtra] = useState<Leg[]>(journey?.mode === "multi" ? journey.legs.slice(1) : []);
  const [picked, setPicked] = useState<Record<string, AirportPlace>>({});
  const [invalid, setInvalid] = useState("");
  const travellers = pax.adults + pax.children + pax.infants;
  const format = (iso: string) => date(iso, { weekday: "short", day: "numeric", month: "short" });

  useEffect(() => {
    if (!live || !initial) return;
    let active = true;
    const codes = new Set(
      journey ? journey.legs.flatMap((leg) => [leg.from, leg.to]) : [explore?.origin],
    );
    loadAirportDirectory()
      .then((directory) => {
        if (!active) return;
        const labels = Object.fromEntries(
          directory.filter(({ code }) => codes.has(code)).map((airport) => [airport.code, airport]),
        );
        setPicked((current) => ({ ...labels, ...current }));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [live, initial, journey, explore]);

  function setMode(mode: Journey["mode"]) {
    setTripType(mode);
    setInvalid("");
    if (mode === "multi") {
      setEverywhere(false);
      if (extra.length === 0)
        setExtra([{ from: first.to, to: "", date: ret < first.date ? first.date : ret }]);
    }
  }

  function updateLeg(index: number, change: Partial<Leg>) {
    setInvalid("");
    if (index === 0) setFirst((leg) => ({ ...leg, ...change }));
    const previousDestination = index === 0 ? first.to : extra[index - 1].to;
    setExtra((legs) =>
      legs.map((leg, i) => {
        if (i === index - 1) return { ...leg, ...change };
        if (i === index && change.to != null && leg.from === previousDestination)
          return { ...leg, from: change.to };
        return leg;
      }),
    );
  }

  function search() {
    if (
      live &&
      (pax.childAges.length !== pax.children ||
        pax.childAges.some((age) => age === null || age < 2 || age > 17) ||
        pax.infantAges.length !== pax.infants ||
        pax.infantAges.some((age) => age === null || age < 0 || age > 1))
    ) {
      setInvalid(
        L({
          en: "Add an age for every child and infant before searching.",
          ar: "أضف عمر كل طفل ورضيع قبل البحث.",
        }),
      );
      setSheet("pax");
      return;
    }
    const dates = [
      first.date,
      ...(tripType === "multi" ? extra.map((leg) => leg.date) : tripType === "return" ? [ret] : []),
    ];
    if (dates.some((day, i) => day < TODAY_ISO || day > fromToday(730) || day < dates[i - 1])) {
      setInvalid(
        L({ en: "Choose valid dates in travel order.", ar: "اختر تواريخ صحيحة بترتيب السفر." }),
      );
      return;
    }
    const stops = direct ? "direct" : "any";
    if (everywhere && first.from) {
      onSearch({
        kind: "explore",
        query: {
          origin: first.from,
          date: first.date,
          returnDate: tripType === "return" ? ret : null,
          stops,
          adults: pax.adults,
          children: pax.children,
          infants: pax.infants,
          cabin: pax.cabin,
          childAges: pax.childAges,
          infantAges: pax.infantAges,
        },
      });
      return;
    }
    const legs = [
      first,
      ...(tripType === "multi"
        ? extra
        : tripType === "return"
          ? [{ from: first.to, to: first.from, date: ret }]
          : []),
    ];
    if (legs.some((leg) => !leg.from || !leg.to || leg.from === leg.to)) {
      setInvalid(
        L({
          en: "Choose different departure and arrival airports for each flight.",
          ar: "اختر مطاري مغادرة ووصول مختلفين لكل رحلة.",
        }),
      );
      return;
    }
    onSearch({ kind: "journey", query: { mode: tripType, legs, ...pax, stops, window: "any" } });
  }

  function airportField(leg: Leg, field: AirportField["field"], index = 0) {
    const origin = field === "from";
    const anywhere = !origin && index === 0 && everywhere;
    const airport = picked[leg[field]] ?? curatedAirports.find((item) => item.code === leg[field]);
    const value = anywhere
      ? L({ en: "Everywhere", ar: "كل الوجهات" })
      : airport
        ? `${L(airport.city)} (${airport.code})`
        : leg[field] ||
          L(
            origin
              ? { en: "Choose departure", ar: "اختر المغادرة" }
              : { en: "Choose destination", ar: "اختر الوجهة" },
          );
    const Icon = anywhere ? Globe2 : origin ? PlaneTakeoff : PlaneLanding;
    return (
      <PickerField
        label={t(origin ? "flights.from" : "flights.to")}
        icon={<Icon />}
        value={value}
        className="flight-search-field"
        onClick={() => setSheet({ field, index })}
      />
    );
  }

  const activeLeg =
    typeof sheet === "object" && sheet
      ? sheet.index === 0
        ? first
        : extra[sheet.index - 1]
      : null;
  return (
    <form
      className="flight-search-form"
      onSubmit={(event) => {
        event.preventDefault();
        search();
      }}
    >
      <Segmented
        className="flight-search-modes"
        label={L({ en: "Trip type", ar: "نوع الرحلة" })}
        value={tripType}
        onChange={setMode}
        options={[
          { value: "return", label: t("flights.return") },
          { value: "oneway", label: t("flights.oneway") },
          { value: "multi", label: L({ en: "Multi-city", ar: "مدن متعددة" }) },
        ]}
      />
      <div className="flight-search-main-row">
        <div className="flight-search-route">
          {airportField(first, "from")}
          <button
            type="button"
            className="flight-search-swap"
            aria-label={t("flights.swap")}
            disabled={everywhere || !first.from || !first.to}
            onClick={() => updateLeg(0, { from: first.to, to: first.from })}
          >
            <ArrowLeftRight size={17} aria-hidden />
          </button>
          {airportField(first, "to")}
        </div>
        <PickerField
          className="flight-search-field"
          label={
            tripType === "return"
              ? L({ en: "Travel dates", ar: "تواريخ السفر" })
              : t("flights.depart")
          }
          icon={<CalendarDays />}
          value={
            tripType === "return" ? `${format(first.date)} – ${format(ret)}` : format(first.date)
          }
          onClick={() => setSheet("dates")}
        />
        <PickerField
          className="flight-search-field"
          label={t("flights.passengers")}
          icon={<Users />}
          value={`${tp("common.travellers", travellers)} · ${t(cabinKey(pax.cabin))}`}
          onClick={() => setSheet("pax")}
        />
      </div>
      {tripType === "multi" && (
        <div className="flight-search-legs">
          {extra.map((leg, index) => (
            <fieldset className="flight-search-leg" key={index}>
              <legend>
                {L({ en: "Flight", ar: "الرحلة" })} {index + 2}
              </legend>
              {airportField(leg, "from", index + 1)}
              {airportField(leg, "to", index + 1)}
              <label>
                {t("flights.depart")}
                <input
                  type="date"
                  min={index === 0 ? first.date : extra[index - 1].date}
                  max={fromToday(730)}
                  value={leg.date}
                  onChange={(event) => updateLeg(index + 1, { date: event.target.value })}
                />
              </label>
              {extra.length > 1 && (
                <button
                  className="flight-search-remove"
                  type="button"
                  aria-label={L({
                    en: `Remove flight ${index + 2}`,
                    ar: `حذف الرحلة ${index + 2}`,
                  })}
                  onClick={() => setExtra((legs) => legs.filter((_, i) => i !== index))}
                >
                  <X size={18} aria-hidden />
                </button>
              )}
            </fieldset>
          ))}
          {extra.length < 5 && (
            <Button
              variant="secondary"
              size="sm"
              icon={<Plus size={16} />}
              onClick={() => {
                const last = extra.at(-1) ?? first;
                setExtra([...extra, { from: last.to, to: "", date: last.date }]);
              }}
            >
              {L({ en: "Add another flight", ar: "إضافة رحلة" })}
            </Button>
          )}
        </div>
      )}
      {invalid && (
        <p role="alert" className="flight-search-error">
          {invalid}
        </p>
      )}
      <div className="flight-search-actions">
        <label>
          <input
            type="checkbox"
            checked={direct}
            onChange={(event) => setDirect(event.target.checked)}
          />
          {t("flights.directOnly")}
        </label>
        <Button type="submit" icon={<Search size={19} />}>
          {t("flights.search")}
        </Button>
      </div>
      {sheet && typeof sheet === "object" && activeLeg && (
        <AirportPicker
          field={sheet.field}
          selected={activeLeg[sheet.field]}
          exclude={activeLeg[sheet.field === "from" ? "to" : "from"]}
          onClose={() => setSheet(null)}
          onSelect={(airport) => {
            setPicked((current) => ({ ...current, [airport.code]: airport }));
            if (sheet.index === 0 && sheet.field === "to") setEverywhere(false);
            updateLeg(sheet.index, { [sheet.field]: airport.code });
          }}
          onEverywhere={
            live && sheet.index === 0 && sheet.field === "to" && tripType !== "multi"
              ? () => {
                  setEverywhere(true);
                  updateLeg(0, { to: "" });
                }
              : undefined
          }
          onMultiCity={
            sheet.index === 0 && sheet.field === "to" && tripType !== "multi"
              ? () => setMode("multi")
              : undefined
          }
        />
      )}
      <DatesSheet
        open={sheet === "dates"}
        onClose={() => setSheet(null)}
        mode={tripType === "return" ? "range" : "single"}
        start={first.date}
        end={tripType === "return" ? ret : undefined}
        onApply={(start, end) => {
          updateLeg(0, { date: start });
          if (end) setRet(end);
        }}
      />
      <PassengersSheet
        open={sheet === "pax"}
        onClose={() => setSheet(null)}
        value={pax}
        onApply={setPax}
      />
    </form>
  );
}

export function FlightSearchScreen({
  to,
  initial,
  onEnquire,
  onSignIn,
  web = false,
}: {
  to?: string;
  initial?: FlightSelection;
  onEnquire?: (journey: Journey) => void;
  onSignIn?: () => void;
  web?: boolean;
}) {
  const { t } = useI18n();
  const [draft, setDraft] = useState(initial);
  const [selection, setSelection] = useState(initial);
  const edit = () => setSelection(undefined);
  const surface = web ? "travel-results-surface" : undefined;
  if (selection?.kind === "journey") {
    return (
      <JourneyResults
        initial={selection.query}
        surfaceClassName={surface}
        edit={edit}
        onBack={draft?.kind === "explore" ? () => setSelection(draft) : undefined}
        onEnquire={onEnquire}
        onSignIn={onSignIn}
      />
    );
  }
  if (selection?.kind === "explore") {
    return (
      <ExploreFlights
        query={selection.query}
        surfaceClassName={surface}
        edit={edit}
        choose={(query) => setSelection({ kind: "journey", query })}
      />
    );
  }
  return (
    <Screen
      label={t("flights.title")}
      header={!web && <ScreenHeader title={t("flights.title")} />}
      className="flight-search-screen px-5 pt-4"
      surfaceClassName={surface}
      bottomInset={32}
    >
      <Heading as="h1" size="xl" className="mb-6">
        {t("flights.heading")}
      </Heading>
      <FlightSearchForm
        to={to}
        initial={draft}
        onSearch={(next) => {
          setDraft(next);
          setSelection(next);
        }}
      />
    </Screen>
  );
}
