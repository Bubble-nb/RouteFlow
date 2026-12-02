import { useEffect, useState } from "react";

import {
  resolveTheme,
  useSettings,
  type MapStyle,
} from "../stores/settingsStore";

const QUERY = "(prefers-color-scheme: dark)";

/** Resolves the user preference against the live OS appearance. */
export function useResolvedTheme(): "light" | "dark" {
  const mode = useSettings((state) => state.theme);
  const [systemDark, setSystemDark] = useState(() =>
    typeof window === "undefined" ? false : window.matchMedia(QUERY).matches,
  );

  useEffect(() => {
    const media = window.matchMedia(QUERY);
    const onChange = (event: MediaQueryListEvent) => setSystemDark(event.matches);
    setSystemDark(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  return resolveTheme(mode, systemDark);
}


/** Full-colour AMap presets: never fall back to grayscale on either theme. */
export function amapStyleFor(
  resolvedTheme: "light" | "dark",
  mapStyle: MapStyle,
): string {
  // Follow the app theme: deep blue remains coloured enough to read markers,
  // unlike the near-monochrome AMap "dark" preset.
  if (resolvedTheme === "dark") return "amap://styles/darkblue";
  return mapStyle === "fresh"
    ? "amap://styles/fresh"
    : "amap://styles/normal";
}
