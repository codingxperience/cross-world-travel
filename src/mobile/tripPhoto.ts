import { BedDouble, Landmark, Plane, ShieldCheck, Stamp, TreePalm } from "lucide-react";
import type { ComponentType } from "react";
import { DESTINATIONS } from "@/data/destinations";
import { KaabaIcon } from "@/ui/Icons";
import type { Service, Trip } from "./api";

/** Watermark for requests without catalogue artwork. */
export const SERVICE_ICONS: Record<Service, ComponentType<{ className?: string; strokeWidth?: number }>> = {
  flight: Plane,
  hotel: BedDouble,
  holiday: TreePalm,
  visa: Stamp,
  umrah: KaabaIcon,
  egypt: Landmark,
  approval: ShieldCheck,
};

/** Catalogue artwork for a request: matched by destination name, then by the first flight's arrival airport. */
export function tripPhoto(trip: Pick<Trip, "destination" | "flightSearch">) {
  const name = trip.destination.trim().toLowerCase();
  const arrival = trip.flightSearch?.legs?.[0]?.to;
  const exact = DESTINATIONS.find((place) => [place.id, place.name.en.toLowerCase(), place.name.ar].includes(name));
  const mentioned = DESTINATIONS.find(
    (place) => name.includes(place.name.en.toLowerCase()) || name.includes(place.name.ar),
  );
  const arriving = arrival ? DESTINATIONS.find((place) => place.airport === arrival) : undefined;
  return (exact ?? mentioned ?? arriving)?.image;
}
