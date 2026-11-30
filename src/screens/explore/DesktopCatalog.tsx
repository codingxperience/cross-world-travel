import type { ReactNode } from "react";
import { ArrowUpRight, Plus } from "lucide-react";
import type { Localized } from "@/lib/i18n";
import { useI18n } from "@/state/store";
import { Img } from "@/ui/Img";
import { WebLink, type OpenPage } from "./DesktopNavigation";

export type PlaceCard = {
  page: string;
  title: Localized;
  region: Localized;
  image: string;
  code?: string;
};

export function WebHero({
  image,
  title,
  description,
  children,
  home = false,
}: {
  image: string;
  title: Localized;
  description: Localized;
  children?: ReactNode;
  home?: boolean;
}) {
  const { L } = useI18n();
  return (
    <div
      className={
        home ? "travel-web-hero travel-web-hero-home" : "travel-web-hero travel-web-hero-service"
      }
    >
      <Img id={image} alt="" width={1440} height={530} priority />
      <div className="travel-web-hero-content">
        <div className="travel-web-hero-copy">
          <h1>{L(title)}</h1>
          <p>{L(description)}</p>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Places({
  title,
  places,
  open,
  children,
}: {
  title: Localized;
  places: PlaceCard[];
  open: OpenPage;
  children?: ReactNode;
}) {
  const { L } = useI18n();
  return (
    <section className="travel-web-section">
      <div className="travel-web-section-head">
        <h2>{L(title)}</h2>
        {children}
      </div>
      <div className="travel-destinations">
        {places.map(({ page, title, image, region, code }) => (
          <WebLink key={page} page={page} open={open} className="travel-destination-card">
            <div className="travel-destination-photo">
              <Img id={image} alt="" width={560} height={360} />
              {code && <small dir="ltr">{code}</small>}
            </div>
            <div className="travel-destination-text">
              <div>
                <small>{L(region)}</small>
                <strong>{L(title)}</strong>
              </div>
              <ArrowUpRight size={18} className="rtl:-scale-x-100" aria-hidden />
            </div>
          </WebLink>
        ))}
      </div>
    </section>
  );
}

export function TravelQuestions({
  items,
  title,
  aside,
}: {
  items: { question: Localized; answer: Localized }[];
  title: Localized;
  aside?: ReactNode;
}) {
  const { L } = useI18n();
  return (
    <section className="travel-web-section travel-questions">
      <div className="travel-question-title">
        <h2>{L(title)}</h2>
        {aside}
      </div>
      <div className="travel-question-list">
        {items.map(({ question, answer }) => (
          <details key={question.en}>
            <summary>
              {L(question)} <Plus size={17} aria-hidden />
            </summary>
            <p>{L(answer)}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
