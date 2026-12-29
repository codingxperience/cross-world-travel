import { Capacitor } from "@capacitor/core";
import { useSyncExternalStore } from "react";

const media = matchMedia("(min-width: 768px)");
const native = Capacitor.isNativePlatform();
const matches = () => !native && media.matches;

function subscribe(listener: () => void) {
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
}

export function useWideWeb() {
  return useSyncExternalStore(subscribe, matches);
}
