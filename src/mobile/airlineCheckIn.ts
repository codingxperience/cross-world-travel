import type { Detail } from "./api";
import { today } from "./ui";

export type Airline = {
  name: string;
  /** Lower-case words that identify the airline in a supplier name. */
  aliases: string[];
  url: string;
};

// Official airline websites. Entries with a path open the airline's online check-in page directly;
// the others open the airline's home page, where check-in is offered. Links were checked on 4 December 2026.
export const AIRLINES: Airline[] = [
  { name: "British Airways", aliases: ["british airways"], url: "https://www.britishairways.com/travel/olcilandingpageauthreq/public/en_gb" },
  { name: "Emirates", aliases: ["emirates"], url: "https://www.emirates.com/english/manage-booking/online-check-in/" },
  { name: "Qatar Airways", aliases: ["qatar airways"], url: "https://www.qatarairways.com/en/services-checking-in.html" },
  { name: "Turkish Airlines", aliases: ["turkish airlines", "turk hava yollari"], url: "https://www.turkishairlines.com/en-int/flights/manage-booking/" },
  { name: "Etihad Airways", aliases: ["etihad"], url: "https://www.etihad.com/en/manage/check-in" },
  { name: "Saudia", aliases: ["saudia", "saudi arabian airlines"], url: "https://www.saudia.com/before-flying/check-in/online-check-in" },
  { name: "KLM", aliases: ["klm"], url: "https://www.klm.com/check-in" },
  { name: "Air France", aliases: ["air france"], url: "https://wwws.airfrance.co.uk/check-in" },
  { name: "United Airlines", aliases: ["united airlines"], url: "https://www.united.com/en/gb/checkin" },
  { name: "Singapore Airlines", aliases: ["singapore airlines"], url: "https://www.singaporeair.com/en_UK/gb/travel-info/check-in/" },
  { name: "Wizz Air", aliases: ["wizz air", "wizzair"], url: "https://wizzair.com/en-gb/check-in" },
  { name: "Ryanair", aliases: ["ryanair"], url: "https://www.ryanair.com/gb/en/check-in" },
  { name: "EgyptAir", aliases: ["egyptair", "egypt air"], url: "https://www.egyptair.com/en/" },
  { name: "flydubai", aliases: ["flydubai", "fly dubai"], url: "https://www.flydubai.com/en/" },
  { name: "Kenya Airways", aliases: ["kenya airways"], url: "https://www.kenya-airways.com/en/" },
  { name: "Ethiopian Airlines", aliases: ["ethiopian airlines"], url: "https://www.ethiopianairlines.com/" },
  { name: "Uganda Airlines", aliases: ["uganda airlines"], url: "https://www.ugandairlines.com/" },
  { name: "RwandAir", aliases: ["rwandair", "rwand air"], url: "https://www.rwandair.com/" },
  { name: "Royal Air Maroc", aliases: ["royal air maroc"], url: "https://www.royalairmaroc.com/" },
  { name: "Air Arabia", aliases: ["air arabia"], url: "https://www.airarabia.com/" },
  { name: "Gulf Air", aliases: ["gulf air"], url: "https://www.gulfair.com/" },
  { name: "Oman Air", aliases: ["oman air"], url: "https://www.omanair.com/" },
  { name: "Royal Jordanian", aliases: ["royal jordanian"], url: "https://www.rj.com/" },
  { name: "South African Airways", aliases: ["south african airways", "flysaa"], url: "https://www.flysaa.com/" },
  { name: "Kuwait Airways", aliases: ["kuwait airways"], url: "https://www.kuwaitairways.com/en" },
  { name: "Tunisair", aliases: ["tunisair"], url: "https://www.tunisair.com/" },
  { name: "Air Algérie", aliases: ["air algerie"], url: "https://airalgerie.dz/en/" },
  { name: "Air Tanzania", aliases: ["air tanzania"], url: "https://www.airtanzania.co.tz/" },
  { name: "Precision Air", aliases: ["precision air"], url: "https://www.precisionairtz.com/" },
  { name: "Air Peace", aliases: ["air peace"], url: "https://www.flyairpeace.com/" },
  { name: "Arik Air", aliases: ["arik air"], url: "https://www.arikair.com/" },
  { name: "Nile Air", aliases: ["nile air", "nileair"], url: "https://www.nileair.com/" },
  { name: "Virgin Atlantic", aliases: ["virgin atlantic"], url: "https://www.virginatlantic.com/" },
  { name: "easyJet", aliases: ["easyjet"], url: "https://www.easyjet.com/en" },
  { name: "Aer Lingus", aliases: ["aer lingus"], url: "https://www.aerlingus.com/" },
  { name: "TAP Air Portugal", aliases: ["tap air portugal", "tap portugal"], url: "https://www.flytap.com/" },
  { name: "Lufthansa", aliases: ["lufthansa"], url: "https://www.lufthansa.com/" },
  { name: "Pegasus Airlines", aliases: ["pegasus airlines"], url: "https://www.flypgs.com/" },
  { name: "flynas", aliases: ["flynas"], url: "https://www.flynas.com/" },
  { name: "flyadeal", aliases: ["flyadeal"], url: "https://www.flyadeal.com/" },
  { name: "Middle East Airlines", aliases: ["middle east airlines"], url: "https://www.mea.com.lb/" },
  { name: "Air India", aliases: ["air india"], url: "https://www.airindia.com/" },
  { name: "Delta Air Lines", aliases: ["delta air lines", "delta airlines"], url: "https://www.delta.com/" },
  { name: "American Airlines", aliases: ["american airlines"], url: "https://www.aa.com/" },
  { name: "Air Canada", aliases: ["air canada"], url: "https://www.aircanada.com/" },
  { name: "Malaysia Airlines", aliases: ["malaysia airlines"], url: "https://www.malaysiaairlines.com/" },
  { name: "Iberia", aliases: ["iberia"], url: "https://www.iberia.com/" },
  { name: "SWISS", aliases: ["swiss international air lines", "swiss air lines"], url: "https://www.swiss.com/" },
  { name: "Jet2", aliases: ["jet2"], url: "https://www.jet2.com/" },
];

const words = (value: string) =>
  " " + value.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";

/** Finds the airline named in a supplier field. Strict matching requires the whole field to be the airline. */
export function findAirline(supplier: string | null | undefined, strict = false) {
  if (!supplier) return undefined;
  const name = words(supplier);
  return AIRLINES.find((airline) =>
    [airline.name, ...airline.aliases].some((alias) => {
      const target = words(alias);
      return strict ? name === target : name.includes(target);
    }),
  );
}

export const hostOf = (url: string) => new URL(url).host.replace(/^www\./, "");

function daysFromToday(iso: string) {
  const [start, end] = [today(), iso].map((value) => Date.parse(value + "T00:00:00Z"));
  return Math.round((end - start) / 86_400_000);
}

type Leg = { from?: string; to?: string; date: string };

export type FlightCheckIn = {
  /** awaiting: not confirmed · upcoming: more than two days away · soon: two days away · open · departed */
  state: "awaiting" | "upcoming" | "soon" | "open" | "departed";
  leg: Leg;
  days: number;
  airline?: Airline;
  airlineName: string | null;
  reference: string | null;
};

/**
 * Online check-in usually opens 24–48 hours before departure. Only the travel date is known, so a flight
 * today or tomorrow is treated as open, one two days away as opening soon.
 */
export function flightCheckIn(trip: Detail): FlightCheckIn {
  const legs: Leg[] = trip.flightSearch?.legs?.length
    ? trip.flightSearch.legs.map((leg) => ({ from: leg.from, to: leg.to, date: leg.date }))
    : [{ date: trip.departure }];
  const leg = legs.find((item) => daysFromToday(item.date) >= 0) ?? legs[legs.length - 1];
  const days = daysFromToday(leg.date);
  const airlineName = trip.flightBooking?.airline || trip.confirmation?.supplier || null;
  // Duffel order identifiers are internal, not airline booking references.
  const candidate = trip.flightBooking?.reference || trip.confirmation?.reference || null;
  const reference = candidate && !/^ord_/i.test(candidate) ? candidate : null;
  const confirmed = Boolean(trip.flightBooking || trip.confirmation);
  const state = days < 0 ? "departed" : !confirmed ? "awaiting" : days <= 1 ? "open" : days === 2 ? "soon" : "upcoming";
  return { state, leg, days, airline: findAirline(airlineName), airlineName, reference };
}

/** Requests outside the flight service can still include flights, recognised by an airline supplier. */
export const hasFlightCheckIn = (trip: Detail) =>
  trip.service === "flight" || Boolean(findAirline(trip.confirmation?.supplier, true));
