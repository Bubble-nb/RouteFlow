import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useT } from "../../../lib/i18n";
import { useResolvedTheme } from "../../../lib/theme";
import { useSettings } from "../../../stores/settingsStore";
import { FootprintGlobe } from "./FootprintGlobe";
import { FootprintSphere } from "./FootprintSphere";
import "./footprint-card.css";

interface FootprintCardProps {
  distanceKm: number;
  journeys: number;
  cities: number;
  places: number;
  busy?: boolean;
}

export function FootprintCard({
  distanceKm,
  journeys,
  cities,
  places,
  busy = false,
}: FootprintCardProps) {
  const t = useT();
  const dark = useResolvedTheme() === "dark";
  const reduceMotion = useSettings((state) => state.reduceMotion);
  // The full day/night shader is reserved for desktop. Mobile WebViews get a
  // lightweight textured sphere (still rotating); if GL cannot initialise,
  // the supplied still artwork remains behind it.
  const [isMobile] = useState(() => {
    if (typeof navigator === "undefined") return false;
    return /; wv\)|Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  });
  // In the APK, the supplied native FootprintCardView draws the real
  // Canvas/GLES card above the WebView. The web renders only a transparent
  // layout placeholder and feeds it bounds/data; this avoids the WebView
  // compositor problems while keeping the exact native effect.
  const [nativeAvailable] = useState(() => {
    if (typeof navigator === "undefined" || typeof window === "undefined") {
      return false;
    }
    return /; wv\)/i.test(navigator.userAgent) && Boolean(window.RouteFlowFootprint);
  });
  const [globeReady, setGlobeReady] = useState(false);
  const handleReady = useCallback(() => setGlobeReady(true), []);
  const handleFail = useCallback(() => setGlobeReady(false), []);
  const nativeRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (isMobile) setGlobeReady(false);
  }, [dark, isMobile]);

  useEffect(() => {
    if (!nativeAvailable) return;
    const bridge = window.RouteFlowFootprint;
    const element = nativeRef.current;
    if (!bridge || !element) return;

    let disposed = false;
    let frame = 0;
    let visible = true;
    const overlaySelector = [
      ".rf-auth",
      ".rf-profile-edit",
      ".rf-modal.is-open",
      ".rf-record-modal",
      ".rf-sheet",
      ".rf-journal-sheet-layer",
      ".rf-trace-compose-layer",
      ".rf-folder-picker",
      ".rf-creative",
      ".rf-capture",
      ".rf-alert",
      ".rf-datepicker",
    ].join(",");
    const blocked = () =>
      document.documentElement.dataset.launching === "true" ||
      Boolean(document.querySelector(overlaySelector));
    const report = () => {
      if (disposed) return;
      // The Activity lifecycle pauses the native layers without hiding them;
      // do not tear the card down while the WebView is merely backgrounded.
      if (document.visibilityState === "hidden") return;
      if (!visible || blocked()) {
        bridge.hide();
        return;
      }
      const rect = element.getBoundingClientRect();
      if (
        rect.width <= 0 ||
        rect.height <= 0 ||
        rect.bottom <= 0 ||
        rect.top >= window.innerHeight
      ) {
        bridge.hide();
        return;
      }
      bridge.show(
        rect.left,
        rect.top,
        rect.width,
        rect.height,
        window.innerWidth,
        distanceKm,
        journeys,
        cities,
        places,
        dark,
      );
    };
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        report();
      });
    };

    const intersection = new IntersectionObserver(
      ([entry]) => {
        visible = Boolean(entry?.isIntersecting);
        schedule();
      },
      { threshold: 0.01 },
    );
    intersection.observe(element);
    const bodyObserver = new MutationObserver(schedule);
    bodyObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "hidden", "aria-hidden", "style"],
    });
    const htmlObserver = new MutationObserver(schedule);
    htmlObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-launching"],
    });
    const scrollParent = element.closest(".rf-profile");
    const resizeObserver = new ResizeObserver(schedule);
    resizeObserver.observe(element);
    const refresh = () => {
      // IntersectionObserver may not deliver a fresh entry while the WebView
      // is backgrounded; re-evaluate from layout before re-showing.
      const rect = element.getBoundingClientRect();
      visible =
        rect.width > 0 &&
        rect.height > 0 &&
        rect.bottom > 0 &&
        rect.top < window.innerHeight;
      schedule();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        // MainActivity pauses all native layers on the same clock; keep the
        // composed frame instead of hiding one of them.
        return;
      }
      // Re-show only when the Profile placeholder is actually on screen; this
      // also refreshes its bounds after the WebView window restored.
      refresh();
    };
    const onRefresh = () => refresh();
    window.addEventListener("scroll", schedule, true);
    scrollParent?.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    document.addEventListener("visibilitychange", onVisibilityChange);
    document.addEventListener("routeflow:footprint-refresh", onRefresh);
    report();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      intersection.disconnect();
      bodyObserver.disconnect();
      htmlObserver.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener("scroll", schedule, true);
      scrollParent?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      document.removeEventListener("routeflow:footprint-refresh", onRefresh);
      bridge.hide();
    };
  }, [nativeAvailable, distanceKm, journeys, cities, places, dark]);

  const distanceText = useMemo(() => {
    const value = Number.isFinite(distanceKm) ? Math.max(0, distanceKm) : 0;
    return new Intl.NumberFormat("zh-CN", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(value);
  }, [distanceKm]);
  const countText = useMemo(() => {
    const format = (value: number) =>
      new Intl.NumberFormat("zh-CN").format(
        Math.max(0, Math.round(Number.isFinite(value) ? value : 0)),
      );
    return [format(journeys), format(cities), format(places)];
  }, [journeys, cities, places]);
  const ariaLabel = `${t("足迹")}，${distanceText} ${t("公里")}；${t("旅程")} ${
    countText[0]
  }，${t("城市")} ${countText[1]}，${t("地点")} ${countText[2]}`;

  if (nativeAvailable) {
    return (
      <section
        ref={nativeRef}
        className="rf-footprint-card rf-footprint-card--native"
        aria-label={ariaLabel}
        aria-busy={busy}
      />
    );
  }

  return (
    <section
      className={`rf-footprint-card ${dark ? "is-dark" : ""}`}
      aria-label={ariaLabel}
      aria-busy={busy}
    >
      <div className="rf-footprint-card__bg" aria-hidden="true">
        <span className="rf-footprint-card__light" />
        <span className="rf-footprint-card__space">
          <img
            src="/routeflow-footprint/space-artwork.png"
            alt=""
            loading="eager"
            decoding="async"
            draggable={false}
          />
        </span>
      </div>
      {!dark && !globeReady && (
        <img
          className="rf-footprint-card__fallback"
          src="/routeflow-footprint/earth-fallback.png"
          alt=""
          aria-hidden="true"
          draggable={false}
        />
      )}
      {!isMobile && (
        <FootprintGlobe
          dark={dark}
          reduceMotion={reduceMotion}
          onReady={handleReady}
          onFail={handleFail}
        />
      )}
      {isMobile && !dark && (
        <FootprintSphere
          reduceMotion={reduceMotion}
          onReady={handleReady}
          onFail={handleFail}
        />
      )}
      <div className="rf-footprint-card__content">
        <div className="rf-footprint-card__eyebrow">
          <svg
            viewBox="0 0 16 16"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <circle cx="8" cy="1.8" r="1.35" />
            <path d="M4 14 5.7 8 8 5l1.6 4.5" />
            <path d="M5.7 8l2 2.3.7 3.7" />
            <path d="M5.5 5 4.4 8" />
          </svg>
          <span>{t("足迹")}</span>
        </div>
        <p className="rf-footprint-card__distance">
          <strong>{distanceText}</strong>
          <span>{t("公里")}</span>
        </p>
        <div className="rf-footprint-card__stats">
          <div>
            <span>{t("旅程")}</span>
            <strong>{countText[0]}</strong>
          </div>
          <div>
            <span>{t("城市")}</span>
            <strong>{countText[1]}</strong>
          </div>
          <div>
            <span>{t("地点")}</span>
            <strong>{countText[2]}</strong>
          </div>
        </div>
      </div>
    </section>
  );
}
