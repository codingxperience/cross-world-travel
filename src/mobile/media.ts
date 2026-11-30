import { Capacitor, registerPlugin } from "@capacitor/core";
import { ApiError } from "./api";
import { voiceNoteAsWav } from "./voice";

type Kind = "photo" | "voice";
type NativeMediaFile = { base64?: string };
type VoiceCapture = { finish(): Promise<File>; cancel(): void };

const nativeMedia = registerPlugin<{
  pickPhoto(options: { profile: boolean }): Promise<NativeMediaFile | undefined>;
  startVoice(): Promise<void>;
  finishVoice(): Promise<NativeMediaFile>;
  cancelVoice(): Promise<void>;
}>("TravelMedia");

export const usesAndroidMedia = Capacitor.getPlatform() === "android";
const MAX_FILE_BYTES = 2 * 1024 * 1024;

class MediaIssue extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}

function deadline<T>(work: Promise<T>, ms: number, code: string) {
  let timer: number | undefined;
  const expired = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new MediaIssue(code)), ms);
  });
  return Promise.race([work, expired]).finally(() => window.clearTimeout(timer));
}

function nativeFile(base64: string, name: string, type: string) {
  if (base64.length > Math.ceil(MAX_FILE_BYTES / 3) * 4) throw new MediaIssue("MEDIA_SIZE");
  const binary = atob(base64);
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
  return new File([bytes], name, { type });
}

export async function selectAndroidPhoto(profile: boolean) {
  const result = await deadline(nativeMedia.pickPhoto({ profile }), 120_000, "PHOTO_TIMEOUT");
  return result?.base64 ? nativeFile(result.base64, "photo.jpg", "image/jpeg") : null;
}

export async function prepareBrowserPhoto(file: File, profile: boolean, maxBytes = MAX_FILE_BYTES, minEdge = 1) {
  if (file.size > 32 * 1024 * 1024) throw new MediaIssue("PHOTO_SIZE");
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    await deadline(new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new MediaIssue("PHOTO_UNREADABLE"));
      image.src = url;
    }), 12_000, "PHOTO_TIMEOUT");
    const width = image.naturalWidth;
    const height = image.naturalHeight;
    if (!width || !height || width * height > 48_000_000) throw new MediaIssue("PHOTO_SIZE");
    if (Math.min(width, height) < minEdge) throw new MediaIssue("PHOTO_TOO_SMALL");
    const side = Math.min(width, height);
    const scale = Math.min(1, (profile ? 384 : 1600) / (profile ? side : Math.max(width, height)));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round((profile ? side : width) * scale));
    canvas.height = Math.max(1, Math.round((profile ? side : height) * scale));
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new MediaIssue("PHOTO_UNREADABLE");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
      image, profile ? (width - side) / 2 : 0, profile ? (height - side) / 2 : 0,
      profile ? side : width, profile ? side : height, 0, 0, canvas.width, canvas.height,
    );
    const jpeg = (quality: number) => deadline(
      new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality)),
      8_000, "PHOTO_TIMEOUT",
    );
    let content = await jpeg(0.84);
    if (content && content.size > maxBytes) content = await jpeg(0.68);
    if (!content) throw new MediaIssue("PHOTO_UNREADABLE");
    if (content.size > maxBytes) throw new MediaIssue("MEDIA_SIZE");
    return new File([content], "photo.jpg", { type: "image/jpeg" });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function beginVoiceCapture(): Promise<VoiceCapture> {
  if (usesAndroidMedia) {
    await nativeMedia.startVoice();
    return {
      async finish() {
        const result = await deadline(nativeMedia.finishVoice(), 8_000, "VOICE_TIMEOUT");
        if (!result.base64) throw new MediaIssue("VOICE_SHORT");
        return nativeFile(result.base64, "voice-note.wav", "audio/wav");
      },
      cancel() {
        void nativeMedia.cancelVoice().catch(() => {});
      },
    };
  }
  if (!navigator.mediaDevices?.getUserMedia || !globalThis.MediaRecorder) {
    throw new MediaIssue("VOICE_UNAVAILABLE");
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  const release = () => stream.getTracks().forEach((track) => track.stop());
  try {
    const mime = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((type) =>
      MediaRecorder.isTypeSupported(type),
    );
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    const chunks: BlobPart[] = [];
    recorder.addEventListener("dataavailable", (event) => {
      if (event.data.size) chunks.push(event.data);
    });
    const recorded = new Promise<Blob>((resolve, reject) => {
      recorder.addEventListener("stop", () => {
        release();
        resolve(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }));
      }, { once: true });
      recorder.addEventListener("error", () => {
        release();
        reject(new MediaIssue("VOICE_UNAVAILABLE"));
      }, { once: true });
    });
    void recorded.catch(() => {});
    recorder.start();
    const stop = () => {
      if (recorder.state !== "inactive") recorder.stop();
    };
    return {
      async finish() {
        stop();
        try {
          return await deadline(recorded.then(voiceNoteAsWav), 12_000, "VOICE_TIMEOUT");
        } finally {
          release();
        }
      },
      cancel() {
        stop();
        release();
      },
    };
  } catch (error) {
    release();
    throw error;
  }
}

export function mediaFeedback(error: unknown, kind: Kind) {
  if (error instanceof ApiError) return { en: error.message, ar: error.message };
  const code = error && typeof error === "object" && "code" in error ? error.code : null;
  if (code === "MIC_PERMISSION" || (error instanceof DOMException && ["NotAllowedError", "SecurityError"].includes(error.name))) {
    return { en: "Allow microphone access for Cross World in your phone settings.", ar: "اسمح لتطبيق كروس وورلد باستخدام الميكروفون من الإعدادات." };
  }
  if (code === "VOICE_SHORT") return { en: "Hold the recording a little longer and try again.", ar: "سجّل لوقت أطول قليلاً وحاول مجدداً." };
  if (code === "VOICE_ENDED") return { en: "Recording ended when the app left the foreground. Try again.", ar: "توقف التسجيل عندما غادرت التطبيق. حاول مرة أخرى." };
  if (code === "PHOTO_SIZE" || code === "MEDIA_SIZE") return { en: "That photo is too large to prepare. Choose a smaller copy.", ar: "حجم الصورة كبير جداً. اختر نسخة أصغر." };
  if (code === "PHOTO_TIMEOUT") return { en: "Opening the photo took too long. If it is in the cloud, download it to your phone first.", ar: "استغرق فتح الصورة وقتاً طويلاً. إذا كانت محفوظة في السحابة، نزّلها إلى هاتفك أولاً." };
  if (code === "VOICE_TIMEOUT") return { en: "The voice note took too long to prepare. Record a shorter note.", ar: "استغرق تجهيز الرسالة الصوتية وقتاً طويلاً. سجّل رسالة أقصر." };
  return kind === "photo"
    ? { en: "Could not open that photo. Try a photo saved on this device.", ar: "تعذّر فتح الصورة. جرّب صورة محفوظة على هذا الجهاز." }
    : { en: "Could not prepare the voice note. Try recording again.", ar: "تعذّر تجهيز الرسالة الصوتية. أعد التسجيل." };
}
