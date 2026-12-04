import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";

const native = Capacitor.isNativePlatform();

/** Opens a third-party page outside the app: an in-app browser tab on devices, a new tab on the web. */
export async function openExternal(url: string) {
  if (native) await Browser.open({ url });
  else window.open(url, "_blank", "noopener,noreferrer");
}

/** Public address of the traveller app, for links shared with other people. */
export function publicAppUrl() {
  const configured = import.meta.env.VITE_TRAVEL_ORIGIN as string | undefined;
  if (configured) return configured;
  return /^https?:$/.test(location.protocol) ? location.origin : "";
}

export async function copyText(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    // Some embedded browsers block the async clipboard; fall back to a temporary selection.
    const field = document.createElement("textarea");
    field.value = value;
    field.setAttribute("readonly", "");
    field.style.position = "fixed";
    field.style.opacity = "0";
    document.body.append(field);
    field.select();
    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    field.remove();
    return copied;
  }
}

/** Uses the system share sheet when the platform provides one. */
export async function systemShare(data: ShareData): Promise<"shared" | "cancelled" | "unavailable"> {
  if (typeof navigator.share !== "function" || (navigator.canShare && !navigator.canShare(data))) return "unavailable";
  try {
    await navigator.share(data);
    return "shared";
  } catch (error) {
    return error instanceof DOMException && error.name === "AbortError" ? "cancelled" : "unavailable";
  }
}

export const canSystemShare = () => typeof navigator.share === "function";
