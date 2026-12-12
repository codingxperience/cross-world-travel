import { useEffect, useState, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import type { ChatMessage } from "@/data/types";
import { SupportScreen } from "@/screens/support/Support";
import { Button, IconButton } from "@/ui/Button";
import { api, type Detail, type Trip } from "./api";
import { useLoad } from "./Requests";
import { progressFor, RequestStatusCard } from "./RequestStatus";
import { services, useText } from "./ui";

type SupportProps = {
  signedIn: boolean;
  requestId?: string;
  signIn: () => void;
  newRequest: () => void;
  openRequests: () => void;
  selectRequest: (id: string) => void;
  openRequest: (id: string) => void;
};

export function TravelSupport({ signedIn, signIn, ...props }: SupportProps) {
  const t = useText();
  if (!signedIn) {
    return (
      <SupportScreen
        live={{
          messages: [],
          empty: t(
            "Already have a trip? Sign in to read or send messages about your booking.",
            "سجّل الدخول للاطلاع على محادثاتك مع مكتب السفر.",
          ),
          action: { label: t("Sign in for trip messages", "سجّل الدخول لمراسلات الرحلة"), run: signIn },
        }}
      />
    );
  }
  return <RequestSupport {...props} />;
}

function RequestSupport({
  requestId,
  newRequest,
  openRequests,
  selectRequest,
  openRequest,
}: Omit<SupportProps, "signedIn" | "signIn">) {
  const t = useText();
  const { data, error, refresh } = useLoad<{ trips: Trip[]; more: boolean }>("trips", true);
  const activeId = requestId || data?.trips[0]?.id;
  const allRequests = data?.trips ?? [];
  const onlyApproval = !data?.more && allRequests.length === 1
    && allRequests[0].id === activeId && allRequests[0].service === "approval";
  const controls =
    activeId && data && !onlyApproval ? (
      <div className="my-4 flex flex-wrap items-center gap-2">
        <select
          aria-label={t("Travel request", "طلب السفر")}
          value={activeId}
          onChange={(event) => selectRequest(event.target.value)}
          className="min-w-0 flex-[1_1_13rem] truncate rounded-xl bg-ink-850 px-3 text-sm"
        >
          {!allRequests.some((trip) => trip.id === activeId) && (
            <option value={activeId}>{t("Selected request", "الطلب المحدد")}</option>
          )}
          {allRequests.map((trip) => (
            <option key={trip.id} value={trip.id}>
              {trip.destination} · {t(...services[trip.service])}
            </option>
          ))}
        </select>
        {data.more && (
          <Button variant="secondary" size="sm" onClick={openRequests}>
            {t("All requests", "كل الطلبات")}
          </Button>
        )}
      </div>
    ) : null;

  if (!activeId) {
    return (
      <SupportScreen
        live={{
          messages: [],
          empty:
            error ||
            (data
              ? t(
                  "Start a travel request to chat with the desk about your plans.",
                  "ابدأ طلب سفر لمحادثة المكتب بشأن رحلتك.",
                )
              : t("Opening your conversations…", "جارٍ فتح محادثاتك…")),
          action: error
            ? { label: t("Try again", "إعادة المحاولة"), run: refresh }
            : data
              ? { label: t("New travel request", "طلب سفر جديد"), run: newRequest }
              : undefined,
        }}
      />
    );
  }
  return (
    <Conversation
      key={activeId}
      id={activeId}
      controls={controls}
      open={() => openRequest(activeId)}
    />
  );
}

function Conversation({
  id,
  controls,
  open,
}: {
  id: string;
  controls: ReactNode;
  open: () => void;
}) {
  const t = useText();
  const route = "trips/" + id;
  const { data, error, refresh } = useLoad<Detail>(route, true);
  const [older, setOlder] = useState<Detail["messages"]>([]);
  const [more, setMore] = useState<boolean | null>(null);
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const [historyError, setHistoryError] = useState("");
  useEffect(() => {
    const update = () => {
      if (document.visibilityState === "visible") refresh();
    };
    const timer = window.setInterval(update, 15000);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [refresh]);

  const latest = data?.messages ?? [];
  const merged = new Map([...older, ...latest].map((message) => [message.id, message]));
  const messages = [...merged.values()].map((message): ChatMessage & { statusCard?: ReactNode } => ({
    id: String(message.id),
    from: message.staff ? "agent" : "user",
    at: new Date(message.created).getTime(),
    text: message.body,
    statusCard: data && message.stage ? (
      <RequestStatusCard
        trip={data}
        onOpen={open}
        update={{ id: message.id, stage: message.stage, at: message.created, note: message.body }}
      />
    ) : undefined,
    media: message.media
      ? { kind: message.media, route: `${route}/messages/${message.id}/media` }
      : undefined,
  }));

  async function earlier() {
    const first = older[0] ?? latest[0];
    if (!first || loadingEarlier) return;
    setLoadingEarlier(true);
    setHistoryError("");
    try {
      const result = await api<{ messages: Detail["messages"]; more: boolean }>(
        route + "/history?before=" + first.id,
      );
      setOlder((previous) => [...result.messages, ...previous]);
      setMore(result.more);
    } catch (failure) {
      setHistoryError(
        failure instanceof Error
          ? failure.message
          : t("Could not load earlier messages.", "تعذّر تحميل الرسائل السابقة."),
      );
    } finally {
      setLoadingEarlier(false);
    }
  }

  const stage = data ? progressFor(data).label[0] : "";
  const lastUpdate = data?.statusHistory?.at(-1);
  const currentCardInThread = data && lastUpdate
    && stage === progressFor(data, lastUpdate).label[0]
    && latest.slice(-5).some((message) => message.id === lastUpdate.id);

  return (
    <SupportScreen
      live={{
        messages,
        statusKey: stage,
      statusSummary: data && !currentCardInThread ? <RequestStatusCard trip={data} onOpen={open} /> : undefined,
        empty: !data && error ? error : undefined,
        action:
          error && !data ? { label: t("Try again", "إعادة المحاولة"), run: refresh } : undefined,
        send: data
          ? async (body) => {
              await api(route + "/messages", { body });
              refresh();
            }
          : undefined,
        sendMedia: data
          ? async (kind, file) => {
              const payload = new FormData();
              payload.set("clientId", crypto.randomUUID());
              payload.set("kind", kind);
              payload.set("media", file, kind === "photo" ? "travel-photo" : "voice-note.wav");
              await api(route + "/messages/media", payload);
              refresh();
            }
          : undefined,
        controls: (
          <>
            {(controls || (data && data.service !== "approval")) && (
              <div className="flex items-center gap-2 [&>div]:min-w-0 [&>div]:flex-1">
                {controls}
                {data && <IconButton size="sm" label={t("Refresh conversation", "تحديث المحادثة")} onClick={refresh}><RefreshCw /></IconButton>}
              </div>
            )}
            {(more ?? latest.length === 100) && (
              <Button
                size="sm"
                variant="ghost"
                className="mb-3"
                loading={loadingEarlier}
                onClick={earlier}
              >
                {t("Earlier messages", "الرسائل السابقة")}
              </Button>
            )}
            {(historyError || (error && data)) && (
              <p role="status" className="mb-3 text-xs text-danger">
                {historyError || error}
              </p>
            )}
          </>
        ),
      }}
    />
  );
}
