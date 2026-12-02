import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { useT } from "../lib/i18n";
import { useResolvedTheme } from "../lib/theme";
import { useSettings } from "../stores/settingsStore";
import { Icon, type IconName } from "./Icon";

export const PRIMARY_TABS: { path: string; label: string; icon: IconName; center?: boolean }[] = [
  { path: "/", label: "探索", icon: "compass" },
  { path: "/journeys", label: "旅程", icon: "route" },
  { path: "/community", label: "留痕", icon: "pin", center: true },
  { path: "/records", label: "记录", icon: "camera" },
  { path: "/profile", label: "我的", icon: "user" },
];

export function isPrimaryPath(pathname: string, path: string): boolean {
  return path === "/"
    ? pathname === "/"
    : pathname === path || pathname.startsWith(`${path}/`);
}

const NATIVE_GLASS_OVERLAY_SELECTOR = [
  ".rf-record-modal",
  ".rf-auth",
  ".rf-profile-edit",
  ".rf-capture",
  ".rf-modal.is-open",
  ".rf-folder-picker",
  ".rf-creative",
  ".rf-journey-query",
  ".rf-journal-sheet-layer",
  ".rf-trace-compose-layer",
  ".rf-moment-lightbox",
  ".rf-context",
  ".rf-alert",
  ".rf-datepicker",
].join(",");

export function TabBar() {
  const navigate = useNavigate();
  const location = useLocation();
  const t = useT();
  const resolvedTheme = useResolvedTheme();
  const uiFont = useSettings((state) => state.uiFont);
  const navRef = useRef<HTMLElement | null>(null);
  const lensTimerRef = useRef<number | null>(null);
  const lensNonceRef = useRef(0);
  const glassInitializedRef = useRef(false);
  const reportBoundsRef = useRef<(() => void) | null>(null);
  const activeIndexRef = useRef(0);
  const nativeHiddenForOverlayRef = useRef(false);
  const [lens, setLens] = useState<{ key: number; x: number; y: number } | null>(null);

  const centerActive = isPrimaryPath(location.pathname, "/community");
  const activeIndex = PRIMARY_TABS.findIndex((tab) =>
    isPrimaryPath(location.pathname, tab.path),
  );

  useEffect(() => {
    return () => {
      if (lensTimerRef.current !== null) window.clearTimeout(lensTimerRef.current);
    };
  }, []);

  // The APK hosts a native LiquidGlassTabIndicator above this WebView. Report
  // the live tab-bar bounds and selected slot, and hide the web-only pill/lens
  // so the native component is the single selection highlight.
  useEffect(() => {
    const bridge = window.RouteFlowGlass;
    if (!bridge) return;
    document.documentElement.dataset.nativeGlass = "true";
    let frame = 0;
    let settleTimer = 0;
    let lateTimer = 0;
    let latestTimer = 0;
    const report = () => {
      if (document.documentElement.dataset.launching === "true") return;
      if (document.querySelector(NATIVE_GLASS_OVERLAY_SELECTOR)) return;
      const nav = navRef.current;
      if (!nav) return;
      const rect = nav.getBoundingClientRect();
      // The visible glass capsule is the ::before layer at the bottom of the
      // nav box; the record camera is allowed to protrude above it.
      const capsule = getComputedStyle(nav, "::before");
      const capsuleHeight = Number.parseFloat(capsule.height) || rect.height;
      const capsuleBottom = Number.parseFloat(capsule.bottom) || 0;
      const top = rect.top + rect.height - capsuleBottom - capsuleHeight;
      const icon = nav
        .querySelector(".rf-tabbar__icon")
        ?.getBoundingClientRect();
      const label = nav
        .querySelector(".rf-tabbar__label")
        ?.getBoundingClientRect();
      const iconCenterY = icon
        ? icon.top + icon.height / 2 - top
        : capsuleHeight * 0.43;
      const labelBaseline = label
        ? label.bottom - top - 2
        : capsuleHeight * 0.68;
      bridge.setBounds(
        rect.left,
        top,
        rect.width,
        capsuleHeight,
        window.innerWidth,
        iconCenterY,
        labelBaseline,
      );
    };
    reportBoundsRef.current = report;
    report();
    frame = window.requestAnimationFrame(report);
    settleTimer = window.setTimeout(report, 360);
    // Fonts and the viewport meta settle after the first frame on Android
    // WebView; a couple of late reports keep native bounds exact.
    lateTimer = window.setTimeout(report, 1200);
    latestTimer = window.setTimeout(report, 2500);
    const onResize = () => report();
    window.addEventListener("resize", onResize);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(settleTimer);
      window.clearTimeout(lateTimer);
      window.clearTimeout(latestTimer);
      window.removeEventListener("resize", onResize);
      reportBoundsRef.current = null;
      delete document.documentElement.dataset.nativeGlass;
      bridge.hide();
    };
  }, []);

  useEffect(() => {
    window.RouteFlowGlass?.setTheme(resolvedTheme === "dark");
  }, [resolvedTheme]);

  // Native tab captions are drawn above the WebView; keep them in the same
  // typeface as the in-app "界面字体" setting instead of always using sans.
  useEffect(() => {
    window.RouteFlowGlass?.setFont?.(uiFont === "system" ? "system" : "wenkai");
  }, [uiFont]);

  // The native glass layer is above the WebView, so hide it whenever a sheet
  // or modal is covering the tab bar. The HTML navigation itself is untouched.
  useEffect(() => {
    const bridge = window.RouteFlowGlass;
    if (!bridge) return;
    activeIndexRef.current = activeIndex;
    let scheduled = 0;
    const sync = () => {
      if (scheduled) return;
      scheduled = window.requestAnimationFrame(() => {
        scheduled = 0;
        const blocked =
          document.documentElement.dataset.launching === "true" ||
          Boolean(document.querySelector(NATIVE_GLASS_OVERLAY_SELECTOR));
        if (blocked) {
          if (!nativeHiddenForOverlayRef.current) {
            nativeHiddenForOverlayRef.current = true;
            bridge.hide();
          }
          return;
        }
        if (nativeHiddenForOverlayRef.current) {
          nativeHiddenForOverlayRef.current = false;
          reportBoundsRef.current?.();
          const index = activeIndexRef.current;
          if (index === 2) {
            bridge.hideIndicator(2);
          } else {
            bridge.selectTab(index, PRIMARY_TABS.length, false);
          }
        }
      });
    };
    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "hidden", "aria-hidden", "style"],
    });
    sync();
    return () => {
      window.cancelAnimationFrame(scheduled);
      observer.disconnect();
    };
  }, [activeIndex]);

  useEffect(() => {
    const bridge = window.RouteFlowGlass;
    if (!bridge) return;
    if (activeIndex < 0) {
      bridge.hide();
      return;
    }
    if (document.documentElement.dataset.launching === "true") {
      bridge.hide();
      return;
    }
    if (document.querySelector(NATIVE_GLASS_OVERLAY_SELECTOR)) {
      nativeHiddenForOverlayRef.current = true;
      bridge.hide();
      return;
    }
    const animate = glassInitializedRef.current;
    glassInitializedRef.current = true;
    // The center slot is the floating camera; hiding the native lens there
    // preserves the unclipped circular camera affordance.
    if (activeIndex === 2) {
      bridge.hideIndicator(2);
      return;
    }
    bridge.selectTab(activeIndex, PRIMARY_TABS.length, animate);
  }, [activeIndex]);

  // The launch gate removes [data-launching] after the splash/login handoff;
  // the native layer was deliberately hidden while it played, so restore the
  // current tab once the app is actually visible.
  useEffect(() => {
    const bridge = window.RouteFlowGlass;
    if (!bridge) return;
    const onLaunchReady = () => {
      if (document.querySelector(NATIVE_GLASS_OVERLAY_SELECTOR)) return;
      if (activeIndex < 0) {
        bridge.hide();
        return;
      }
      nativeHiddenForOverlayRef.current = false;
      reportBoundsRef.current?.();
      if (activeIndex === 2) {
        bridge.hideIndicator(2);
      } else {
        bridge.selectTab(activeIndex, PRIMARY_TABS.length, false);
      }
    };
    window.addEventListener("routeflow:launch-ready", onLaunchReady);
    return () =>
      window.removeEventListener("routeflow:launch-ready", onLaunchReady);
  }, [activeIndex]);

  const pulseLens = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const nav = navRef.current;
    if (!nav) return;
    const rect = nav.getBoundingClientRect();
    const x = Math.min(rect.width - 26, Math.max(26, event.clientX - rect.left));
    const y = Math.min(rect.height - 20, Math.max(20, event.clientY - rect.top));
    lensNonceRef.current += 1;
    setLens({ key: lensNonceRef.current, x, y });
    if (lensTimerRef.current !== null) window.clearTimeout(lensTimerRef.current);
    lensTimerRef.current = window.setTimeout(() => {
      lensTimerRef.current = null;
      setLens(null);
    }, 900);
  };

  return (
    <>
    <nav ref={navRef} className="rf-tabbar liquid-glass-clear" aria-label={t("主导航")}>
      {activeIndex >= 0 && (
        <span
          className="rf-tabbar__pill"
          aria-hidden="true"
          style={{ "--rf-tabbar-index": activeIndex } as CSSProperties}
        />
      )}
      {lens && (
        <span
          key={lens.key}
          className="rf-tabbar__tap-lens"
          style={{ left: lens.x, top: lens.y, position: "absolute" }}
          aria-hidden="true"
        />
      )}
      {PRIMARY_TABS.map((tab) => {
        const active = isPrimaryPath(location.pathname, tab.path);
        return (
          <button
            key={tab.path}
            type="button"
            className={`rf-tabbar__item ${active ? "is-active" : ""} ${
              tab.center ? "is-record" : ""
            }`}
            aria-label={t(tab.label)}
            aria-current={active ? "page" : undefined}
            onPointerDown={pulseLens}
            onClick={() => {
              if (active) return;
              // The pill glide is the motion here. A full-page View Transition
              // would also snapshot the tab bar and make the tap feel heavy.
              navigate(tab.path, { replace: true, viewTransition: false });
            }}
          >
            <span className="rf-tabbar__icon">
              <Icon name={tab.icon} size={tab.center ? 22 : 21} />
            </span>
            <span className="rf-tabbar__label">{t(tab.label)}</span>
          </button>
        );
      })}
    </nav>
    <button
      type="button"
      className={`rf-tabbar__record-float ${centerActive ? "is-active" : ""}`}
      onClick={() => {
        if (centerActive) {
          // The centre circle is the 留痕 tab. Tapping it again returns the
          // trace page to the top instead of opening the record composer.
          window.scrollTo({ top: 0, behavior: "smooth" });
          return;
        }
        navigate("/community", { replace: true });
      }}
      aria-label={t("留痕")}
      aria-current={centerActive ? "page" : undefined}
    >
      <Icon name="pin" size={25} />
    </button>
    </>
  );
}
