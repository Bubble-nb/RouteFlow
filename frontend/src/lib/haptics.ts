import { useSettings } from "../stores/settingsStore";

export type HapticKind = "tap" | "select" | "success" | "warning";

declare global {
  interface Window {
    RouteFlowHaptics?: {
      play(kind: string): void;
    };
  }
}

/**
 * Light touch feedback for taps and direct interactions. The APK bridges to
 * Android's performHapticFeedback (system haptics setting is respected);
 * supported Android browsers fall back to the Vibration API.
 */
export function haptic(kind: HapticKind = "tap"): void {
  if (!useSettings.getState().haptics) return;

  const bridge = window.RouteFlowHaptics;
  if (bridge?.play) {
    bridge.play(kind);
    return;
  }

  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
    return;
  }
  if (kind === "success") navigator.vibrate([8, 24, 8]);
  else if (kind === "warning") navigator.vibrate([12, 28, 12]);
  else navigator.vibrate(kind === "select" ? 10 : 7);
}
