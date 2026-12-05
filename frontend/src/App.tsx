import { useEffect, useState } from "react";
import { RouterProvider } from "react-router/dom";

import { router } from "./app/router";
import { CloudSync } from "./features/cloud/CloudSync";
import { ConfirmProvider } from "./features/dialogs/ConfirmDialog";
import { LaunchGate } from "./features/launch/LaunchGate";
import { rememberMorphOrigin } from "./lib/fluidMorph";
import { haptic } from "./lib/haptics";
import { useResolvedTheme } from "./lib/theme";
import { useSettings } from "./stores/settingsStore";

const GLASS_SELECTOR = ".rf-glass,.rf-sheet,.rf-import,.rf-editor,.rf-add";
const LIQUID_PRESS_SELECTOR = [
  ".rf-icon-btn",
  ".rf-btn",
  ".rf-fab",
  ".rf-edit__undo",
  ".rf-edit__delete-day",
  ".rf-edit-stop__actions button",
  ".rf-menu__action",
  ".rf-settings__row--button",
  ".rf-seg button",
  ".rf-switch",
  ".rf-trip-card",
  ".rf-confirm__rematch",
  ".rf-mode",
  ".rf-menu__mode",
  ".rf-empty__action",
  ".rf-day-picker button",
  ".rf-stepper button",
  ".rf-search__icon",
  ".rf-search__result",
  ".rf-import__drop",
  ".rf-exec__days button",
  ".rf-exec__skip",
  ".rf-exec__fallback",
  ".rf-exec-stop__main",
  ".rf-exec-stop__restore",
  ".rf-travel-round",
  ".rf-explore__locate",
  ".rf-explore__action",
  ".rf-explore__close",
  ".rf-explore__result",
  ".rf-explore__clear",
  ".rf-records-empty button",
  ".rf-journal-card__meta button",
  ".rf-journal-card__foot button",
  ".rf-record-photo",
  ".rf-record-sheet__save",
  ".rf-record-sheet__moods button",
  ".rf-record-location button",
  ".rf-profile-links button",
  ".rf-community-card button",
  ".rf-journey__moment",
  ".rf-journey__detail-actions button",
].join(",");

export default function App() {
  const resolvedTheme = useResolvedTheme();
  const reduceMotion = useSettings((state) => state.reduceMotion);
  const language = useSettings((state) => state.language);
  const uiFont = useSettings((state) => state.uiFont);
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = resolvedTheme;
    root.style.colorScheme = resolvedTheme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", resolvedTheme === "dark" ? "#101216" : "#F5F6F8");
  }, [resolvedTheme]);

  useEffect(() => {
    document.documentElement.lang = language === "en" ? "en" : "zh-CN";
  }, [language]);

  useEffect(() => {
    document.documentElement.dataset.uiFont = uiFont;
  }, [uiFont]);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    const onUpdate = () => setUpdateReady(true);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener("routeflow:update-ready", onUpdate);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("routeflow:update-ready", onUpdate);
    };
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      document.documentElement.dataset.reduceMotion = String(reduceMotion || media.matches);
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [reduceMotion]);

  // Liquid-glass specular highlight follows the pointer. rAF-throttled and
  // skipped entirely when motion is reduced.
  useEffect(() => {
    if (document.documentElement.dataset.reduceMotion === "true") return;
    let frame = 0;
    let x = 0;
    let y = 0;

    const paint = () => {
      frame = 0;
      document.querySelectorAll<HTMLElement>(GLASS_SELECTOR).forEach((element) => {
        const rect = element.getBoundingClientRect();
        element.style.setProperty("--glass-x", `${x - rect.left}px`);
        element.style.setProperty("--glass-y", `${y - rect.top}px`);
      });
    };

    const onPointerMove = (event: PointerEvent) => {
      x = event.clientX;
      y = event.clientY;
      if (!frame) frame = window.requestAnimationFrame(paint);
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [reduceMotion]);

  // A small liquid ripple + spring on round icon buttons. This lives at the
  // document level so every back/settings/close button gets the same motion
  // without adding a wrapper component to each page.
  useEffect(() => {
    let activeButton: HTMLElement | null = null;
    let releaseTimer = 0;

    const motionAllowed = () =>
      document.documentElement.dataset.reduceMotion !== "true";

    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Element) {
        const trigger = event.target.closest("button");
        if (trigger) rememberMorphOrigin(trigger.getBoundingClientRect());
        const hapticTarget = event.target.closest<HTMLElement>(
          'button, [role="button"], a[href]',
        );
        if (
          hapticTarget &&
          event.pointerType !== "mouse" &&
          !(
            hapticTarget instanceof HTMLButtonElement &&
            hapticTarget.disabled
          )
        ) {
          haptic("tap");
        }
      }
      if (!motionAllowed()) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      const target =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>(LIQUID_PRESS_SELECTOR)
          : null;
      if (!target) return;
      if (target instanceof HTMLButtonElement && target.disabled) return;

      if (activeButton && activeButton !== target) {
        activeButton.classList.remove("is-liquid-pressing");
      }
      activeButton = target;
      if (getComputedStyle(target).position === "static") {
        target.classList.add("is-liquid-relative");
      }
      target.classList.add("is-liquid-target");

      const rect = target.getBoundingClientRect();
      target.style.setProperty("--liquid-x", `${event.clientX - rect.left}px`);
      target.style.setProperty("--liquid-y", `${event.clientY - rect.top}px`);

      let liquid = target.querySelector<HTMLElement>(".rf-liquid");
      if (!liquid) {
        liquid = document.createElement("span");
        liquid.className = "rf-liquid";
        liquid.setAttribute("aria-hidden", "true");
        target.append(liquid);
      }
      // Some glass surfaces style every direct child as an in-flow layer.
      // Keep the ripple out of grid/flex layout so the icon never shifts.
      liquid.style.position = "absolute";
      liquid.style.pointerEvents = "none";
      liquid.style.zIndex = "0";
      liquid.classList.remove("is-running");
      void liquid.offsetWidth;
      liquid.classList.add("is-running");

      target.classList.remove("is-liquid-releasing");
      target.classList.add("is-liquid-pressing");
    };

    const release = () => {
      if (!activeButton) return;
      const button = activeButton;
      activeButton = null;
      button.classList.remove("is-liquid-pressing");
      button.classList.add("is-liquid-releasing");
      window.clearTimeout(releaseTimer);
      releaseTimer = window.setTimeout(() => {
        button.classList.remove("is-liquid-releasing");
      }, 580);
    };

    const onClick = (event: MouseEvent) => {
      if (event.target instanceof Element) {
        const trigger = event.target.closest("button");
        if (trigger) rememberMorphOrigin(trigger.getBoundingClientRect());
      }
    };

    document.addEventListener("pointerdown", onPointerDown, { passive: true });
    document.addEventListener("click", onClick, { capture: true, passive: true });
    document.addEventListener("pointerup", release, { passive: true });
    document.addEventListener("pointercancel", release, { passive: true });
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("click", onClick, { capture: true });
      document.removeEventListener("pointerup", release);
      document.removeEventListener("pointercancel", release);
      window.clearTimeout(releaseTimer);
    };
  }, []);

  return (
    <ConfirmProvider>
      <LaunchGate reduceMotion={reduceMotion} english={language === "en"}>
        <RouterProvider router={router} />
        <CloudSync />
      </LaunchGate>
      {!online && (
        <div className="rf-offline-pill" role="status">
          {language === "en"
            ? "Offline · map unavailable, trip data still works"
            : "离线 · 地图不可用，行程仍可查看"}
        </div>
      )}
      {updateReady && (
        <button
          type="button"
          className="rf-update-pill"
          onClick={() => {
            void navigator.serviceWorker
              ?.getRegistration()
              .then((registration) => registration?.waiting?.postMessage({ type: "SKIP_WAITING" }));
          }}
        >
          {language === "en" ? "New version · Refresh" : "新版本可用 · 刷新"}
        </button>
      )}
    </ConfirmProvider>
  );
}
