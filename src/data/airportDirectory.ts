import { AIRPORTS } from "./airports";
import type { Localized } from "@/lib/i18n";
import directoryUrl from "./world-airports.json?url";

export type AirportPlace = {
  code: string;
  city: Localized;
  name: Localized;
  country: string;
  latitude?: number;
  longitude?: number;
  scheduled: boolean;
  aliases: string;
};

const curated = new Map(AIRPORTS.map((airport) => [airport.code, airport]));
const countries: Record<string, string> = {
  LHR: "GB",
  LGW: "GB",
  MAN: "GB",
  CAI: "EG",
  SSH: "EG",
  LXR: "EG",
  JED: "SA",
  MED: "SA",
  DXB: "AE",
  IST: "TR",
  ZNZ: "TZ",
  RAK: "MA",
  CPT: "ZA",
  MLE: "MV",
  PZU: "SD",
};

export const curatedAirports: AirportPlace[] = AIRPORTS.map((airport) => ({
  ...airport,
  country: countries[airport.code],
  scheduled: true,
  aliases: "",
}));

type AirportRecord = [
  code: string,
  city: string,
  name: string,
  country: string,
  latitude: number,
  longitude: number,
  scheduled: number,
  aliases: string,
];

let directory: Promise<AirportPlace[]> | undefined;
export function loadAirportDirectory() {
  directory ??= fetch(directoryUrl)
    .then((response) => {
      if (!response.ok) throw new Error("Airport directory unavailable.");
      return response.json() as Promise<AirportRecord[]>;
    })
    .then((rows) =>
      rows.map(([code, city, name, country, latitude, longitude, scheduled, aliases]) => {
        const translated = curated.get(code);
        return {
          code,
          city: translated?.city ?? { en: city, ar: city },
          name: { en: name, ar: translated?.name.ar ?? name },
          country,
          latitude,
          longitude,
          scheduled: scheduled === 1,
          aliases: [city, aliases].join(" "),
        };
      }),
    )
    .catch((error: unknown) => {
      directory = undefined;
      throw error;
    });
  return directory;
}

export const countryNames = {
  en: new Intl.DisplayNames(["en"], { type: "region" }),
  ar: new Intl.DisplayNames(["ar"], { type: "region" }),
};

function normalize(value: string) {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function indexAirports(airports: AirportPlace[]) {
  return airports.map((airport) => {
    const code = airport.code.toLowerCase();
    const cities = [airport.city.en, airport.city.ar].map(normalize);
    const countries = [
      countryNames.en.of(airport.country),
      countryNames.ar.of(airport.country),
    ].map((name) => normalize(name ?? ""));
    const name = normalize(airport.name.en + " " + airport.name.ar);
    const searchText = [code, ...cities, ...countries, name, normalize(airport.aliases)].join(" ");
    return { airport, code, cities, countries, name, searchText };
  });
}

export function findAirports(index: ReturnType<typeof indexAirports>, query: string) {
  const term = normalize(query);
  if (!term) return [];
  const tokens = term.split(" ");
  return index
    .flatMap((entry) => {
      const { code, cities, countries, name, searchText, airport } = entry;
      if (!tokens.every((token) => searchText.includes(token))) return [];
      const rank =
        code === term
          ? 0
          : cities.includes(term)
            ? 1
            : countries.includes(term)
              ? 2
              : code.startsWith(term)
                ? 3
                : cities.some((city) => city.startsWith(term))
                  ? 4
                  : name.startsWith(term)
                    ? 5
                    : 6;
      return [{ airport, rank }];
    })
    .sort((a, b) => a.rank - b.rank || Number(b.airport.scheduled) - Number(a.airport.scheduled))
    .map(({ airport }) => airport);
}

export function nearbyAirports(
  airports: AirportPlace[],
  location: Pick<GeolocationCoordinates, "latitude" | "longitude">,
) {
  const radians = Math.PI / 180;
  return airports
    .flatMap((airport) => {
      if (!airport.scheduled || airport.latitude == null || airport.longitude == null) return [];
      const lat = (airport.latitude - location.latitude) * radians;
      const lon = (airport.longitude - location.longitude) * radians;
      const a =
        Math.sin(lat / 2) ** 2 +
        Math.cos(location.latitude * radians) *
          Math.cos(airport.latitude * radians) *
          Math.sin(lon / 2) ** 2;
      const km = 12742 * Math.asin(Math.min(1, Math.sqrt(a)));
      return km <= 350 ? [{ airport, km: Math.round(km) }] : [];
    })
    .sort((a, b) => a.km - b.km)
    .slice(0, 8);
}

const recentKey = "cross-world-flight-airports";

export function recentAirports(): string[] {
  try {
    const entries: unknown = JSON.parse(localStorage.getItem(recentKey) ?? "[]");
    return Array.isArray(entries)
      ? entries
          .filter((entry): entry is string => typeof entry === "string" && /^[A-Z]{3}$/.test(entry))
          .slice(0, 5)
      : [];
  } catch {
    return [];
  }
}

export function rememberAirport(code: string) {
  try {
    localStorage.setItem(
      recentKey,
      JSON.stringify([code, ...recentAirports().filter((entry) => entry !== code)].slice(0, 5)),
    );
  } catch {
    // Airport lookup still works when browser storage is disabled.
  }
}
