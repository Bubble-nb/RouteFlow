import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

// Must run before App (and therefore the router module) is evaluated.
import "./lib/launchRoute";
import App from "./App";
import { installHardwareBackBridge } from "./lib/hardwareBack";
import "./index.css";
import "./import.css";
import "./optimize.css";
import "./execution.css";
import "./v11.css";
import "./travel.css";
import "./tt.css";
import "./tt-pages.css";
import "./tt-flows.css";
import "./tt-type.css";
import "./ultra-glass.css";
import "./features/moments/moments.css";
import "./features/moments/records-v2.css";
import "./features/memories/memories.css";
import "./features/collections/collections.css";
import "./features/journals/journals.css";
import "./features/journals/journals-editor.css";
import "./features/journals/journals-preview.css";
import "./features/creative/creative.css";
import "./features/trace/trace.css";
import "./features/auth/auth.css";
import "./features/profile/profile-edit.css";
import "./features/journey/journey.css";
import "./features/journey/journey-sheet.css";
import "./apple-motion.css";

installHardwareBackBridge();

const container = document.getElementById("root");
if (!container) {
  throw new Error("Missing #root element");
}
const root = createRoot(container);

// The account workspace is opened by LaunchGate once authentication is known,
// so no local data is ever read or written outside a signed-in workspace.
root.render(
  <StrictMode>
    <App />
  </StrictMode>,
);

if ("serviceWorker" in navigator && import.meta.env.PROD) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((registration) => {
        const announce = () => {
          if (registration.waiting && navigator.serviceWorker.controller) {
            window.dispatchEvent(new CustomEvent("routeflow:update-ready"));
          }
        };
        const checkForUpdate = () => {
          void registration.update().catch(() => undefined);
        };
        announce();
        checkForUpdate();
        registration.addEventListener("updatefound", () => {
          const worker = registration.installing;
          worker?.addEventListener("statechange", () => {
            if (worker.state === "installed") announce();
          });
        });
        // iOS Safari may keep a home-screen process alive for days without a
        // navigation; check when it returns to the foreground as well.
        document.addEventListener("visibilitychange", () => {
          if (document.visibilityState === "visible") checkForUpdate();
        });
      })
      .catch(() => {
        // Offline shell should never block the app from running online.
      });
  });
}
