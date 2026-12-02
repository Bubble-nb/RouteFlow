import { getDatabase } from "../database/database";
import { publishDataChange } from "../services/dataEvents";
import type {
  AppLanguage,
  AppMapStyle,
  AppTheme,
  ReducedMotionPreference,
  UserPreferences,
} from "../database/types";
import type { TransportMode } from "../types/trip";

export interface PreferencesPatch {
  appearance?: Partial<UserPreferences["appearance"]>;
  planning?: Partial<UserPreferences["planning"]>;
  storage?: Partial<UserPreferences["storage"]>;
  updatedAt?: string;
}

export interface SettingsSnapshot {
  theme: AppTheme;
  language: AppLanguage;
  mapStyle: AppMapStyle;
  reduceMotion: boolean;
  defaultTransport: TransportMode;
  showStats: boolean;
}

const DEFAULT_PREFERENCES: UserPreferences = {
  id: "default",
  appearance: {
    theme: "system",
    language: "zh",
    mapTheme: "normal",
    reducedMotion: "system",
  },
  planning: {
    defaultTransport: "walking",
    optimizationTarget: "distance",
    showStats: true,
  },
  storage: {
    backupReminderEnabled: true,
    lastBackupGeneratedAt: null,
  },
  updatedAt: "1970-01-01T00:00:00.000Z",
};

const THEMES: AppTheme[] = ["system", "light", "dark"];
const LANGUAGES: AppLanguage[] = ["zh", "en"];
const MAP_THEMES: AppMapStyle[] = ["normal", "fresh"];
const MOTION: ReducedMotionPreference[] = ["system", "enabled", "disabled"];
const TRANSPORT: TransportMode[] = [
  "walking",
  "cycling",
  "driving",
  "transit",
  "unknown",
];

function oneOf<T extends string>(
  value: unknown,
  options: readonly T[],
  fallback: T,
): T {
  return typeof value === "string" && (options as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function boolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function normalize(input: unknown): UserPreferences {
  const raw = (typeof input === "object" && input !== null
    ? input
    : {}) as Partial<UserPreferences>;
  const appearance = (raw.appearance ?? {}) as Partial<
    UserPreferences["appearance"]
  >;
  const planning = (raw.planning ?? {}) as Partial<UserPreferences["planning"]>;
  const storage = (raw.storage ?? {}) as Partial<UserPreferences["storage"]>;
  return {
    id: "default",
    appearance: {
      theme: oneOf(appearance.theme, THEMES, DEFAULT_PREFERENCES.appearance.theme),
      language: oneOf(
        appearance.language,
        LANGUAGES,
        DEFAULT_PREFERENCES.appearance.language,
      ),
      mapTheme: oneOf(
        appearance.mapTheme,
        MAP_THEMES,
        DEFAULT_PREFERENCES.appearance.mapTheme,
      ),
      reducedMotion: oneOf(
        appearance.reducedMotion,
        MOTION,
        DEFAULT_PREFERENCES.appearance.reducedMotion,
      ),
    },
    planning: {
      defaultTransport: oneOf(
        planning.defaultTransport,
        TRANSPORT,
        DEFAULT_PREFERENCES.planning.defaultTransport,
      ),
      optimizationTarget:
        planning.optimizationTarget === "duration" ? "duration" : "distance",
      showStats: boolean(
        planning.showStats,
        DEFAULT_PREFERENCES.planning.showStats,
      ),
    },
    storage: {
      backupReminderEnabled: boolean(
        storage.backupReminderEnabled,
        DEFAULT_PREFERENCES.storage.backupReminderEnabled,
      ),
      lastBackupGeneratedAt:
        typeof storage.lastBackupGeneratedAt === "string"
          ? storage.lastBackupGeneratedAt
          : null,
    },
    updatedAt:
      typeof raw.updatedAt === "string"
        ? raw.updatedAt
        : DEFAULT_PREFERENCES.updatedAt,
  };
}

export function settingsToPreferences(
  settings: SettingsSnapshot,
  current?: UserPreferences,
): UserPreferences {
  const base = current ?? DEFAULT_PREFERENCES;
  return normalize({
    ...base,
    appearance: {
      ...base.appearance,
      theme: settings.theme,
      language: settings.language,
      mapTheme: settings.mapStyle,
      reducedMotion: settings.reduceMotion ? "enabled" : "system",
    },
    planning: {
      ...base.planning,
      defaultTransport: settings.defaultTransport,
      showStats: settings.showStats,
    },
    updatedAt: new Date().toISOString(),
  });
}

export function preferencesToSettings(preferences: UserPreferences): SettingsSnapshot {
  const normalized = normalize(preferences);
  return {
    theme: normalized.appearance.theme,
    language: normalized.appearance.language,
    mapStyle: normalized.appearance.mapTheme,
    reduceMotion: normalized.appearance.reducedMotion === "enabled",
    defaultTransport: normalized.planning.defaultTransport,
    showStats: normalized.planning.showStats,
  };
}

export const preferencesRepository = {
  async get(): Promise<UserPreferences | null> {
    const db = await getDatabase();
    const value = await db.get("user_preferences", "default");
    return value ? normalize(value) : null;
  },

  async getOrCreate(seed?: SettingsSnapshot): Promise<UserPreferences> {
    const existing = await this.get();
    if (existing) return existing;
    const next = seed
      ? settingsToPreferences(seed)
      : normalize(DEFAULT_PREFERENCES);
    const withTimestamp: UserPreferences = {
      ...next,
      updatedAt: new Date().toISOString(),
    };
    const db = await getDatabase();
    const tx = db.transaction("user_preferences", "readwrite");
    await tx.objectStore("user_preferences").put(withTimestamp);
    await tx.done;
    return withTimestamp;
  },

  async update(patch: PreferencesPatch): Promise<UserPreferences> {
    const current = (await this.get()) ?? (await this.getOrCreate());
    const next = normalize({
      ...current,
      ...patch,
      appearance: { ...current.appearance, ...(patch.appearance ?? {}) },
      planning: { ...current.planning, ...(patch.planning ?? {}) },
      storage: { ...current.storage, ...(patch.storage ?? {}) },
      updatedAt: new Date().toISOString(),
    });
    const db = await getDatabase();
    const tx = db.transaction("user_preferences", "readwrite");
    await tx.objectStore("user_preferences").put(next);
    await tx.done;
    publishDataChange({
      entityType: "preferences",
      entityId: "default",
      action: "updated",
    });
    return next;
  },

  async updateFromSettings(settings: SettingsSnapshot): Promise<UserPreferences> {
    const current = (await this.get()) ?? (await this.getOrCreate(settings));
    return this.update(settingsToPreferences(settings, current));
  },

  async reset(): Promise<UserPreferences> {
    const next = {
      ...normalize(DEFAULT_PREFERENCES),
      updatedAt: new Date().toISOString(),
    };
    const db = await getDatabase();
    const tx = db.transaction("user_preferences", "readwrite");
    await tx.objectStore("user_preferences").put(next);
    await tx.done;
    return next;
  },

  async markBackupGenerated(at = new Date().toISOString()): Promise<UserPreferences> {
    return this.update({ storage: { lastBackupGeneratedAt: at } });
  },
};
