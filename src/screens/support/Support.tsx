import { AnimatePresence, motion } from "motion/react";
import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Check,
  CheckCheck,
  Clock3,
  LoaderCircle,
  Mail,
  ArrowUpRight,
  Mic,
  Paperclip,
  Phone,
  SendHorizontal,
  Square,
  X,
} from "lucide-react";
import { LogoMark } from "@/brand/Logo";
import { CONTACT } from "@/data/contact";
import type { ChatMessage } from "@/data/types";
import { cn } from "@/lib/cn";
import { toIso } from "@/lib/dates";
import { PHOTOS } from "@/lib/images";
import { apiBlob } from "@/mobile/api";
import { ApprovalPdfLink } from "@/mobile/ApprovalPdfLink";
import {
  beginVoiceCapture,
  mediaFeedback,
  prepareBrowserPhoto,
  selectAndroidPhoto,
  usesAndroidMedia,
} from "@/mobile/media";
import type { TKey } from "@/lib/i18n";
import type { NavStyle } from "@/state/routes";
import { useAppState, useDispatch, useI18n, useNav, useToast } from "@/state/store";
import { Button, IconButton } from "@/ui/Button";
import { Flag } from "@/ui/Flag";
import { WhatsAppIcon } from "@/ui/Icons";
import { EASE_OUT, FLIP_RTL } from "@/ui/motion";
import { Avatar } from "../explore/shared";
import { applicationInfo, StatusProgress } from "../services/status";
import { StatusCard } from "./StatusCard";

/** Distance from the bottom edge to the top of each navigation bar, so the composer always clears it. */
const NAV_CLEARANCE: Record<NavStyle, number> = { orbit: 106, capsule: 80, ticket: 86 };
const ukHour = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "numeric", hourCycle: "h23" });

function duringDeskHours() {
  const hour = Number(ukHour.format(new Date()));
  return hour >= 9 && hour < 21;
}

const QUICK_REPLIES: TKey[] = [
  "chat.quick.visa",
  "chat.quick.booking",
  "chat.quick.umrah",
  "chat.quick.call",
];
type MediaKind = "photo" | "voice";
type MediaWork = { kind: MediaKind; stage: "preparing" | "uploading" };
type ActiveRecording = {
  capture: Awaited<ReturnType<typeof beginVoiceCapture>>;
  timer: number;
};

const MEDIA_STATUS = {
  photo: {
    preparing: { en: "Preparing photo…", ar: "جارٍ تجهيز الصورة…" },
    uploading: { en: "Sending photo…", ar: "جارٍ إرسال الصورة…" },
  },
  voice: {
    preparing: { en: "Preparing voice note…", ar: "جارٍ تجهيز الرسالة الصوتية…" },
    uploading: { en: "Sending voice note…", ar: "جارٍ إرسال الرسالة الصوتية…" },
  },
};

function ApprovalCard() {
  const { t, L } = useI18n();
  const { applications } = useAppState();
  const { push } = useNav();
  const application = applications.find((a) => a.id === "ap-egypt") ?? applications[0];
  if (!application) return null;
  const info = applicationInfo(application);
  return (
    <StatusCard
      icon={<Flag code={info.flag} className="size-7" />}
      title={L(info.title)}
      reference={application.ref}
      progress={<StatusProgress status={application.status} />}
      action={t("chat.card.cta")}
      onOpen={() => push({ name: "applicationStatus", id: application.id })}
    />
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

type ConversationMessage = ChatMessage & { statusCard?: ReactNode };

function Bubble({ message }: { message: ConversationMessage }) {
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
        {message.media && (message.media.kind === "pdf"
          ? <ApprovalPdfLink route={message.media.route} />
          : <MessageMedia kind={message.media.kind} route={message.media.route} />)}
        {message.card === "approval" && <ApprovalCard />}
        {message.statusCard}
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
  messages: ConversationMessage[];
  statusSummary?: ReactNode;
  statusKey?: string;
  controls?: ReactNode;
  empty?: string;
  action?: { label: string; run: () => void };
  send?: (body: string) => Promise<void>;
  sendMedia?: (kind: MediaKind, file: File) => Promise<void>;
};

export function SupportScreen({ live }: { live?: LiveConversation } = {}) {
  const { t, L, date } = useI18n();
  const { chat, agentTyping, tab, stack, navStyle } = useAppState();
  const dispatch = useDispatch();
  const toast = useToast();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [mediaWork, setMediaWork] = useState<MediaWork | null>(null);
  const mediaLock = useRef(false);
  const mounted = useRef(false);
  const mediaBusy = mediaWork !== null;
  const [recording, setRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [deskOpen, setDeskOpen] = useState(duringDeskHours);
  const fileInput = useRef<HTMLInputElement>(null);
  const activeRecording = useRef<ActiveRecording | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const messages = live?.messages ?? chat;
  const typing = !live && agentTyping;
  const tail = messages.at(-1)?.id;
  const statusKey = live?.statusKey;
  const isLive = Boolean(live);
  const visible = tab === "support" && stack.length === 0;
  const clearance = NAV_CLEARANCE[navStyle];

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const active = activeRecording.current;
      if (!active) return;
      activeRecording.current = null;
      window.clearInterval(active.timer);
      active.capture.cancel();
    };
  }, []);

  const sendPrepared = async (kind: MediaKind, prepare: () => Promise<File | null>) => {
    if (!live?.sendMedia || mediaLock.current || activeRecording.current) return;
    mediaLock.current = true;
    setError("");
    setMediaWork({ kind, stage: "preparing" });
    try {
      const file = await prepare();
      if (!file || !mounted.current) return;
      setMediaWork({ kind, stage: "uploading" });
      await live.sendMedia(kind, file);
    } catch (failure) {
      if (mounted.current) setError(L(mediaFeedback(failure, kind)));
    } finally {
      mediaLock.current = false;
      if (mounted.current) setMediaWork(null);
    }
  };

  const stopRecording = (discard = false) => {
    const active = activeRecording.current;
    if (!active) return;
    activeRecording.current = null;
    window.clearInterval(active.timer);
    setRecording(false);
    if (discard) active.capture.cancel();
    else void sendPrepared("voice", () => active.capture.finish());
  };

  const startRecording = async () => {
    if (!live?.sendMedia || mediaLock.current || activeRecording.current) return;
    mediaLock.current = true;
    setError("");
    setMediaWork({ kind: "voice", stage: "preparing" });
    try {
      const capture = await beginVoiceCapture();
      if (!mounted.current) {
        capture.cancel();
        return;
      }
      const startedAt = Date.now();
      const timer = window.setInterval(() => {
        const elapsed = Math.min(45, Math.floor((Date.now() - startedAt) / 1000));
        setRecordingSeconds(elapsed);
        if (elapsed === 45) stopRecording();
      }, 250);
      activeRecording.current = { capture, timer };
      setRecordingSeconds(0);
      setRecording(true);
    } catch (failure) {
      if (mounted.current) setError(L(mediaFeedback(failure, "voice")));
    } finally {
      mediaLock.current = false;
      if (mounted.current) setMediaWork(null);
    }
  };

  useEffect(() => {
    if (visible && !live) dispatch({ type: "CHAT_SEEN" });
  }, [visible, live, chat.length, dispatch]);

  useEffect(() => {
    const element = scroller.current;
    if (element) element.scrollTo({ top: element.scrollHeight, behavior: "smooth" });
  }, [tail, typing, visible, statusKey]);

  useEffect(() => {
    if (!isLive) return;
    const update = () => setDeskOpen(duringDeskHours());
    window.addEventListener("focus", update);
    const timer = window.setInterval(update, 60_000);
    return () => {
      window.removeEventListener("focus", update);
      window.clearInterval(timer);
    };
  }, [isLive]);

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

  if (live && !live.send) {
    const links = [
      { href: CONTACT.whatsappHref, label: L({ en: "Message on WhatsApp", ar: "راسلنا عبر واتساب" }), icon: WhatsAppIcon },
      { href: CONTACT.phoneHref, label: L({ en: "Call the desk", ar: "اتصل بمكتب السفر" }), detail: CONTACT.phone, icon: Phone },
      { href: CONTACT.emailHref, label: L({ en: "Send an email", ar: "أرسل بريداً إلكترونياً" }), detail: CONTACT.email, icon: Mail },
    ];
    return (
      <section aria-label={t("nav.support")} className="absolute inset-0 overflow-y-auto bg-ink-900 px-5"
        style={{ paddingBlock: "calc(var(--sat) + 24px) calc(var(--sab) + " + clearance + "px)" }}>
        <div className="mx-auto max-w-lg md:pt-8">
          <h1 className="heading text-3xl">{L({ en: "Contact the Travel Desk", ar: "تواصل مع مكتب السفر" })}</h1>
          <p className="mt-2 text-sm leading-relaxed text-fg-muted">
            {L({ en: "Ask us about any service, even before you book. No sign-in needed.", ar: "اسألنا عن أي خدمة قبل الحجز، دون تسجيل الدخول." })}
          </p>
          <p className="mt-3 flex items-center gap-2 text-xs text-orange-300"><Clock3 size={15} />{t("brand.hours")}</p>
          <div className="my-5 divide-y divide-white/10 rounded-2xl border border-white/10 bg-ink-800">
            {links.map(({ href, label, detail, icon: Icon }) => (
              <a key={href} href={href} target={href.startsWith("https:") ? "_blank" : undefined} rel="noreferrer"
                className="flex items-center gap-3 p-4 hover:bg-white/5">
                <Icon className={cn("size-5 shrink-0", href === CONTACT.whatsappHref && "text-[#5be38f]")} />
                <span className="min-w-0 flex-1 text-sm font-semibold">{label}
                  {detail && <bdi dir="ltr" className="mt-1 block break-all text-xs font-normal text-fg-muted">{detail}</bdi>}
                </span>
                <ArrowUpRight size={16} className="text-fg-subtle" />
              </a>
            ))}
          </div>
          <p className="mb-3 text-sm text-fg-muted" role="status">{live.empty}</p>
          {live.action && <Button block variant="secondary" onClick={live.action.run}>{live.action.label}</Button>}
        </div>
      </section>
    );
  }

  return (
    <section aria-label={t("nav.support")} className="absolute inset-0 flex flex-col bg-ink-900 travel-support-screen">
      <header className="relative z-10 border-b border-white/[0.06] bg-ink-900/85 px-4 pb-3 pt-[calc(var(--sat)+10px)] backdrop-blur-xl travel-support-header">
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
              className={cn("text-[12.5px]", live && !deskOpen ? "text-fg-muted" : typing ? "text-orange-300" : "text-success")}
              aria-live="polite"
            >
              {live
                ? deskOpen
                  ? L({ en: "Replies can take a few minutes", ar: "قد يستغرق الرد بضع دقائق" })
                  : L({ en: "Outside desk hours", ar: "خارج ساعات عمل المكتب" })
                : typing ? t("chat.typing") : t("chat.online")}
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

      <div className="travel-support-workspace">
      <aside className="travel-support-sidebar">
        <div className="mx-auto mt-5 flex max-w-[290px] flex-col items-center rounded-[22px] border border-white/[0.07] bg-white/[0.03] px-5 py-4 text-center travel-support-brand">
          <LogoMark className="h-7 w-auto" />
          <p className="mt-3 text-[13px] font-semibold">{t("brand.full")}</p>
          <p className="mt-1 flex items-center gap-1.5 text-[12px] text-fg-muted">
            <Clock3 className="size-3.5" />
            {t("brand.hours")}
          </p>
          {live && <p className="mt-1 text-[11px] text-fg-muted">{L({ en: "Reply times vary with demand.", ar: "يختلف وقت الرد حسب عدد الطلبات." })}</p>}
        </div>
        {live?.controls}
      </aside>
      <div
        ref={scroller}
        className="no-scrollbar relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 travel-support-messages"
        style={{ paddingBottom: clearance + 128 }}
      >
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
          {messages.map((message, index) => {
            const day = toIso(new Date(message.at));
            const showDay = live && (!index || day !== toIso(new Date(messages[index - 1].at)));
            return (
              <Fragment key={message.id}>
                {showDay && <li className="py-2 text-center text-[11px] font-semibold uppercase tracking-wider text-fg-subtle">{day === toIso(new Date()) ? t("chat.today") : date(day, { day: "numeric", month: "short" })}</li>}
                <Bubble message={message} />
              </Fragment>
            );
          })}
          {live?.statusSummary && <li className="flex justify-start">{live.statusSummary}</li>}
          <AnimatePresence>{typing && <Typing />}</AnimatePresence>
        </ul>
      </div>

      <div
        className="absolute inset-x-0 z-20 px-3 travel-support-composer"
        style={{ bottom: `calc(var(--sab) + ${clearance}px)` }}
      >
        {error && (
          <p className="mb-2 rounded-xl bg-ink-900 px-3 py-2 text-sm text-danger" role="alert">
            {error}
          </p>
        )}
        {mediaWork && (
          <p className="mb-2 rounded-xl bg-ink-900 px-3 py-2 text-sm text-fg-muted" role="status">
            {L(MEDIA_STATUS[mediaWork.kind][mediaWork.stage])}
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
            accept="image/*"
            className="sr-only"
            aria-label={t("chat.attach")}
            tabIndex={-1}
            onChange={(event) => {
              const field = event.currentTarget;
              const file = field.files?.[0];
              if (!file) return;
              void sendPrepared("photo", () => prepareBrowserPhoto(file, false)).finally(() => {
                field.value = "";
              });
            }}
          />
          <IconButton
            label={t("chat.attach")}
            variant="glass"
            disabled={mediaBusy || recording || !live?.sendMedia}
            onClick={() => {
              if (usesAndroidMedia) void sendPrepared("photo", () => selectAndroidPhoto(false));
              else fileInput.current?.click();
            }}
          >
            {mediaWork?.kind === "photo" ? <LoaderCircle className="animate-spin" /> : <Paperclip />}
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
                {mediaWork?.kind === "voice" ? (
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
        className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-[220px] bg-[linear-gradient(0deg,#081226_45%,rgba(8,18,38,0))] travel-support-fade"
      />
      </div>
    </section>
  );
}
