import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Check,
  CheckCheck,
  Clock3,
  LoaderCircle,
  Mic,
  Paperclip,
  Phone,
  SendHorizontal,
  Square,
  X,
} from "lucide-react";
import { LogoMark } from "@/brand/Logo";
import { CONTACT } from "@/data/demo";
import type { ChatMessage } from "@/data/types";
import { cn } from "@/lib/cn";
import { PHOTOS } from "@/lib/images";
import { apiBlob } from "@/mobile/api";
import { voiceNoteAsWav } from "@/mobile/voice";
import type { TKey } from "@/lib/i18n";
import type { NavStyle } from "@/state/routes";
import { useAppState, useDispatch, useI18n, useNav, useToast } from "@/state/store";
import { Button, IconButton } from "@/ui/Button";
import { Flag } from "@/ui/Flag";
import { WhatsAppIcon } from "@/ui/Icons";
import { EASE_OUT, FLIP_RTL } from "@/ui/motion";
import { Avatar } from "../explore/shared";
import { applicationInfo, StatusProgress } from "../services/status";

/** Distance from the bottom edge to the top of each navigation bar, so the composer always clears it. */
const NAV_CLEARANCE: Record<NavStyle, number> = { orbit: 106, capsule: 80, ticket: 86 };

const QUICK_REPLIES: TKey[] = [
  "chat.quick.visa",
  "chat.quick.booking",
  "chat.quick.umrah",
  "chat.quick.call",
];
const MAX_MEDIA_BYTES = 2 * 1024 * 1024;

type MediaKind = "photo" | "voice";
type ActiveRecording = {
  recorder: MediaRecorder;
  stream: MediaStream;
  chunks: BlobPart[];
  timer: number;
  startedAt: number;
  discard: boolean;
};

function ApprovalCard() {
  const { t, L } = useI18n();
  const { applications } = useAppState();
  const { push } = useNav();
  const application = applications.find((a) => a.id === "ap-egypt") ?? applications[0];
  if (!application) return null;
  const info = applicationInfo(application);
  return (
    <div className="mt-2.5 rounded-2xl border border-white/10 bg-ink-850/80 p-3">
      <div className="flex items-center gap-2.5">
        <Flag code={info.flag} className="size-7" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold">{L(info.title)}</p>
          <p className="text-[11.5px] text-fg-subtle" dir="ltr">
            {application.ref}
          </p>
        </div>
      </div>
      <div className="mt-3">
        <StatusProgress status={application.status} />
      </div>
      <button
        type="button"
        onClick={() => push({ name: "applicationStatus", id: application.id })}
        className="mt-3 h-9 w-full rounded-xl bg-white/[0.08] text-[13px] font-semibold text-orange-200 transition-colors hover:bg-white/[0.12]"
      >
        {t("chat.card.cta")}
      </button>
    </div>
  );
}

function MessageMedia({ kind, route }: { kind: MediaKind; route: string }) {
  const { L } = useI18n();
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    let objectUrl = "";
    void apiBlob(route)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => active && setFailed(true));
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [route]);

  if (failed)
    return (
      <p className="mt-2 text-xs text-red-200" role="status">
        {L({ en: "This attachment is unavailable.", ar: "هذا الملف المرفق غير متاح." })}
      </p>
    );
  if (!url)
    return (
      <span
        className="mt-2 block h-10 w-44 animate-pulse rounded-xl bg-white/10"
        aria-label={L({ en: "Loading attachment", ar: "جارٍ تحميل الملف المرفق" })}
      />
    );
  if (kind === "photo") {
    return (
      <img
        className="mt-2 max-h-60 max-w-full rounded-xl object-contain"
        src={url}
        alt={L({ en: "Photo shared with the travel desk", ar: "صورة تمت مشاركتها مع مكتب السفر" })}
      />
    );
  }
  return (
    <div className="mt-2 min-w-[min(240px,66vw)]">
      <p className="mb-1 text-[11px] font-medium text-fg-subtle">
        {L({ en: "Voice note", ar: "رسالة صوتية" })}
      </p>
      <audio
        controls
        preload="none"
        src={url}
        className="h-10 w-full"
        aria-label={L({ en: "Play voice note", ar: "تشغيل الرسالة الصوتية" })}
      />
    </div>
  );
}

function Bubble({ message }: { message: ChatMessage }) {
  const { t, L, clock, date } = useI18n();
  const mine = message.from === "user";
  const body =
    message.text ??
    (message.key
      ? t(
          message.key,
          message.dateParam
            ? { date: date(message.dateParam, { day: "numeric", month: "long" }) }
            : undefined,
        )
      : "");
  return (
    <motion.li
      initial={{ opacity: 0, y: 10, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.35, ease: EASE_OUT }}
      className={cn("flex flex-col", mine ? "items-end" : "items-start")}
    >
      <div
        className={cn(
          "max-w-[80%] px-4 py-2.5 text-[14.5px] leading-relaxed",
          mine
            ? "rounded-[20px] rounded-ee-[6px] bg-brand-blue text-white"
            : "rounded-[20px] rounded-es-[6px] bg-white/[0.07] text-fg",
        )}
      >
        {body && (
          <p dir={message.text ? "auto" : undefined} className="whitespace-pre-line">
            {body}
          </p>
        )}
        {message.media && <MessageMedia kind={message.media.kind} route={message.media.route} />}
        {message.card === "approval" && <ApprovalCard />}
      </div>
      <span className="mt-1 flex items-center gap-1 px-1 text-[11px] text-fg-subtle">
        {clock(new Date(message.at))}
        {mine &&
          (message.read ? (
            <CheckCheck className="size-3.5 text-sky" aria-label={t("chat.read")} />
          ) : (
            <Check className="size-3.5" aria-hidden />
          ))}
      </span>
    </motion.li>
  );
}

function Typing() {
  const { t } = useI18n();
  return (
    <motion.li
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      className="flex items-start"
      aria-label={t("chat.typing")}
    >
      <div className="flex gap-1 rounded-[20px] rounded-es-[6px] bg-white/[0.07] px-4 py-3.5">
        {[0, 1, 2].map((dot) => (
          <motion.span
            key={dot}
            className="size-2 rounded-full bg-fg-muted"
            animate={{ y: [0, -4, 0], opacity: [0.5, 1, 0.5] }}
            transition={{ duration: 0.9, repeat: Infinity, delay: dot * 0.15 }}
          />
        ))}
      </div>
    </motion.li>
  );
}

type LiveConversation = {
  messages: ChatMessage[];
  controls?: ReactNode;
  empty?: string;
  action?: { label: string; run: () => void };
  send?: (body: string) => Promise<void>;
  sendMedia?: (kind: MediaKind, file: File) => Promise<void>;
};

export function SupportScreen({ live }: { live?: LiveConversation } = {}) {
  const { t, L } = useI18n();
  const { chat, agentTyping, tab, stack, navStyle } = useAppState();
  const dispatch = useDispatch();
  const toast = useToast();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [mediaBusy, setMediaBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const activeRecording = useRef<ActiveRecording | null>(null);
  const recordingRequest = useRef<AbortController | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const messages = live?.messages ?? chat;
  const typing = !live && agentTyping;
  const tail = messages.at(-1)?.id;
  const visible = tab === "support" && stack.length === 0;
  const clearance = NAV_CLEARANCE[navStyle];

  const stopRecording = (discard = false) => {
    const active = activeRecording.current;
    if (!active) return;
    active.discard = discard;
    if (active.recorder.state !== "inactive") active.recorder.stop();
  };

  useEffect(
    () => () => {
      recordingRequest.current?.abort();
      const active = activeRecording.current;
      if (!active) return;
      active.discard = true;
      window.clearInterval(active.timer);
      active.stream.getTracks().forEach((track) => track.stop());
      if (active.recorder.state !== "inactive") active.recorder.stop();
    },
    [],
  );

  const upload = async (kind: MediaKind, file: File) => {
    if (!live?.sendMedia || mediaBusy) return;
    if (file.size > MAX_MEDIA_BYTES) {
      setError(L({ en: "Choose a file under 2 MB.", ar: "اختر ملفاً أصغر من ٢ ميغابايت." }));
      return;
    }
    setMediaBusy(true);
    setError("");
    try {
      await live.sendMedia(kind, file);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : L({
              en: "Could not send the attachment. Try again.",
              ar: "تعذّر إرسال الملف. حاول مرة أخرى.",
            }),
      );
    } finally {
      setMediaBusy(false);
    }
  };

  const startRecording = async () => {
    if (!live?.sendMedia || mediaBusy || recordingRequest.current || activeRecording.current) return;
    if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) {
      setError(
        L({
          en: "Voice recording is not available on this device. You can send a photo or type a message.",
          ar: "تسجيل الصوت غير متاح على هذا الجهاز. يمكنك إرسال صورة أو كتابة رسالة.",
        }),
      );
      return;
    }
    const request = new AbortController();
    recordingRequest.current = request;
    setError("");
    setMediaBusy(true);
    let stream: MediaStream | undefined;
    try {
      const captureStream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      stream = captureStream;
      if (request.signal.aborted) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((type) =>
        MediaRecorder.isTypeSupported(type),
      );
      const recorder = new MediaRecorder(captureStream, mimeType ? { mimeType } : undefined);
      const active: ActiveRecording = {
        recorder,
        stream: captureStream,
        chunks: [],
        timer: 0,
        startedAt: Date.now(),
        discard: false,
      };
      recorder.addEventListener("dataavailable", (event) => {
        if (event.data.size) active.chunks.push(event.data);
      });
      recorder.addEventListener("error", () => {
        active.discard = true;
        window.clearInterval(active.timer);
        captureStream.getTracks().forEach((track) => track.stop());
        activeRecording.current = null;
        setRecording(false);
        setError(
          L({
            en: "Recording stopped unexpectedly. Please try again.",
            ar: "توقف التسجيل بشكل غير متوقع. حاول مرة أخرى.",
          }),
        );
      });
      recorder.addEventListener("stop", () => {
        window.clearInterval(active.timer);
        captureStream.getTracks().forEach((track) => track.stop());
        activeRecording.current = null;
        setRecording(false);
        if (active.discard) return;
        setMediaBusy(true);
        setError("");
        void voiceNoteAsWav(new Blob(active.chunks, { type: recorder.mimeType || "audio/webm" }))
          .then((file) => upload("voice", file))
          .catch((failure: unknown) =>
            setError(
              failure instanceof Error
                ? failure.message
                : L({
                    en: "Could not prepare the voice note. Record it again.",
                    ar: "تعذّر تجهيز الرسالة الصوتية. سجّلها مرة أخرى.",
                  }),
            ),
          )
          .finally(() => setMediaBusy(false));
      });
      recorder.start();
      active.timer = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - active.startedAt) / 1000);
        setRecordingSeconds(elapsed);
        if (elapsed >= 45 && recorder.state !== "inactive") recorder.stop();
      }, 250);
      activeRecording.current = active;
      setRecordingSeconds(0);
      setError("");
      setRecording(true);
    } catch (failure) {
      stream?.getTracks().forEach((track) => track.stop());
      if (request.signal.aborted) return;
      const denied =
        failure instanceof DOMException &&
        ["NotAllowedError", "SecurityError"].includes(failure.name);
      setError(
        denied
          ? L({
              en: "Allow microphone access in your device settings to record a voice note.",
              ar: "اسمح باستخدام الميكروفون من إعدادات جهازك لتسجيل رسالة صوتية.",
            })
          : L({
              en: "The microphone could not be started. Check its permission and try again.",
              ar: "تعذّر تشغيل الميكروفون. تحقق من الإذن وحاول مرة أخرى.",
            }),
      );
    } finally {
      recordingRequest.current = null;
      if (!request.signal.aborted) setMediaBusy(false);
    }
  };

  useEffect(() => {
    if (visible && !live) dispatch({ type: "CHAT_SEEN" });
  }, [visible, live, chat.length, dispatch]);

  useEffect(() => {
    const element = scroller.current;
    if (element) element.scrollTo({ top: element.scrollHeight, behavior: "smooth" });
  }, [tail, typing, visible]);

  const send = async (value: string) => {
    const message = value.trim();
    if (!message || sending) return;
    if (!live) {
      dispatch({ type: "CHAT_SEND", text: message });
      setText((draft) => (draft.trim() === message ? "" : draft));
      return;
    }
    if (!live.send) return;
    setSending(true);
    setError("");
    try {
      await live.send(message);
      setText((draft) => (draft.trim() === message ? "" : draft));
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : L({ en: "Could not send. Try again.", ar: "تعذّر الإرسال. حاول مجدداً." }),
      );
    } finally {
      setSending(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send(text);
  };

  return (
    <section aria-label={t("nav.support")} className="absolute inset-0 flex flex-col bg-ink-900">
      <header className="relative z-10 border-b border-white/[0.06] bg-ink-900/85 px-4 pb-3 pt-[calc(var(--sat)+10px)] backdrop-blur-xl">
        <div className="flex items-center gap-3">
          {live ? (
            <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-[15px] bg-brand-blue">
              <LogoMark className="h-6 w-8" />
            </span>
          ) : (
            <span className="relative">
              <Avatar id={PHOTOS.mariam} alt={t("chat.agentName")} className="size-12" />
              <span
                aria-hidden
                className="absolute bottom-0 end-0 size-3.5 rounded-full bg-success ring-[3px] ring-ink-900"
              />
            </span>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-[16px] font-semibold">
              {live ? (
                L({ en: "Travel desk", ar: "مكتب السفر" })
              ) : (
                <>
                  {t("chat.agentName")}{" "}
                  <span className="text-[13px] font-medium text-fg-muted">
                    · {t("chat.agentRole")}
                  </span>
                </>
              )}
            </p>
            <p
              className={cn("text-[12.5px]", agentTyping ? "text-orange-300" : "text-success")}
              aria-live="polite"
            >
              {live ? t("brand.full") : typing ? t("chat.typing") : t("chat.online")}
            </p>
          </div>
          <a
            href={CONTACT.phoneHref}
            aria-label={t("chat.callAria")}
            className="grid size-11 place-items-center rounded-full border border-white/10 bg-white/[0.05] transition-colors hover:bg-white/[0.09]"
          >
            <Phone className="size-5" />
          </a>
          <a
            href={CONTACT.whatsappHref}
            target="_blank"
            rel="noreferrer"
            aria-label={t("chat.whatsappAria")}
            className="grid size-11 place-items-center rounded-full bg-[#25D366]/15 text-[#5be38f] transition-colors hover:bg-[#25D366]/25"
          >
            <WhatsAppIcon className="size-5" />
          </a>
        </div>
      </header>

      <div
        ref={scroller}
        className="no-scrollbar relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-4"
        style={{ paddingBottom: clearance + 128 }}
      >
        <div className="mx-auto mt-5 flex max-w-[290px] flex-col items-center rounded-[22px] border border-white/[0.07] bg-white/[0.03] px-5 py-4 text-center">
          <LogoMark className="h-7 w-auto" />
          <p className="mt-3 text-[13px] font-semibold">{t("brand.full")}</p>
          <p className="mt-1 flex items-center gap-1.5 text-[12px] text-fg-muted">
            <Clock3 className="size-3.5" />
            {t("brand.hours")}
          </p>
        </div>
        {live?.controls}
        {live?.empty && (
          <p className="my-6 text-center text-sm text-fg-muted" role="status">
            {live.empty}
          </p>
        )}
        {!live && (
          <p className="my-5 text-center text-[11.5px] font-semibold uppercase tracking-[0.12em] text-fg-subtle">
            {t("chat.today")}
          </p>
        )}
        <ul className="space-y-3" aria-live="polite">
          {messages.map((message) => (
            <Bubble key={message.id} message={message} />
          ))}
          <AnimatePresence>{typing && <Typing />}</AnimatePresence>
        </ul>
      </div>

      <div
        className="absolute inset-x-0 z-20 px-3"
        style={{ bottom: `calc(var(--sab) + ${clearance}px)` }}
      >
        {error && (
          <p className="mb-2 rounded-xl bg-ink-900 px-3 py-2 text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        {live?.action && (
          <Button className="mb-2" block onClick={live.action.run}>
            {live.action.label}
          </Button>
        )}
        <div className="no-scrollbar -mx-3 mb-2.5 flex gap-2 overflow-x-auto px-3">
          {QUICK_REPLIES.map((key) => (
            <button
              key={key}
              type="button"
              disabled={Boolean(live && !live.action && (!live.send || sending))}
              onClick={() => (live?.action ? live.action.run() : void send(t(key)))}
              className="glass h-9 shrink-0 rounded-full px-3.5 text-[13px] font-medium text-fg transition-colors hover:bg-white/10"
            >
              {t(key)}
            </button>
          ))}
        </div>
        <form onSubmit={submit} className="flex items-center gap-2">
          <input
            ref={fileInput}
            type="file"
            accept="image/jpeg,image/png"
            className="sr-only"
            aria-label={t("chat.attach")}
            tabIndex={-1}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0];
              event.currentTarget.value = "";
              if (!file) return;
              if (!["image/jpeg", "image/png"].includes(file.type)) {
                setError(
                  L({ en: "Choose a JPEG or PNG photo.", ar: "اختر صورة بصيغة JPEG أو PNG." }),
                );
                return;
              }
              void upload("photo", file);
            }}
          />
          <IconButton
            label={t("chat.attach")}
            variant="glass"
            disabled={mediaBusy || recording || !live?.sendMedia}
            onClick={() => {
              if (live?.sendMedia) fileInput.current?.click();
              else if (live)
                toast(
                  L({
                    en: "Open a travel request to message the desk.",
                    ar: "افتح طلب سفر لمراسلة مكتب السفر.",
                  }),
                );
              else toast(t("chat.attachToast"));
            }}
          >
            {mediaBusy ? <LoaderCircle className="animate-spin" /> : <Paperclip />}
          </IconButton>
          <div className="glass flex h-12 min-w-0 flex-1 items-center rounded-full px-4 focus-within:border-brand-orange/60">
            <input
              value={text}
              disabled={Boolean(live && !live.send) || recording || mediaBusy}
              onChange={(event) => setText(event.target.value)}
              placeholder={t("chat.placeholder")}
              aria-label={t("chat.placeholder")}
              dir="auto"
              enterKeyHint="send"
              maxLength={1000}
              className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-fg-subtle focus-visible:outline-none"
            />
          </div>
          <AnimatePresence mode="popLayout" initial={false}>
            {recording ? (
              <motion.div
                key="recording"
                initial={{ opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.92 }}
                className="flex shrink-0 items-center gap-2 rounded-full border border-red-300/15 bg-red-400/10 px-2 py-1.5"
                role="group"
                aria-label={L({
                  en: "Voice recording controls",
                  ar: "عناصر التحكم في التسجيل الصوتي",
                })}
              >
                <span aria-hidden className="size-2 animate-pulse rounded-full bg-red-300" />
                <span
                  className="min-w-10 text-center text-xs font-semibold tabular-nums text-red-100"
                  aria-live="off"
                >
                  {recordingSeconds}s
                </span>
                <IconButton
                  size="sm"
                  label={L({ en: "Discard recording", ar: "إلغاء التسجيل" })}
                  variant="glass"
                  onClick={() => stopRecording(true)}
                >
                  <X />
                </IconButton>
                <IconButton
                  size="sm"
                  label={L({ en: "Stop and send voice note", ar: "إيقاف التسجيل وإرساله" })}
                  variant="glass"
                  onClick={() => stopRecording()}
                >
                  <Square />
                </IconButton>
              </motion.div>
            ) : text.trim() ? (
              <motion.button
                key="send"
                type="submit"
                disabled={sending || mediaBusy}
                aria-label={t("chat.send")}
                initial={{ scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.6, opacity: 0 }}
                whileTap={{ scale: 0.9 }}
                className="grid size-12 shrink-0 place-items-center rounded-full bg-brand-orange text-ink-950"
              >
                <SendHorizontal className={cn("size-5", FLIP_RTL)} />
              </motion.button>
            ) : (
              <motion.button
                key="mic"
                type="button"
                disabled={mediaBusy}
                aria-label={t("chat.voice")}
                onClick={() =>
                  live?.sendMedia
                    ? void startRecording()
                    : toast(
                        live
                          ? L({
                              en: "Open a travel request to message the desk.",
                              ar: "افتح طلب سفر لمراسلة مكتب السفر.",
                            })
                          : t("chat.voiceToast"),
                      )
                }
                initial={{ scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.6, opacity: 0 }}
                whileTap={{ scale: 0.9 }}
                className="glass grid size-12 shrink-0 place-items-center rounded-full text-fg"
              >
                {mediaBusy ? (
                  <LoaderCircle className="size-5 animate-spin" />
                ) : (
                  <Mic className="size-5" />
                )}
              </motion.button>
            )}
          </AnimatePresence>
        </form>
      </div>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[220px] bg-[linear-gradient(0deg,#081226_45%,rgba(8,18,38,0))]"
      />
    </section>
  );
}
