import { useState, useEffect, useCallback, useRef, useSyncExternalStore, type ReactNode } from "react";
import { Capacitor } from "@capacitor/core";
import { MotionConfig } from "motion/react";
import { ChevronLeft, TicketsPlane } from "lucide-react";
import { LogoMark } from "@/brand/Logo";
import { DESTINATIONS } from "@/data/destinations";
import { getHotel, HOTEL_CITIES } from "@/data/hotels";
import { getPackage } from "@/data/packages";
import { getVisaCountry } from "@/data/visas";
import { BottomNav } from "@/navigation/BottomNav";
import { DestinationScreen } from "@/screens/explore/Destination";
import { SplashScreen } from "@/screens/welcome/Splash";
import { OnboardingScreen } from "@/screens/welcome/Onboarding";
import { DesktopMasthead } from "@/screens/explore/DesktopNavigation";
import { DesktopFlights, DesktopHotels } from "@/screens/explore/DesktopServices";
import { SERVICES } from "@/navigation/items";
import { HomeScreen } from "@/screens/explore/Home";
import { SearchScreen } from "@/screens/explore/Search";
import type { Journey } from "@/screens/flights/JourneyResults";
import { FlightSearchScreen, type FlightSelection } from "@/screens/flights/FlightSearch";
import { FlightBookingStatus } from "@/screens/flights/FlightBookingStatus";
import { SavedScreen } from "@/screens/profile/Saved";
import { HotelsScreen, type HotelSearch } from "@/screens/services/Hotels";
import { StayBookingStatus } from "@/screens/services/StayBookingStatus";
import { HolidaysScreen } from "@/screens/services/Holidays";
import { WebHolidays } from "@/screens/services/WebHolidays";
import { EgyptScreen } from "@/screens/services/Egypt";
import { ApplicationScreen } from "@/screens/services/Application";
import { useApprovalCountries } from "@/screens/services/approvalCountries";
import { VisaScreen } from "@/screens/services/Visa";
import { UmrahScreen } from "@/screens/services/Umrah";
import { NavigationContext, StoreProvider, useDispatch, useI18n } from "@/state/store";
import type { Route, Tab } from "@/state/routes";
import { OverlayRoot } from "@/ui/Overlay";
import { Screen, ScreenHeader } from "@/ui/Screen";
import { ListRow, Card } from "@/ui/Misc";
import { IconButton } from "@/ui/Button";
import { BackToTopButton } from "@/ui/BackToTop";
import { ToastHost } from "@/ui/Toast";
import { About } from "./About";
import { Account } from "./Account";
import { AccountSettings } from "./AccountSettings";
import { Offers } from "./Offers";
import { PaymentMethods } from "./PaymentMethods";
import { TravellerProfile } from "./Profile";
import { ProfilePhotoProvider } from "./ProfileAvatar";
import { TravelSupport } from "./TravelSupport";
import { FloatingWhatsApp } from "./FloatingWhatsApp";
import { Policy } from "./Policy";
import { RequestDetail, RequestForm, RequestList } from "./Requests";
import { api, clearSession, loadSession, remember, type Detail, type Service, type Session, type TravelOffer } from "./api";
import {
  googleReturnView,
  listenForGoogle,
  listenForGooglePopup,
  notifyGooglePopup,
  restoreGooglePopupReturn,
  restoreGoogleReturn,
} from "./google";
import { Locale } from "./ui";

const tabs: Record<Tab, string> = {
  explore: "home",
  trips: "requests",
  support: "support",
  profile: "profile",
};
const native = Capacitor.isNativePlatform();
function subscribeMedia(query: string) {
  const media = matchMedia(query);
  return [
    (listener: () => void) => {
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    () => !native && media.matches,
  ] as const;
}

const webMedia = subscribeMedia("(min-width: 768px)");
if (!notifyGooglePopup()) restoreGoogleReturn();
const initialToken = new URLSearchParams(location.hash.slice(1)).get("setup") || "";
if (initialToken) {
  let authReturn: unknown;
  try { authReturn = JSON.parse(sessionStorage.getItem("crossworld.auth-return.v1") || "null"); } catch { /* Ignore an invalid interrupted sign-in return. */ }
  history.replaceState(authReturn ? { authReturn } : null, "", "#account");
}

function current() {
  const hash = location.hash.slice(1);
  if (!native && hash.split("?")[0] === "explore") return "home";
  // A shared results URL has no search details until the traveller enters them.
  if (hash === "flights/results" && !history.state?.flightSelection) return "flights";
  if (hash === "hotels/results" && !history.state?.hotelSearch) return "hotels";
  return (
    hash ||
    { "/privacy": "privacy", "/terms": "terms", "/delete-account": "delete" }[location.pathname] ||
    "home"
  );
}
function move(next: string, state: {
  flightSearch?: Journey;
  flightSelection?: FlightSelection;
  hotelSearch?: HotelSearch;
} = {}) {
  if (current() === next) return;
  const previous = current();
  const enteringAuth = ["account", "signup"].includes(next.split("?")[0]);
  const existingAuthReturn = history.state?.authReturn;
  const authReturn = enteringAuth
    ? existingAuthReturn ?? {
        hash: location.hash || "#home",
        state: history.state,
        scrollTop: document.querySelector<HTMLElement>(".travel-screen-scroll")?.scrollTop ?? window.scrollY,
      }
    : undefined;
  if (authReturn && enteringAuth) {
    try { sessionStorage.setItem("crossworld.auth-return.v1", JSON.stringify(authReturn)); } catch { /* Session storage is optional. */ }
  }
  history.pushState({ ...state, ...(authReturn ? { authReturn } : {}), travelBack: previous }, "", "#" + next);
  window.dispatchEvent(new Event("hashchange"));
}
function returnFromAuth() {
  let saved = history.state?.authReturn;
  if (!saved) {
    try { saved = JSON.parse(sessionStorage.getItem("crossworld.auth-return.v1") || "null"); } catch { /* Ignore an invalid interrupted sign-in return. */ }
  }
  if (!saved || typeof saved.hash !== "string" || !saved.hash.startsWith("#")) {
    try { sessionStorage.removeItem("crossworld.auth-return.v1"); } catch { /* Storage is optional. */ }
    move("home");
    return;
  }
  try { sessionStorage.removeItem("crossworld.auth-return.v1"); } catch { /* Storage is optional. */ }
  history.replaceState(saved.state ?? null, "", saved.hash);
  window.dispatchEvent(new Event("hashchange"));
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const screen = document.querySelector<HTMLElement>(".travel-screen-scroll");
    if (screen) screen.scrollTop = Number(saved.scrollTop) || 0;
    else window.scrollTo(0, Number(saved.scrollTop) || 0);
  }));
}
function back() {
  if (history.state?.travelBack) history.back();
  else move("home");
}

export function TravelApp() {
  return (
    <StoreProvider live>
      <MotionConfig reducedMotion="user">
        <Traveller />
      </MotionConfig>
    </StoreProvider>
  );
}

function Traveller() {
  const wide = useSyncExternalStore(...webMedia);
  const [launch, setLaunch] = useState(
    () =>
      native && current() === "home" && !location.hash && !new URLSearchParams(location.search).has("screen"),
  );
  const finishLaunch = useCallback(() => {
    setLaunch(false);
    if (current() === "splash" || !localStorage.getItem("travel-onboarding-seen"))
      move("onboarding");
  }, []);
  const [view, setView] = useState(current),
    [email, setEmail] = useState<string | null>(null),
    [fullName, setFullName] = useState<string | null>(null),
    [inviteOnly, setInviteOnly] = useState(false),
    [googleSignIn, setGoogleSignIn] = useState(false),
    [passwordless, setPasswordless] = useState(false),
    [loaded, setLoaded] = useState(false);
  const [token, setToken] = useState(initialToken),
    [connection, setConnection] = useState(""),
    [retry, setRetry] = useState(0);
  const { lang } = useI18n(),
    ar = lang === "ar",
    t = (en: string, arabic: string) => (ar ? arabic : en);
  const dispatch = useDispatch();
  const sessionRevision = useRef(0);
  const deskScrollContainer = useRef<HTMLDivElement>(null);
  const params = new URLSearchParams(view.split("?")[1] || "");
  const route = view.split("?")[0];
  // Keep links from the earlier tabbed homepage working on the web.
  const legacyService = wide && route === "home" && SERVICES.find(({ id }) => id === params.get("service"));
  const page = legacyService ? legacyService.id : wide && route === "search" ? "home" : route;
  const [kind, arg] = page.split("/");

  function searchFlights(flightSelection: FlightSelection) {
    history.replaceState({ ...history.state, flightDraft: flightSelection }, "");
    move("flights/results", { flightSelection });
  }

  function searchHotels(hotelSearch: HotelSearch) {
    history.replaceState({ ...history.state, hotelDraft: hotelSearch }, "");
    move("hotels/results", { hotelSearch });
  }
  const draftService = params.get("service") || "holiday";
  const service: Service = ["flight", "hotel", "visa", "egypt", "umrah", "approval"].includes(
    draftService,
  )
    ? (draftService as Service)
    : "holiday";
  function plan(
    service: Service = "holiday",
    place = "",
    date?: string,
    groupSize?: number,
    options: { rooms?: number; flightSearch?: Journey } = {},
  ) {
    const query = new URLSearchParams({ service, place });
    if (date) query.set("date", date);
    if (groupSize) query.set("people", String(groupSize));
    if (options.rooms) query.set("rooms", String(options.rooms));
    query.set("draft", crypto.randomUUID());
    move("new?" + query, { flightSearch: options.flightSearch });
  }
  function requestOffer(offer: TravelOffer) {
    plan(offer.service, `${offer.destination} · ${offer.title}`.slice(0, 120));
  }
  function planAgain(trip: Detail) {
    plan(trip.service, trip.destination, undefined, trip.travellers, { rooms: trip.rooms ?? undefined });
  }
  useEffect(() => {
    let active = true;
    const revision = sessionRevision.current;
    setConnection("");
    loadSession()
      .then((s) => {
        if (active) {
          setInviteOnly(s.inviteOnly === true);
          setGoogleSignIn(s.googleSignIn === true);
          if (revision === sessionRevision.current) {
            setEmail(s.email);
            setFullName(s.fullName ?? null);
            setPasswordless(s.passwordless === true);
          }
        }
      })
      .catch((e) => {
        if (active) setConnection(e.message);
      })
      .finally(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [retry]);

  const applySession = useCallback((session: Session) => {
    sessionRevision.current += 1;
    setEmail(session.email);
    setFullName(session.fullName ?? null);
    setPasswordless(session.passwordless === true);
    setToken("");
  }, []);

  useEffect(() => listenForGoogle((session) => {
    remember(session);
    applySession(session);
    if (history.state?.authReturn) returnFromAuth();
    else {
      const destination = googleReturnView(location.hash).slice(1);
      move(destination);
    }
    setLaunch(false);
    setRetry((attempt) => attempt + 1);
  }, () => move("account?google=failed")), [applySession]);

  useEffect(() => listenForGooglePopup(() => {
    void loadSession()
      .then((session) => {
        if (!session.email) throw new Error("Google sign-in did not create a session.");
        remember(session);
        applySession(session);
        restoreGooglePopupReturn();
      })
      .catch(() => move("account?google=failed"));
  }, () => {
    sessionStorage.removeItem("travel-google-return");
    move("account?google=failed");
  }), [applySession]);

  const signOut = useCallback(async () => {
    await api("logout", {});
    clearSession();
    sessionRevision.current += 1;
    setEmail(null);
    setFullName(null);
    setPasswordless(false);
    move("home");
  }, []);

  useEffect(() => {
    const next = () => {
      const incoming = new URLSearchParams(location.hash.slice(1)).get("setup");
      if (incoming) {
        setToken(incoming);
        history.replaceState(null, "", "#account");
      }
      setLaunch(false);
      setView(current());
      dispatch({ type: "SET_SERVICES_OPEN", open: false });
    };
    const expired = () => {
      sessionRevision.current += 1;
      setEmail(null);
      setFullName(null);
      setPasswordless(false);
      setToken("");
    };
    window.addEventListener("hashchange", next);
    window.addEventListener("popstate", next);
    window.addEventListener("travel-session-ended", expired);
    return () => {
      window.removeEventListener("hashchange", next);
      window.removeEventListener("popstate", next);
      window.removeEventListener("travel-session-ended", expired);
    };
  }, [dispatch]);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = ar ? "rtl" : "ltr";
    localStorage.setItem("travel-language", lang);
  }, [ar, lang]);
  const tab: Tab =
    page === "requests" || kind === "trip" || kind === "flight-booking" || kind === "stay-booking"
      ? "trips"
      : page === "profile" ||
          page === "account" ||
          page === "signup" ||
          page === "delete" ||
          page === "saved" ||
          page === "offers" ||
          page === "payments" ||
          page === "about"
        ? "profile"
        : page === "support"
          ? "support"
          : "explore";
  useEffect(() => {
    dispatch({ type: "SET_TAB", tab });
  }, [tab, dispatch]);
  const toggleLang = () => dispatch({ type: "SET_LANG", lang: ar ? "en" : "ar" });
  const open = (id: string) => move("trip/" + id);
  const setTab = (tab: Tab) => {
    dispatch({ type: "SET_SERVICES_OPEN", open: false });
    move(tabs[tab]);
  };
  const push = (route: Route) => {
    switch (route.name) {
      case "destination":
        move("destination/" + route.id);
        break;
      case "flightSearch":
        move("flights" + (route.to ? "?to=" + encodeURIComponent(route.to) : ""));
        break;
      case "flightResults": {
        const q = route.query;
        const details = [
          q.from + " → " + q.to,
          q.ret ? t("return ", "عودة ") + q.ret : "",
          q.cabin,
          q.adults + " " + t("adult(s)", "بالغ"),
          q.children ? q.children + " " + t("child(ren)", "أطفال") : "",
          q.infants ? q.infants + " " + t("infant(s)", "رضع") : "",
        ].filter(Boolean);
        plan("flight", details.join(" · "), q.depart, q.adults + q.children + q.infants);
        break;
      }
      case "booking": {
        if (route.item.kind === "package") {
          const p = getPackage(route.item.packageId);
          plan(
            p.kind === "umrah" ? "umrah" : p.destinationId === "cairo" ? "egypt" : "holiday",
            p.title[lang],
          );
        } else {
          const h = getHotel(route.item.hotelId);
          plan(
            "hotel",
            h.name[lang] + " · " + t("check-out ", "المغادرة ") + route.item.checkOut,
            route.item.checkIn,
            route.item.adults,
            { rooms: route.item.rooms ?? 1 },
          );
        }
        break;
      }
      case "application":
        if (route.service === "egypt") move("approval?" + new URLSearchParams({ nationality: route.countryId }));
        else plan("visa", getVisaCountry(route.countryId)?.name[lang] || route.countryId);
        break;
      case "hotels":
        move("hotels" + (route.cityId ? "?city=" + encodeURIComponent(route.cityId) : ""));
        break;
      case "holidays":
      case "umrah":
      case "visa":
      case "egypt":
      case "search":
      case "notifications":
      case "saved":
        move(route.name);
        break;
    }
  };
  const navigation = {
    push,
    pop: back,
    setTab,
    reset: (tab: Tab) => setTab(tab),
    openServices: (open: boolean) => dispatch({ type: "SET_SERVICES_OPEN", open }),
  };
  const restricted =
    ["new", "approval", "requests", "trip", "flight-booking", "stay-booking", "account", "signup", "delete"].includes(kind) ||
    (page === "support" && params.has("signin"));
  const destination = kind === "destination" && DESTINATIONS.find((d) => d.id === arg);
  const deskPage = (children: ReactNode) => (
    <div ref={deskScrollContainer} className="desk-scroll travel-screen-scroll" key={view}>
      <div className="desk-bar">
        <IconButton label={t("Back", "رجوع")} onClick={back}>
          <ChevronLeft className="rtl:rotate-180" />
        </IconButton>
        <LogoMark className="h-7 w-auto" />
        <button onClick={toggleLang}>{ar ? "English" : "العربية"}</button>
      </div>
      <div className="desk">{children}</div>
      <BackToTopButton scrollContainer={deskScrollContainer} />
    </div>
  );
  function contents() {
    if (page === "splash") return <SplashScreen onComplete={finishLaunch} />;
    if (page === "onboarding") {
      const finish = (next: string) => {
        localStorage.setItem("travel-onboarding-seen", "1");
        move(next);
      };
      return (
        <OnboardingScreen
          initialSlide={params.get("slide") === "3" ? 2 : 0}
          onSkip={() => finish("home")}
          onAuth={(screen) => finish(screen === "signup" ? "signup" : "account")}
        />
      );
    }
    if ((page === "account" || page === "signup") && email && !token && loaded && !connection) {
      return (
        <AccountSettings
          onDetailsChange={(details) => setFullName(details.fullName || null)}
          onSignOut={signOut}
          onDelete={() => move("delete")}
          openPrivacy={() => move("privacy")}
        />
      );
    }
    if (
      restricted &&
      loaded &&
      !connection &&
      (token || !email || ["account", "signup", "delete"].includes(page))
    ) {
      return (
        <Account
          key={view + token}
          email={token ? null : email}
          token={token}
          inviteOnly={inviteOnly}
          googleSignIn={googleSignIn}
          googleFailed={params.get("google") === "failed"}
          passwordless={passwordless}
          deleting={page === "delete"}
          startWithSignup={page === "signup"}
          onBack={() => {
            if (history.state?.travelBack?.split("?")[0] === "onboarding")
              move("onboarding?slide=3");
            else back();
          }}
          toggleLang={toggleLang}
          remove={() => move("delete")}
          onSession={applySession}
          onDone={() => {
            if (["account", "signup", "delete"].includes(page)) {
              if (page === "delete") move("home");
              else returnFromAuth();
            }
          }}
        />
      );
    }
    if (page === "home" && !wide) return <HomeScreen traveller={email} />;
    if (page === "search") return <SearchScreen onPlace={(place) => plan("holiday", place)} />;
    if (destination)
      return (
        <DestinationScreen
          id={destination.id}
          onEnquire={() =>
            plan(
              destination.category === "umrah"
                ? "umrah"
                : destination.id === "cairo"
                  ? "egypt"
                  : "holiday",
              destination.name[lang],
            )
          }
        />
      );
    if (kind === "flights" || page === "home") {
      const to = DESTINATIONS.find((item) => item.airport === params.get("to"))?.airport;
      const initial = history.state?.flightSelection;
      if (!native && !initial) return <DesktopFlights open={move} to={to} initial={history.state?.flightDraft} search={searchFlights} />;
      return (
        <FlightSearchScreen
          initial={initial}
          web={wide}
          onSignIn={() => move("account")}
          onEnquire={(j) =>
            plan(
              "flight",
              j.legs.map((l) => l.from + "–" + l.to).join(" / "),
              j.legs[0].date,
              j.adults + j.children + j.infants,
              { flightSearch: j },
            )
          }
          to={to}
        />
      );
    }
    if (kind === "hotels") {
      const cityId = HOTEL_CITIES.find((city) => city.id === params.get("city"))?.id;
      const initial = history.state?.hotelSearch;
      return wide && !initial
        ? <DesktopHotels open={move} cityId={cityId} initial={history.state?.hotelDraft} search={searchHotels} />
        : <HotelsScreen cityId={cityId} initial={initial} web={wide} onSignIn={() => move("account")}
            enquire={(hotel) => plan("hotel", hotel.destination + " · " + t("Check-out ", "المغادرة ") + hotel.end,
              hotel.start, hotel.adults, { rooms: hotel.rooms })} />;
    }
    if (kind === "holidays" && !native)
      return <WebHolidays results={arg === "results"} params={params} open={move}
        enquire={(place, date) => plan("holiday", place, date)} />;
    if (page === "holidays") return <HolidaysScreen findDestination={() => move("search")} />;
    if (page === "umrah")
      return <UmrahScreen web={wide} onHajj={() => plan("umrah", t("Hajj, Makkah", "الحج، مكة المكرمة"))} />;
    if (page === "visa") return <VisaScreen />;
    if (page === "egypt") return <EgyptScreen web={wide} />;
    if (page === "saved") return <SavedScreen />;
    if (kind === "flight-booking" && email) return (
      <FlightBookingStatus
        id={arg}
        transactionId={params.get("transaction") || ""}
        onBack={() => move("requests")}
        onTrip={(tripId) => move(`trip/${tripId}`)}
      />
    );
    if (kind === "stay-booking" && email) return (
      <StayBookingStatus
        id={arg}
        transactionId={params.get("transaction") || ""}
        onBack={() => move("requests")}
        onTrip={(tripId) => move(`trip/${tripId}`)}
      />
    );
    if (page === "profile")
      return <TravellerProfile web={wide} loading={!loaded} email={email} fullName={fullName} open={move} onSignOut={signOut} />;
    if (page === "offers") return <Offers onRequest={requestOffer} openHolidays={() => move("holidays")} />;
    if (page === "payments")
      return <PaymentMethods signedIn={loaded ? Boolean(email) : null} signIn={() => move("account")} openTrip={open} />;
    if (page === "about") return <About open={move} />;
    if (page === "support")
      return (
        <TravelSupport
          signedIn={Boolean(email)}
          requestId={params.get("request") || undefined}
          signIn={() => move("support?signin=1")}
          newRequest={() => plan()}
          openRequests={() => move("requests")}
          selectRequest={(id) => move("support?" + new URLSearchParams({ request: id }))}
          openRequest={(id) => move(`trip/${id}?show=status`)}
        />
      );
    if (page === "requests" && email) return <RequestList web={!native} onOpen={open} onNew={() => plan()} />;
    if (loaded && email && !connection && (page === "approval" || (page === "new" && service === "approval"))) {
      return <EgyptApplicationRoute country={params.get("nationality") ?? ""} fullName={fullName} openStatus={open} />;
    }
    if (loaded && email && !connection && kind === "trip") {
      return (
        <RequestDetail
          id={arg}
          showStatus={params.get("show") === "status"}
          paymentReturn={params.get("payment") === "return" ? params.get("transaction") || "" : undefined}
          back={() => move("requests")}
          openConversation={() => move("support?" + new URLSearchParams({ request: arg }))}
          rebook={planAgain}
          wrap={deskPage}
        />
      );
    }
    if (page === "notifications") {
      const title = t("Notifications", "الإشعارات");
      return (
        <Screen label={title} header={<ScreenHeader title={title} />} className="px-5 pt-5">
          <Card>
            <ListRow
              icon={<TicketsPlane />}
              title={t("Travel file updates", "تحديثات ملف السفر")}
              subtitle={t(
                "Open your requests for quotes and replies.",
                "افتح طلباتك للاطلاع على العروض والردود.",
              )}
              onClick={() => move("requests")}
            />
          </Card>
        </Screen>
      );
    }
    return deskPage(
      <>
          {page === "privacy" || page === "terms" ? (
            <Policy terms={page === "terms"} remove={() => move("delete")} />
          ) : restricted && !loaded ? (
            <section className="panel" role="status">
              {t("Opening your travel file…", "جارٍ فتح ملف السفر…")}
            </section>
          ) : restricted && connection ? (
            <section className="panel">
              <h1>{t("Travel desk unavailable", "مكتب السفر غير متاح")}</h1>
              <p>{t("Check your connection and try again.", "تحقق من اتصالك وحاول مجدداً.")}</p>
              <button
                className="secondary"
                onClick={() => {
                  setLoaded(false);
                  setRetry((v) => v + 1);
                }}
              >
                {t("Retry", "إعادة المحاولة")}
              </button>
            </section>
          ) : page === "new" ? (
            <RequestForm
              service={service}
              rooms={Number(params.get("rooms")) || 1}
              flightSearch={history.state?.flightSearch}
              draftId={params.get("draft") || undefined}
              place={params.get("place") || ""}
              date={params.get("date") || undefined}
              groupSize={Number(params.get("people")) || undefined}
              onOpen={open}
            />
          ) : (
            <button onClick={() => move("home")}>{t("Home", "الرئيسية")}</button>
          )}
      </>
    );
  }
  const desktopCatalog = wide && !launch && ["home", "flights", "hotels", "holidays"].includes(kind);
  const showBottomNav = !wide && !launch &&
    (["home", "requests", "profile", "support"].includes(page) || (!native && page === "flights")) &&
    (!restricted || Boolean(email));
  return (
    <Locale.Provider value={ar}>
      <NavigationContext.Provider value={navigation}>
        <ProfilePhotoProvider email={email}>
        <div className={native ? "travel-viewport" : "travel-viewport travel-web"} lang={lang} dir={ar ? "rtl" : "ltr"}>
          {!native && !launch && page !== "onboarding" && (wide || page !== "home") &&
            <DesktopMasthead
              page={page}
              email={email}
              fullName={fullName}
              toggleLang={toggleLang}
              open={move}
              onSignOut={signOut}
            />}
          <div
            lang={lang}
            dir={ar ? "rtl" : "ltr"}
            className="travel-device"
            data-screen={launch ? "splash" : kind}
            data-catalog={desktopCatalog || undefined}
          >
            <OverlayRoot>
              <main key={view} className="travel-main absolute inset-0">
                {launch && page === "home" ? <SplashScreen onComplete={finishLaunch} /> : contents()}
              </main>
              <BottomNav visible={showBottomNav} />
              {page !== "support" && <FloatingWhatsApp aboveDock={showBottomNav} />}
              <ToastHost />
            </OverlayRoot>
          </div>
        </div>
        </ProfilePhotoProvider>
      </NavigationContext.Provider>
    </Locale.Provider>
  );
}

function EgyptApplicationRoute({ country, fullName, openStatus }: {
  country: string;
  fullName: string | null;
  openStatus: (id: string) => void;
}) {
  const { countries, rules, failed } = useApprovalCountries();
  const { t, L } = useI18n();
  if (countries?.includes(country) && rules) {
    return <ApplicationScreen service="egypt" countryId={country} live={{ fullName, rules, openStatus }} />;
  }
  if (countries || failed || !country) return <EgyptScreen />;
  return (
    <Screen label={t("egypt.title")} header={<ScreenHeader title={t("egypt.title")} />} className="px-5 pt-5">
      <p role="status" className="text-sm text-fg-muted">{L({ en: "Checking passport eligibility…", ar: "جارٍ التحقق من أهلية جواز السفر…" })}</p>
    </Screen>
  );
}
