import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Camera, LoaderCircle } from "lucide-react";
import { api, apiBlob } from "./api";
import { mediaFeedback, prepareBrowserPhoto, selectAndroidPhoto, usesAndroidMedia } from "./media";
import { useText } from "./ui";

const ProfilePhoto = createContext({
  src: null as string | null,
  loading: false,
  loadFailed: false,
  setPhoto: (_photo: Blob | null) => {},
  reload: () => {},
});

export function useProfilePhoto() {
  return useContext(ProfilePhoto);
}

export function ProfilePhotoProvider({ email, children }: { email: string | null; children: ReactNode }) {
  const [result, setResult] = useState<{ email: string | null; photo: Blob | null; failed?: boolean } | null>(null);
  const [image, setImage] = useState<{ photo: Blob; url: string } | null>(null);
  const [attempt, setAttempt] = useState(0);
  const current = result?.email === email ? result : null;
  const photo = current?.photo;
  const src = image && image.photo === photo ? image.url : null;

  useEffect(() => {
    if (!email) {
      setResult(null);
      return;
    }
    let active = true;
    void apiBlob("profile/photo")
      .then((content) => {
        if (active) setResult({ email, photo: content.size ? content : null });
      })
      .catch(() => {
        if (active) setResult({ email, photo: null, failed: true });
      });
    return () => {
      active = false;
    };
  }, [attempt, email]);

  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setImage({ photo, url });
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  function reload() {
    setResult(null);
    setAttempt(value => value + 1);
  }

  function setPhoto(photo: Blob | null) {
    setResult({ email, photo });
  }

  return (
    <ProfilePhoto.Provider value={{ src, loading: Boolean(email && !current), loadFailed: Boolean(current?.failed), setPhoto, reload }}>
      {children}
    </ProfilePhoto.Provider>
  );
}

export function ProfileAvatar({ name }: { name: string }) {
  const t = useText();
  const input = useRef<HTMLInputElement>(null);
  const { src, loading, loadFailed, setPhoto, reload } = useProfilePhoto();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = loading || busy;
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join("").toLocaleUpperCase();

  async function save(prepare: () => Promise<File | null>) {
    setError("");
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

  const feedback = error || (loadFailed && !src && t("Could not load your profile photo.", "تعذّر تحميل صورة ملفك الشخصي."));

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
            if (!file || pending) return;
            void save(() => prepareBrowserPhoto(file, true)).finally(() => (field.value = ""));
          }}
        />
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (usesAndroidMedia) void save(() => selectAndroidPhoto(true));
            else input.current?.click();
          }}
          aria-label={t("Change profile photo", "غيّر صورة ملفك الشخصي")}
          className="absolute -bottom-0.5 end-0 grid size-10 place-items-center rounded-full bg-brand-orange text-ink-950 ring-4 ring-ink-900 disabled:opacity-60"
        >
          {pending ? <LoaderCircle className="size-4 animate-spin" /> : <Camera className="size-4" />}
        </button>
      </div>
      {src && (
        <button type="button" disabled={pending} className="mt-3 min-h-9 text-xs font-medium text-orange-300" onClick={() => void remove()}>
          {t("Remove photo", "أزل الصورة")}
        </button>
      )}
      {feedback && <p role="alert" className="mt-3 max-w-sm text-sm text-fg-muted">{feedback}
        {loadFailed && <button type="button" className="ms-2 underline" onClick={() => { setError(""); reload(); }}>{t("Try again", "حاول مجدداً")}</button>}
      </p>}
    </div>
  );
}
