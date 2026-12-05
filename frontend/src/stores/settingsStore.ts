import { create } from "zustand";
import { persist } from "zustand/middleware";

import type { TransportMode } from "../types/trip";

export type ThemeMode = "system" | "light" | "dark";
export type Language = "zh" | "en";
export type MapStyle = "normal" | "fresh";
export type UIFont = "display" | "system";

export interface SettingsState {
  /** Local edit timestamp, used to reconcile durable preferences on boot. */
  updatedAt: string;
  theme: ThemeMode;
  language: Language;
  mapStyle: MapStyle;
  uiFont: UIFont;
  reduceMotion: boolean;
  haptics: boolean;
  defaultTransport: TransportMode;
  transportDefaultMigrated?: boolean;
  showStats: boolean;
  setTheme: (theme: ThemeMode) => void;
  setLanguage: (language: Language) => void;
  setMapStyle: (mapStyle: MapStyle) => void;
  setUiFont: (uiFont: UIFont) => void;
  setReduceMotion: (reduceMotion: boolean) => void;
  setHaptics: (haptics: boolean) => void;
  setDefaultTransport: (transport: TransportMode) => void;
  setShowStats: (showStats: boolean) => void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      updatedAt: "1970-01-01T00:00:00.000Z",
      theme: "system",
      language: "zh",
      mapStyle: "normal",
      uiFont: "display",
      reduceMotion: false,
      haptics: true,
      defaultTransport: "transit",
      transportDefaultMigrated: true,
      showStats: true,
      setTheme: (theme) =>
        set({ theme, updatedAt: new Date().toISOString() }),
      setLanguage: (language) =>
        set({ language, updatedAt: new Date().toISOString() }),
      setMapStyle: (mapStyle) =>
        set({ mapStyle, updatedAt: new Date().toISOString() }),
      setUiFont: (uiFont) =>
        set({ uiFont, updatedAt: new Date().toISOString() }),
      setReduceMotion: (reduceMotion) =>
        set({ reduceMotion, updatedAt: new Date().toISOString() }),
      setHaptics: (haptics) =>
        set({ haptics, updatedAt: new Date().toISOString() }),
      setDefaultTransport: (defaultTransport) =>
        set({ defaultTransport, updatedAt: new Date().toISOString() }),
      setShowStats: (showStats) =>
        set({ showStats, updatedAt: new Date().toISOString() }),
    }),
    {
      name: "routeflow:settings",
      // Earlier builds exposed AMap's "grey" preset, which is actually a dark
      // map. Migrate it back to a guaranteed light style.
      merge: (persisted, current) => {
        const next = { ...current, ...(persisted as Partial<SettingsState>) };
        if ((next.mapStyle as string) !== "normal" && (next.mapStyle as string) !== "fresh") {
          next.mapStyle = "normal";
        }
        if (!next.transportDefaultMigrated) {
          // Existing installs asked for public transport as the new-trip
          // default; migrate them once, while still allowing a later manual
          // choice to stick.
          next.defaultTransport = "transit";
          next.transportDefaultMigrated = true;
        }
        return next;
      },
    },
  ),
);

export function getLanguage(): Language {
  return useSettings.getState().language;
}

export function resolveTheme(mode: ThemeMode, systemDark: boolean): "light" | "dark" {
  return mode === "system" ? (systemDark ? "dark" : "light") : mode;
}
