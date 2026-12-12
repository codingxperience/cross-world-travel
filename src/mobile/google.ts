import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { Capacitor } from "@capacitor/core";
import { api, type Session } from "./api";

const attemptKey = "travel-google-attempt";
const returnKey = "travel-google-return";
const valuePattern = /^[A-Za-z0-9_-]{43}$/;
const attemptLifetime = 10 * 60 * 1000;
let googlePopup: Window | null = null;

function returnHash(target: { hash?: unknown; state?: any } | null | undefined) {
  const saved = target?.state?.authReturn;
  if (typeof saved?.hash === "string" && saved.hash.startsWith("#")) return saved.hash;
  return typeof target?.hash === "string" && target.hash.startsWith("#")
    ? googleReturnView(target.hash)
    : "#home";
}
function returnState(target: { state?: any } | null | undefined) {
  const saved = target?.state?.authReturn;
  if (typeof saved?.hash === "string" && saved.hash.startsWith("#")) {
    try { sessionStorage.removeItem("crossworld.auth-return.v1"); } catch { /* Storage is optional. */ }
    return saved.state ?? null;
  }
  return target?.state ?? null;
}

function urlSafe(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function startGoogle() {
  if (!Capacitor.isNativePlatform()) {
    sessionStorage.setItem(returnKey, JSON.stringify({ hash: location.hash, state: history.state }));
    const left = Math.max(0, window.screenX + (window.outerWidth - 520) / 2);
    const top = Math.max(0, window.screenY + (window.outerHeight - 720) / 2);
    googlePopup = window.open(
      "/auth/google/start?popup=1",
      "cross-world-google-sign-in",
      `popup,width=520,height=720,left=${left},top=${top}`,
    );
    if (googlePopup) {
      googlePopup.focus();
      return;
    }
    location.assign("/auth/google/start");
    return;
  }
  const origin = import.meta.env.VITE_TRAVEL_ORIGIN;
  if (!origin) throw new Error("The agency server address is missing from this build.");
  const verifier = urlSafe(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  const challenge = urlSafe(new Uint8Array(digest));
  localStorage.setItem(attemptKey, JSON.stringify({ verifier, until: Date.now() + attemptLifetime }));
  const start = new URL("/auth/google/start", origin);
  start.searchParams.set("device", challenge);
  try {
    await Browser.open({ url: start.href });
  } catch (error) {
    localStorage.removeItem(attemptKey);
    throw error;
  }
}

export function notifyGooglePopup() {
  if (!window.opener) return false;
  const [page, query = ""] = location.hash.slice(1).split("?", 2);
  const params = new URLSearchParams(query);
  const status = params.get("google");
  if (
    page !== "account" ||
    params.get("popup") !== "1" ||
    (status !== "done" && status !== "failed")
  ) return false;

  try {
    window.opener.postMessage({ type: "cross-world-google-sign-in", status }, location.origin);
  } finally {
    window.close();
  }
  return true;
}

export function listenForGooglePopup(
  onSuccess: () => void,
  onFailure: () => void,
) {
  let active = true;
  let closedTimer = 0;
  function finish(status: "done" | "failed") {
    if (!active) return;
    active = false;
    window.clearInterval(poll);
    window.clearTimeout(closedTimer);
    googlePopup = null;
    window.removeEventListener("message", receive);
    if (status === "done") onSuccess();
    else onFailure();
  }
  function receive(event: MessageEvent) {
    if (
      event.origin !== location.origin ||
      event.source !== googlePopup ||
      !event.data ||
      event.data.type !== "cross-world-google-sign-in" ||
      (event.data.status !== "done" && event.data.status !== "failed")
    ) return;
    finish(event.data.status);
  }
  window.addEventListener("message", receive);
  const poll = window.setInterval(() => {
    if (!active || !googlePopup) return;
    if (googlePopup.closed) {
      window.clearInterval(poll);
      closedTimer = window.setTimeout(() => finish("failed"), 1000);
      return;
    }
    try {
      const returned = new URL(googlePopup.location.href);
      if (returned.origin !== location.origin) return;
      const [page, query = ""] = returned.hash.slice(1).split("?", 2);
      const params = new URLSearchParams(query);
      if (page === "account" && params.get("popup") === "1") {
        const status = params.get("google");
        if (status === "done" || status === "failed") {
          googlePopup.close();
          finish(status);
        }
      }
    } catch {
      // The popup is still at Google's origin; its URL is intentionally unreadable here.
    }
  }, 500);
  return () => {
    active = false;
    window.clearInterval(poll);
    window.clearTimeout(closedTimer);
    window.removeEventListener("message", receive);
  };
}

export function restoreGooglePopupReturn() {
  const saved = sessionStorage.getItem(returnKey);
  sessionStorage.removeItem(returnKey);
  try {
    const target = saved && JSON.parse(saved);
    const hash = returnHash(target);
    history.replaceState(returnState(target), "", hash);
  } catch {
    history.replaceState(null, "", "#home");
  }
  window.dispatchEvent(new Event("hashchange"));
}

export function googleReturnView(hash: string) {
  const page = hash.replace(/^#/, "").split("?")[0];
  return !page || page === "signup" || page === "account" || page === "onboarding" ? "#home" : hash;
}

export function restoreGoogleReturn() {
  if (location.hash !== "#account?google=done") return;
  const saved = sessionStorage.getItem(returnKey);
  sessionStorage.removeItem(returnKey);
  try {
    const target = saved && JSON.parse(saved);
    if (typeof target?.hash === "string" && target.hash.startsWith("#")) {
      history.replaceState(returnState(target), "", returnHash(target));
      return;
    }
  } catch {
    // Use the home screen when the previous page is unavailable.
  }
  history.replaceState(null, "", "#home");
}

export function listenForGoogle(
  onSession: (session: Session) => void,
  onError: (error: unknown) => void,
) {
  if (!Capacitor.isNativePlatform()) return;
  let listening = true;

  async function receive(raw: string) {
    if (!listening) return;
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return;
    }
    if (
      url.protocol !== "com.crossworldtravelagency.travel:" ||
      url.host !== "auth" ||
      url.pathname !== "/google" ||
      url.username ||
      url.password
    ) return;
    const code = url.searchParams.get("code");
    const saved = localStorage.getItem(attemptKey);
    if (!code || !valuePattern.test(code) || !saved) return;

    // Claim the pending attempt before awaiting so a cold-launch URL and a
    // listener event cannot exchange the same code twice.
    localStorage.removeItem(attemptKey);
    try {
      const { verifier, until } = JSON.parse(saved);
      if (typeof verifier !== "string" || !valuePattern.test(verifier) || !Number.isFinite(until) || Date.now() > until) {
        throw new Error("The Google sign-in attempt expired.");
      }
      const session = await api<Session>("google/exchange", { code, verifier });
      if (listening) onSession(session);
    } catch (error) {
      if (listening) onError(error);
    } finally {
      void Browser.close().catch(() => {});
    }
  }

  const listener = App.addListener("appUrlOpen", ({ url }) => void receive(url));
  void listener
    .then(() => App.getLaunchUrl())
    .then((launch) => { if (launch?.url) void receive(launch.url); })
    .catch((error) => { if (listening) onError(error); });
  return () => {
    listening = false;
    void listener.then((handle) => handle.remove()).catch(() => {});
  };
}
