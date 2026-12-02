import { readImportDraft, restoreImportDraftSession } from "../features/import/importDraft";
import { migrateJournalEntriesToMoments } from "../features/moments/services/momentMigration";
import { preferencesToSettings } from "../repositories/preferencesRepository";
import { storage } from "../services/storage";
import { useSettings, type SettingsState } from "../stores/settingsStore";

let started = false;
let syncStarted = false;
let syncTimer: number | null = null;

type SettingsValues = Pick<
  SettingsState,
  | "theme"
  | "language"
  | "mapStyle"
  | "reduceMotion"
  | "defaultTransport"
  | "showStats"
>;

function settingsValues(): SettingsValues {
  const state = useSettings.getState();
  return {
    theme: state.theme,
    language: state.language,
    mapStyle: state.mapStyle,
    reduceMotion: state.reduceMotion,
    defaultTransport: state.defaultTransport,
    showStats: state.showStats,
  };
}

/** Write preference changes after the UI has settled, not on every keystroke. */
function startPreferenceSync(): void {
  if (syncStarted) return;
  syncStarted = true;
  useSettings.subscribe((state) => {
    const values: SettingsValues = {
      theme: state.theme,
      language: state.language,
      mapStyle: state.mapStyle,
      reduceMotion: state.reduceMotion,
      defaultTransport: state.defaultTransport,
      showStats: state.showStats,
    };
    if (syncTimer !== null) window.clearTimeout(syncTimer);
    syncTimer = window.setTimeout(() => {
      syncTimer = null;
      void storage
        .updatePreferencesFromSettings(values)
        .catch(() => undefined);
    }, 220);
  });
}

async function restoreSessionIntoBrowserTab(): Promise<void> {
  const session = await storage.getSession();
  if (!session?.activeTripId || !session.activeDayId) return;
  const trip = await storage.getTrip(session.activeTripId);
  const index = trip?.days.findIndex((day) => day.id === session.activeDayId) ?? -1;
  if (!trip || index < 0) return;
  const stopKey = `routeflow:execution:${trip.id}:${index}`;
  const scrollKey = `routeflow:execution-scroll:${trip.id}:${index}`;
  if (!sessionStorage.getItem(stopKey) && session.selectedStopId) {
    sessionStorage.setItem(stopKey, session.selectedStopId);
  }
  if (
    !sessionStorage.getItem(scrollKey) &&
    Number.isFinite(session.listScrollOffset) &&
    session.listScrollOffset > 0
  ) {
    sessionStorage.setItem(scrollKey, String(session.listScrollOffset));
  }
}

async function restoreDraftIntoBrowserTab(): Promise<void> {
  if (readImportDraft()) return;
  const draft = await storage.getCurrentDraft();
  if (!draft) return;
  const restored = restoreImportDraftSession(draft.data);
  if (!restored) {
    await storage.clearDraft().catch(() => undefined);
  }
}

/**
 * One-time local-data bootstrap. Rendering must not depend on it; the app is
 * deliberately allowed to start if IndexedDB is unavailable.
 */
export function bootstrapLocalData(): Promise<void> {
  if (started) return Promise.resolve();
  started = true;
  return (async () => {
    try {
      await storage.ensureLocalUser();
      const localUpdatedAt = Date.parse(useSettings.getState().updatedAt) || 0;
      let preferences = await storage.ensurePreferences(settingsValues());
      const durableUpdatedAt = Date.parse(preferences.updatedAt) || 0;
      if (localUpdatedAt > durableUpdatedAt) {
        preferences = await storage.updatePreferencesFromSettings(settingsValues());
      }
      useSettings.setState({
        ...preferencesToSettings(preferences),
        updatedAt: preferences.updatedAt,
      });
      startPreferenceSync();
      await migrateJournalEntriesToMoments();
      await restoreSessionIntoBrowserTab();
      await restoreDraftIntoBrowserTab();
    } catch (error) {
      if (import.meta.env.DEV) {
        console.warn("RouteFlow local data bootstrap failed", error);
      }
    }
  })();
}

/** Re-arm bootstrap when the signed-in account (and therefore its database)
 * changes. The settings subscription is intentionally kept alive; it always
 * writes to whichever account database is active. */
export function resetBootstrapForWorkspace(): void {
  started = false;
  if (syncTimer !== null) window.clearTimeout(syncTimer);
  syncTimer = null;
}

/** For tests only. */
export function resetBootstrapForTests(): void {
  started = false;
  syncStarted = false;
  if (syncTimer !== null) window.clearTimeout(syncTimer);
  syncTimer = null;
}
