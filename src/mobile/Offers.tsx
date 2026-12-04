import { BadgePercent, CalendarClock, Plane } from "lucide-react";
import { DESTINATIONS } from "@/data/destinations";
import { Button } from "@/ui/Button";
import { Img } from "@/ui/Img";
import { Badge, Card, EmptyState } from "@/ui/Misc";
import type { TravelOffer } from "./api";
import { useLoad } from "./Requests";
import { ProfilePage } from "./sections";
import { services, shortDate, useText } from "./ui";

function OfferCard({ offer, onRequest }: { offer: TravelOffer; onRequest: () => void }) {
  const t = useText();
  const arabic = t("en", "ar") === "ar";
  const photo = DESTINATIONS.find((place) => place.id === offer.image)?.image;
  const title = (arabic && offer.titleAr) || offer.title;
  const summary = (arabic && offer.summaryAr) || offer.summary;
  const label = (arabic && offer.labelAr) || offer.label;
  const price = offer.priceFrom
    ? new Intl.NumberFormat(arabic ? "ar" : "en-GB", { style: "currency", currency: offer.currency, maximumFractionDigits: 0 }).format(Number(offer.priceFrom))
    : null;

  return (
    <article className="flex flex-col overflow-hidden rounded-[26px] border border-white/[0.07] bg-ink-800 shadow-[0_26px_40px_-30px_rgba(0,0,0,0.9)]">
      <div className="relative h-[176px] shrink-0">
        {photo ? (
          <Img id={photo} alt="" width={420} height={176} className="absolute inset-0 size-full" />
        ) : (
          <span
            aria-hidden
            className="absolute inset-0 bg-[radial-gradient(120%_90%_at_85%_0%,rgba(243,99,36,0.55),transparent_55%),radial-gradient(90%_80%_at_0%_100%,rgba(22,69,137,0.9),transparent_70%),#0b1730]"
          >
            <Plane className="absolute end-8 top-1/2 size-20 -translate-y-1/2 text-white/10" strokeWidth={1} />
          </span>
        )}
        <span aria-hidden className="absolute inset-0 bg-[linear-gradient(180deg,rgba(5,11,23,0.35)_0%,rgba(5,11,23,0)_40%,rgba(11,23,48,0.95)_100%)]" />
        <div className="absolute inset-x-4 top-4 flex flex-wrap items-center gap-2">
          {label && <Badge tone="solid">{label}</Badge>}
          {offer.validUntil && (
            <Badge tone="glass" className="ms-auto">
              <CalendarClock aria-hidden />
              {t(`Until ${shortDate(offer.validUntil, false)}`, `حتى ${shortDate(offer.validUntil, true)}`)}
            </Badge>
          )}
        </div>
      </div>
      <div className="flex flex-1 flex-col p-5 pt-1">
        <p className="text-[11.5px] font-semibold uppercase tracking-[0.12em] text-orange-300">
          {t(...services[offer.service])} · <bdi>{offer.destination}</bdi>
        </p>
        <h2 dir="auto" className="heading mt-1.5 text-[21px] leading-[1.15] rtl:leading-[1.45]">{title}</h2>
        <p dir="auto" className="mt-2 text-[13.5px] leading-relaxed text-fg-muted">{summary}</p>
        <div className="mt-auto flex flex-wrap items-end justify-between gap-3 pt-5">
          {price ? (
            <p className="leading-tight">
              <span className="block text-[11.5px] text-fg-subtle">{t("From", "ابتداءً من")}</span>
              <span className="text-[20px] font-semibold tabular-nums">{price}</span>{" "}
              <span className="text-[12px] text-fg-muted">{t("per person", "للشخص")}</span>
            </p>
          ) : (
            <p className="text-[13.5px] font-medium text-fg-muted">{t("Price on request", "السعر عند الطلب")}</p>
          )}
          <Button size="md" onClick={onRequest}>{t("Request this offer", "اطلب هذا العرض")}</Button>
        </div>
      </div>
    </article>
  );
}

/** Seasonal offers published by the travel desk in the Django admin. */
export function Offers({ onRequest, openHolidays }: { onRequest: (offer: TravelOffer) => void; openHolidays: () => void }) {
  const t = useText();
  const { data, error, refresh } = useLoad<{ offers: TravelOffer[] }>("offers");
  return (
    <ProfilePage
      title={t("Offers", "العروض")}
      intro={t(
        "Seasonal offers chosen by our travel desk. Request one and we’ll confirm availability and your price.",
        "عروض موسمية يختارها مكتب السفر. اطلب أحدها وسنؤكد التوفر والسعر.",
      )}
    >
      <div className="@container mt-6">
        {!data ? (
          error ? (
            <Card className="p-5">
              <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-sm text-fg-muted">
                <span>{error}</span>
                <Button size="sm" variant="secondary" onClick={refresh}>{t("Try again", "إعادة المحاولة")}</Button>
              </div>
            </Card>
          ) : (
            <div role="status" aria-label={t("Loading offers", "جارٍ تحميل العروض")} className="grid gap-4 @min-[38rem]:grid-cols-2">
              <span className="h-[360px] animate-pulse rounded-[26px] bg-white/[0.05]" />
              <span className="h-[360px] animate-pulse rounded-[26px] bg-white/[0.04]" />
            </div>
          )
        ) : data.offers.length ? (
          <>
            <div className="grid gap-4 @min-[38rem]:grid-cols-2">
              {data.offers.map((offer) => (
                <OfferCard key={offer.id} offer={offer} onRequest={() => onRequest(offer)} />
              ))}
            </div>
            <p className="mt-5 px-1 text-[12.5px] leading-relaxed text-fg-subtle">
              {t(
                "Guide prices per person. Your final price, availability and terms are confirmed in your quote.",
                "الأسعار تقديرية للشخص. يتم تأكيد السعر النهائي والتوفر والشروط في عرض السعر.",
              )}
            </p>
          </>
        ) : (
          <EmptyState
            icon={<BadgePercent />}
            title={t("No offers right now", "لا توجد عروض حالياً")}
            body={t("New seasonal offers from our travel desk will appear here.", "ستظهر هنا العروض الموسمية الجديدة من مكتب السفر.")}
            action={t("Explore holidays", "استكشف العطلات")}
            onAction={openHolidays}
          />
        )}
      </div>
    </ProfilePage>
  );
}
