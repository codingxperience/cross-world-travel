import { useMemo, useState } from "react";
import { Check, Search } from "lucide-react";
import { getCountries } from "libphonenumber-js/min";
import { cn } from "@/lib/cn";
import { useAppState, useDispatch, useI18n, useToast } from "@/state/store";
import { CountryFlag } from "@/ui/CountryFlag";
import { Sheet } from "@/ui/Overlay";
import { useText } from "./ui";

export function regionName(code: string, lang: string) {
  try {
    return new Intl.DisplayNames([lang], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** The country in the device's language settings, if it names one we support. */
function deviceRegion() {
  for (const tag of navigator.languages ?? [navigator.language]) {
    try {
      const region = new Intl.Locale(tag).region;
      if (region && getCountries().some((code) => code === region)) return region;
    } catch {
      // Ignore malformed language tags.
    }
  }
  return null;
}

function RegionRow({ code, name, selected, onSelect }: { code: string; name: string; selected: boolean; onSelect: () => void }) {
  return (
    <li>
      <button
        type="button"
        role="option"
        aria-selected={selected}
        onClick={onSelect}
        className={cn(
          "flex w-full items-center gap-3.5 rounded-2xl px-3 py-3 text-start transition-colors",
          selected ? "bg-brand-orange/12" : "hover:bg-white/[0.04]",
        )}
      >
        <CountryFlag code={code} className="size-7" />
        <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{name}</span>
        {selected && <Check aria-hidden className="size-5 text-orange-300" />}
      </button>
    </li>
  );
}

export function RegionSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useText();
  const { lang } = useI18n();
  const { region } = useAppState();
  const dispatch = useDispatch();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const suggested = useMemo(deviceRegion, []);
  const countries = useMemo(
    () =>
      getCountries()
        .map((code) => ({ code, name: regionName(code, lang), english: regionName(code, "en") }))
        .sort((a, b) => a.name.localeCompare(b.name, lang)),
    [lang],
  );
  const needle = query.trim().toLocaleLowerCase(lang);
  const matches = needle
    ? countries.filter((item) =>
        [item.name, item.english, item.code].some((value) => value.toLocaleLowerCase(lang).includes(needle)),
      )
    : countries;

  function choose(code: string) {
    dispatch({ type: "SET_REGION", region: code });
    toast(t(`Region set to ${regionName(code, "en")}`, `تم تعيين المنطقة إلى ${regionName(code, "ar")}`));
    setQuery("");
    onClose();
  }

  const title = t("Region", "المنطقة");
  return (
    <Sheet open={open} onClose={onClose} title={title} label={title} className="h-[90%]">
      <p className="text-[13.5px] leading-relaxed text-fg-muted">
        {t(
          "Choose where you live. We use it as the default country for phone numbers in your requests and account.",
          "اختر البلد الذي تقيم فيه. نستخدمه كبلد افتراضي لأرقام الهاتف في طلباتك وحسابك.",
        )}
      </p>
      <label className="sticky top-0 z-10 -mx-1 mt-4 flex h-12 items-center gap-2.5 rounded-2xl border border-white/10 bg-ink-850 px-4 focus-within:border-brand-orange/70">
        <Search aria-hidden className="size-[18px] text-fg-subtle" />
        <span className="sr-only">{t("Search countries", "ابحث عن البلدان")}</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("Search countries", "ابحث عن البلدان")}
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-fg-subtle focus-visible:outline-none"
          autoComplete="off"
        />
      </label>
      {!needle && suggested && suggested !== region && (
        <section className="mt-5">
          <h3 className="px-3 text-[12px] font-semibold uppercase tracking-[0.12em] text-fg-subtle">
            {t("Suggested for this device", "مقترح لهذا الجهاز")}
          </h3>
          <ul className="mt-1.5" role="listbox" aria-label={t("Suggested region", "المنطقة المقترحة")}>
            <RegionRow code={suggested} name={regionName(suggested, lang)} selected={false} onSelect={() => choose(suggested)} />
          </ul>
        </section>
      )}
      <ul className="mt-4 space-y-0.5" role="listbox" aria-label={title}>
        {matches.map((item) => (
          <RegionRow key={item.code} code={item.code} name={item.name} selected={item.code === region} onSelect={() => choose(item.code)} />
        ))}
      </ul>
      {!matches.length && (
        <p className="py-10 text-center text-[14px] text-fg-muted">{t("No country matches your search.", "لا يوجد بلد يطابق بحثك.")}</p>
      )}
    </Sheet>
  );
}
