import { useEffect, useRef, useState } from "react";
import { Camera, LoaderCircle } from "lucide-react";
import { api, apiBlob } from "./api";
import { mediaFeedback, prepareBrowserPhoto, selectAndroidPhoto, usesAndroidMedia } from "./media";
import { useText } from "./ui";

export function ProfileAvatar({ name }: { name: string }) {
  const t = useText();
  const input = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join("").toLocaleUpperCase();

  useEffect(() => {
    let active = true;
    void apiBlob("profile/photo")
      .then((content) => {
        if (active && content.size) setPhoto(content);
      })
      .catch(() => {
        if (active) setLoadFailed(true);
      })
      .finally(() => {
        if (active) setBusy(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  useEffect(() => {
    const url = photo ? URL.createObjectURL(photo) : null;
    setSrc(url);
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [photo]);

  async function save(prepare: () => Promise<File | null>) {
    setError("");
    setLoadFailed(false);
    setBusy(true);
    try {
      const content = await prepare();
      if (!content) return;
      const data = new FormData();
      data.set("photo", content, "profile-photo.jpg");
      await api("profile/photo/update", data);
      setPhoto(content);
    } catch (failure) {
      const { en, ar } = mediaFeedback(failure, "photo");
      setError(t(en, ar));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await api("profile/photo/remove", {});
      setPhoto(null);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t("Could not remove your photo.", "تعذّر إزالة صورتك."));
    } finally {
      setBusy(false);
    }
  }

  const feedback = error || (loadFailed && t("Could not load your profile photo.", "تعذّر تحميل صورة ملفك الشخصي."));

  return (
    <div className="flex flex-col items-center">
      <div className="relative">
        <span aria-hidden className="absolute -inset-1.5 rounded-full bg-[conic-gradient(from_210deg,#f36324,#ffb27a,#164589,#f36324)]" />
        <span className="relative grid size-[96px] place-items-center overflow-hidden rounded-full bg-brand-blue ring-4 ring-ink-900">
          {src ? (
            <img src={src} alt={t("Your profile photo", "صورة ملفك الشخصي")} className="size-full object-cover" />
          ) : (
            <span aria-hidden className="text-3xl font-semibold text-white">{initials}</span>
          )}
        </span>
        <input
          ref={input}
          type="file"
          accept="image/*"
          aria-label={t("Choose profile photo", "اختر صورة ملفك الشخصي")}
          className="sr-only"
          tabIndex={-1}
          onChange={(event) => {
            const field = event.currentTarget;
            const file = field.files?.[0];
            if (!file || busy) return;
            void save(() => prepareBrowserPhoto(file, true)).finally(() => (field.value = ""));
          }}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            if (usesAndroidMedia) void save(() => selectAndroidPhoto(true));
            else input.current?.click();
          }}
          aria-label={t("Change profile photo", "غيّر صورة ملفك الشخصي")}
          className="absolute -bottom-0.5 end-0 grid size-10 place-items-center rounded-full bg-brand-orange text-ink-950 ring-4 ring-ink-900 disabled:opacity-60"
        >
          {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Camera className="size-4" />}
        </button>
      </div>
      {photo && (
        <button type="button" disabled={busy} className="mt-3 min-h-9 text-xs font-medium text-orange-300" onClick={() => void remove()}>
          {t("Remove photo", "أزل الصورة")}
        </button>
      )}
      {feedback && <p role="alert" className="mt-3 max-w-sm text-sm text-fg-muted">{feedback}
        {loadFailed && <button type="button" className="ms-2 underline" onClick={() => {
          setLoadFailed(false);
          setBusy(true);
          setAttempt(value => value + 1);
        }}>{t("Try again", "حاول مجدداً")}</button>}
      </p>}
    </div>
  );
}
