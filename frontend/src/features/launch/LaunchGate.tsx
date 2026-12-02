import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import {
  activateAccountWorkspace,
  closeAccountWorkspace,
} from "../../database/workspaceScope";
import { useAuthStore } from "../auth/authStore";
import { Login } from "./Login";
import { Wordmark } from "./Wordmark";
import "./launch.css";

const SPLASH_FALLBACK_MS = 2100;

type SplashState = "waiting" | "playing" | "done";

function initialSplash(): SplashState {
  const navigation = performance.getEntriesByType("navigation")[0] as
    | PerformanceNavigationTiming
    | undefined;
  if (
    navigation?.type === "back_forward" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return "done";
  }
  return document.hidden ? "waiting" : "playing";
}

interface LaunchGateProps {
  children: ReactNode;
  reduceMotion: boolean;
  english: boolean;
}

/**
 * The Apple-style launch handoff: a handwritten wordmark settles into the
 * login page, then the app itself. Authentication state decides the
 * destination; the splash never blocks a reduced-motion session.
 */
export function LaunchGate({ children, reduceMotion, english }: LaunchGateProps) {
  const account = useAuthStore((state) => state.account);
  const status = useAuthStore((state) => state.status);
  const restore = useAuthStore((state) => state.restore);
  const [splash, setSplash] = useState<SplashState>(initialSplash);
  const [loginLanding, setLoginLanding] = useState<CSSProperties>();
  const [workspaceReady, setWorkspaceReady] = useState(false);
  const [appRevealed, setAppRevealed] = useState(false);
  const [loginExiting, setLoginExiting] = useState(false);
  const [tabsReady, setTabsReady] = useState(false);
  const showedLoginRef = useRef(false);
  const destinationRef = useRef<HTMLDivElement>(null);
  const splashRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    void restore();
  }, [restore]);

  useEffect(() => {
    let active = true;
    if (!account) {
      setWorkspaceReady(false);
      void closeAccountWorkspace();
      return () => {
        active = false;
      };
    }
    setWorkspaceReady(false);
    void activateAccountWorkspace(account.id)
      .catch(() => undefined)
      .finally(() => {
        if (active) setWorkspaceReady(true);
      });
    return () => {
      active = false;
    };
  }, [account?.id]);

  // A cached account can render the app while the session is revalidated;
  // without a cached account the launch stays blank until the check resolves.
  const showApp =
    workspaceReady &&
    Boolean(account) &&
    (status === "authenticated" || status === "restoring");
  const showLogin = !showApp && status === "guest";
  const launchPending = splash !== "done" && !reduceMotion;
  const moving = splash === "playing" && !reduceMotion;
  const appSurfaceVisible =
    showApp && appRevealed && (splash === "done" || reduceMotion);

  // Let the first content frame land before the tab chrome arrives. This also
  // gives the map/cover one beat to settle instead of having the tabs pop in
  // on the exact frame the splash disappears.
  useEffect(() => {
    if (!appSurfaceVisible) {
      setTabsReady(false);
      return;
    }
    if (reduceMotion) {
      setTabsReady(true);
      return;
    }
    const timer = window.setTimeout(() => setTabsReady(true), 480);
    return () => window.clearTimeout(timer);
  }, [appSurfaceVisible, reduceMotion]);

  const launching =
    launchPending ||
    moving ||
    !showApp ||
    !appRevealed ||
    loginExiting ||
    !tabsReady;

  // The native glass tabs sit above the WebView. Keep them hidden until the
  // splash/login handoff has finished, otherwise they show through the launch
  // page and the tab captions look clipped. This must be a layout effect: the
  // mounted page checks the flag in its own passive effect before deciding
  // whether to start heavy map work behind the handwritten splash.
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (launching) {
      root.dataset.launching = "true";
      window.RouteFlowGlass?.hide();
      return () => {
        delete root.dataset.launching;
      };
    }
    delete root.dataset.launching;
    window.dispatchEvent(new CustomEvent("routeflow:launch-ready"));
    return undefined;
  }, [launching]);

  useEffect(() => {
    if (showLogin) showedLoginRef.current = true;
  }, [showLogin]);

  // Let the login page fall away before the first app frame appears. A cached
  // session that boots straight into the app skips this handoff.
  useEffect(() => {
    if (!showApp) {
      setAppRevealed(false);
      setLoginExiting(false);
      return;
    }
    if (appRevealed) return;
    if (!showedLoginRef.current || reduceMotion) {
      setAppRevealed(true);
      return;
    }
    setLoginExiting(true);
    const timer = window.setTimeout(() => {
      setAppRevealed(true);
      setLoginExiting(false);
      showedLoginRef.current = false;
    }, 420);
    return () => window.clearTimeout(timer);
  }, [showApp, appRevealed, reduceMotion]);

  useEffect(() => {
    if (showApp) setLoginLanding(undefined);
  }, [showApp]);

  useLayoutEffect(() => {
    if (!moving || !showLogin) return;
    const source = splashRef.current?.querySelector<SVGSVGElement>(".rf-wordmark");
    const target = destinationRef.current?.querySelector<SVGSVGElement>(
      ".rf-login__brand .rf-wordmark",
    );
    if (!source || !target) return;

    const elapsed = source.getAnimations()[0]?.currentTime;
    if (typeof elapsed !== "number" || elapsed >= 1200) return;

    const from = source.getBoundingClientRect();
    const to = target.getBoundingClientRect();
    if (!from.width || !to.width) return;
    setLoginLanding({
      color: getComputedStyle(target).color,
      "--rf-launch-land-x": to.left + to.width / 2 - from.left - from.width / 2 + "px",
      "--rf-launch-land-y": to.top + to.height / 2 - from.top - from.height / 2 + "px",
      "--rf-launch-land-scale": to.width / from.width,
      "--rf-launch-handoff-delay": -elapsed + "ms",
    } as CSSProperties);
  }, [moving, showLogin]);

  useEffect(() => {
    if (splash === "done") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const dismiss = () => setSplash("done");
    if (reduceMotion || media.matches) {
      dismiss();
      return;
    }

    if (splash === "waiting") {
      const start = () => {
        if (!document.hidden) setSplash("playing");
      };
      document.addEventListener("visibilitychange", start);
      media.addEventListener("change", dismiss);
      start();
      return () => {
        document.removeEventListener("visibilitychange", start);
        media.removeEventListener("change", dismiss);
      };
    }

    const cancelWhenHidden = () => {
      if (document.hidden) dismiss();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Tab") dismiss();
    };
    const timeout = window.setTimeout(dismiss, SPLASH_FALLBACK_MS);
    media.addEventListener("change", dismiss);
    document.addEventListener("visibilitychange", cancelWhenHidden);
    document.addEventListener("keydown", key);
    return () => {
      window.clearTimeout(timeout);
      media.removeEventListener("change", dismiss);
      document.removeEventListener("visibilitychange", cancelWhenHidden);
      document.removeEventListener("keydown", key);
    };
  }, [reduceMotion, splash]);

  let destination: ReactNode;
  // Do not mount the map-heavy app underneath the handwriting. The splash is
  // opaque until it hands off anyway; deferring the app keeps the first R
  // stroke on its own frame budget. The login page is still mounted during
  // the splash because the wordmark needs its landing target.
  if (appSurfaceVisible) {
    destination = <div className="rf-launch-home">{children}</div>;
  } else if (showApp && appRevealed) {
    destination = <div className="rf-launch-blank" aria-hidden="true" />;
  } else if (showLogin || loginExiting) {
    destination = (
      <Login
        english={english}
        animate={!launchPending}
        brandLanded={!launchPending && Boolean(loginLanding)}
        leaving={loginExiting}
      />
    );
  } else {
    destination = <div className="rf-launch-blank" aria-hidden="true" />;
  }

  return (
    <>
      <div ref={destinationRef} inert={launchPending}>
        {destination}
      </div>
      {moving && (
        <div
          ref={splashRef}
          className="rf-launch-splash"
          aria-hidden="true"
          style={loginLanding}
          data-to-login={Boolean(loginLanding)}
          onPointerDown={() => setSplash("done")}
          onAnimationEnd={(event) => {
            const finishedBackdrop =
              event.animationName === "rf-launch-backdrop" ||
              event.animationName === "rf-launch-login-backdrop";
            if (event.target === event.currentTarget && finishedBackdrop) {
              setSplash("done");
            }
          }}
        >
          <Wordmark animate />
        </div>
      )}
    </>
  );
}
