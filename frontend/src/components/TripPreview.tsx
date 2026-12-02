import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

import { formatDateRange, stopUnit, totalStops } from "../lib/format";
import { useT } from "../lib/i18n";
import type { Trip } from "../types/trip";
import { Icon } from "./Icon";

interface TripPreviewProps {
  trip: Trip;
  sourceRect: DOMRect;
  onClose: () => void;
  onOpenMap: () => void;
}

export function TripPreview({ trip, sourceRect, onClose, onOpenMap }: TripPreviewProps) {
  const t = useT();
  const cardRef = useRef<HTMLElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const scrimRef = useRef<HTMLButtonElement | null>(null);
  const closingRef = useRef(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    const card = cardRef.current;
    const content = contentRef.current;
    if (!card || !content) return;
    if (document.documentElement.dataset.reduceMotion === "true") return;

    const target = card.getBoundingClientRect();
    const sx = sourceRect.width / target.width;
    const sy = sourceRect.height / target.height;
    const dx = sourceRect.left - target.left;
    const dy = sourceRect.top - target.top;
    const sourceRadius = Math.min(sourceRect.width, sourceRect.height) / 2;

    card.style.transformOrigin = "top left";
    const cardAnimation = card.animate(
      [
        {
          transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`,
          borderRadius: `${sourceRadius}px`,
        },
        { transform: "translate(0, 0) scale(1, 1)", borderRadius: "24px" },
      ],
      {
        duration: 540,
        easing: "cubic-bezier(0.2, 0.9, 0.22, 1)",
        fill: "both",
      },
    );
    const contentAnimation = content.animate(
      [
        { opacity: 0 },
        { opacity: 0, offset: 0.45 },
        { opacity: 1 },
      ],
      {
        duration: 540,
        easing: "cubic-bezier(0.2, 0.9, 0.22, 1)",
        fill: "both",
      },
    );
    scrimRef.current?.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 280,
      easing: "ease-out",
      fill: "both",
    });
    return () => {
      cardAnimation.cancel();
      contentAnimation.cancel();
    };
  }, [sourceRect]);

  const close = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    const card = cardRef.current;
    const content = contentRef.current;
    const reduced = document.documentElement.dataset.reduceMotion === "true";
    if (!card || !content || reduced) {
      onClose();
      return;
    }
    const target = card.getBoundingClientRect();
    const sx = sourceRect.width / target.width;
    const sy = sourceRect.height / target.height;
    const dx = sourceRect.left - target.left;
    const dy = sourceRect.top - target.top;
    const sourceRadius = Math.min(sourceRect.width, sourceRect.height) / 2;
    content.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 160,
      easing: "ease-out",
      fill: "both",
    });
    card
      .animate(
        [
          { transform: "translate(0, 0) scale(1, 1)", borderRadius: "24px" },
          {
            transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`,
            borderRadius: `${sourceRadius}px`,
          },
        ],
        { duration: 420, easing: "cubic-bezier(0.4, 0, 0.2, 1)", fill: "both" },
      )
      .finished.finally(() => onClose());
  };

  return createPortal(
    <div className="rf-preview" role="presentation">
      <button
        ref={scrimRef}
        type="button"
        className="rf-preview__scrim"
        onClick={close}
        aria-label={t("关闭")}
      />
      <div className="rf-preview__stage">
        <article
          ref={cardRef}
          className="rf-preview__card"
          role="dialog"
          aria-modal="true"
          aria-label={trip.title}
        >
          <button type="button" className="rf-preview__close rf-icon-btn" onClick={close} aria-label={t("关闭")}>
            <Icon name="close" size={17} />
          </button>
          <div className="rf-preview__content" ref={contentRef}>
            <p className="rf-preview__eyebrow">{t("路线回顾")}</p>
            <h2 className="rf-display rf-preview__title">{trip.title}</h2>
            <p className="rf-preview__meta">
              {formatDateRange(trip.startDate, trip.endDate)} · {totalStops(trip)}{" "}
              {stopUnit(totalStops(trip))}
            </p>

            <div className="rf-preview__route">
              {trip.days.map((day) => (
                <section key={day.id} className="rf-preview__day">
                  <div className="rf-preview__day-head">
                    <span>Day {day.dayNumber}</span>
                    <span>{day.title}</span>
                  </div>
                  {day.stops.length > 0 ? (
                    <p className="rf-preview__chain">
                      {day.stops.map((stop, index) => (
                        <span key={stop.id}>
                          <span>{stop.name}</span>
                          {index < day.stops.length - 1 && (
                            <i aria-hidden="true">→</i>
                          )}
                        </span>
                      ))}
                    </p>
                  ) : (
                    <p className="rf-preview__empty">{t("这一天还没有地点。")}</p>
                  )}
                </section>
              ))}
            </div>
          </div>

          <div className="rf-preview__actions">
            <button type="button" className="rf-btn rf-btn--primary rf-preview__look" onClick={onOpenMap}>
              {t("回望")}
              <Icon name="chevronRight" size={16} />
            </button>
          </div>
        </article>
      </div>
    </div>,
    document.body,
  );
}
