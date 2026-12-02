import { useEffect, useState, type ReactNode } from "react";
import { ArrowUpRight, MapPin, Plus } from "lucide-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Localized } from "@/lib/i18n";
import { useI18n } from "@/state/store";
import { Img } from "@/ui/Img";
import { WebLink, type OpenPage } from "./DesktopNavigation";

export type PlaceCard = {
  page: string;
  title: Localized;
  detail: Localized;
  image: string;
  code?: string;
};

function RotatingAccent({
  words,
  tail,
}: {
  words: Localized[];
  tail: Localized;
}) {
  const { lang, L } = useI18n();
  const reduceMotion = useReducedMotion();
  const [index, setIndex] = useState(0);

  useEffect(() => {
    if (reduceMotion !== false || words.length < 2) return;
    const timer = window.setInterval(() => {
      setIndex((current) => (current + 1) % words.length);
    }, 3800);
    return () => window.clearInterval(timer);
  }, [reduceMotion, words.length]);

  return (
    <em className="travel-hero-accent" aria-live="off">
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={index}
          className="travel-hero-word"
          initial={reduceMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduceMotion ? undefined : { opacity: 0, y: -8 }}
          transition={{ duration: 0.3, ease: "easeOut" }}
        >
          {L(words[index])}
        </motion.span>
      </AnimatePresence>
      {L(tail)}
    </em>
  );
}

export function BookingDesk({
  title,
  accent,
  rotatingAccent,
  description,
  feature,
  open,
  children,
}: {
  title: Localized;
  accent: Localized;
  rotatingAccent?: { words: Localized[]; tail: Localized };
  description: Localized;
  feature: PlaceCard;
  open: OpenPage;
  children: ReactNode;
}) {
  const { L } = useI18n();
  return (
    <div className="travel-booking-desk">
      <div className="travel-booking-content">
        <h1>
          {L(title)}{" "}
          {rotatingAccent ? (
            <RotatingAccent words={rotatingAccent.words} tail={rotatingAccent.tail} />
          ) : (
            <em>{L(accent)}</em>
          )}
        </h1>
        <p>{L(description)}</p>
        <div className="travel-web-search-panel">{children}</div>
      </div>
      <WebLink page={feature.page} open={open} className="travel-feature-photo">
        <Img id={feature.image} alt="" width={760} height={760} priority />
        <span className="travel-feature-caption">
          <span>
            <small>
              <MapPin size={14} aria-hidden />
              {L(feature.detail)}
            </small>
            <strong>{L(feature.title)}</strong>
          </span>
          <ArrowUpRight size={22} aria-hidden className="rtl:-scale-x-100" />
        </span>
      </WebLink>
    </div>
  );
}

export function Places({
  title,
  places,
  open,
}: {
  title: Localized;
  places: PlaceCard[];
  open: OpenPage;
}) {
  const { L } = useI18n();
  return (
    <section className="travel-web-section">
      <h2>{L(title)}</h2>
      <div className="travel-destinations">
        {places.map(({ page, title, image, detail, code }) => (
          <WebLink key={page} page={page} open={open} className="travel-destination-card">
            <div className="travel-destination-photo">
              <Img id={image} alt="" width={560} height={360} />
            </div>
            <div className="travel-destination-text">
              <div>
                <strong>{L(title)}</strong>
                <small>{L(detail)}</small>
              </div>
              {code ? (
                <span dir="ltr" className="travel-airport-code">
                  {code}
                </span>
              ) : (
                <ArrowUpRight size={18} aria-hidden className="rtl:-scale-x-100" />
              )}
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
}: {
  items: { question: Localized; answer: Localized }[];
  title: Localized;
}) {
  const { L } = useI18n();
  return (
    <section className="travel-web-section travel-questions">
      <h2>{L(title)}</h2>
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
