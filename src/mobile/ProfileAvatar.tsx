import { useEffect, useRef, useState } from "react";
import { Camera, LoaderCircle, UserRound } from "lucide-react";
import { api, apiBlob } from "./api";
import { useText } from "./ui";

async function preparePhoto(file: File) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const size = Math.min(image.naturalWidth, image.naturalHeight);
    if (!size || image.naturalWidth * image.naturalHeight > 48_000_000) {
      throw new Error("Unsupported image dimensions");
    }
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = Math.min(size, 384);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("Could not open photo");
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(
      image,
      (image.naturalWidth - size) / 2,
      (image.naturalHeight - size) / 2,
      size,
      size,
      0,
      0,
      canvas.width,
      canvas.height,
    );
    const content = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.86));
    if (!content) throw new Error("Could not prepare photo");
    return content;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function ProfileAvatar() {
  const t = useText();
  const input = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);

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
  }, []);

  useEffect(() => {
    const url = photo ? URL.createObjectURL(photo) : null;
    setSrc(url);
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [photo]);

  async function save(file: File) {
    setError("");
    setLoadFailed(false);
    if (file.size > 20 * 1024 * 1024) {
      setError(t("Choose a photo under 20 MB.", "اختر صورة أصغر من ٢٠ ميغابايت."));
      return;
    }
    setBusy(true);
    try {
      const content = await preparePhoto(file).catch(() => null);
      if (!content) {
        setError(t("This photo could not be opened. Try a JPEG or PNG.", "تعذّر فتح الصورة. جرّب صورة بصيغة JPEG أو PNG."));
        return;
      }
      const data = new FormData();
      data.set("photo", content, "profile-photo.jpg");
      await api("profile/photo/update", data);
      setPhoto(content);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t("Could not save your photo.", "تعذّر حفظ صورتك."));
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
            <UserRound aria-hidden className="size-12 text-white" />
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
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = "";
            if (file && !busy) void save(file);
          }}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => input.current?.click()}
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
      {feedback && <p role="alert" className="mt-3 max-w-sm text-sm text-danger">{feedback}</p>}
    </div>
  );
}
