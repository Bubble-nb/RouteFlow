import {
  estimateStorage,
  getDatabase,
  getDatabaseHealth,
  getDatabaseStatus,
} from "../database/database";
import type {
  AppSession,
  DatabaseHealth,
  LocalUser,
  StoredTrip,
  StorageEstimate,
  TripDraftRecord,
  UserPreferences,
} from "../database/types";
import { draftRepository } from "../repositories/draftRepository";
import { historyRepository } from "../repositories/historyRepository";
import {
  preferencesRepository,
  type PreferencesPatch,
  type SettingsSnapshot,
} from "../repositories/preferencesRepository";
import {
  sessionRepository,
  type AppSessionPatch,
} from "../repositories/sessionRepository";
import {
  tripRepository,
  type TripSaveOptions,
} from "../repositories/tripRepository";
import { userRepository } from "../repositories/userRepository";
import type { JournalEntry } from "../types/journal";
import type { Trip } from "../types/trip";

export const storage = {
  /** Trip writes are serialised per trip by the repository. */
  async saveTrip(trip: Trip, options?: TripSaveOptions): Promise<void> {
    await tripRepository.save(trip, options);
  },

  async getTrip(id: string): Promise<Trip | undefined> {
    return tripRepository.getById(id);
  },

  async getStoredTrip(id: string): Promise<StoredTrip | null> {
    return tripRepository.getStoredById(id);
  },

  async getTripRevision(id: string): Promise<number> {
    return tripRepository.getRevision(id);
  },

  async listTrips(): Promise<Trip[]> {
    return tripRepository.list();
  },

  async deleteTrip(id: string): Promise<void> {
    await tripRepository.delete(id);
  },

  async getHistory(tripId: string): Promise<Trip[]> {
    return historyRepository.getSnapshots(tripId);
  },

  async saveHistory(tripId: string, snapshots: Trip[]): Promise<void> {
    await historyRepository.saveSnapshots(tripId, snapshots);
  },

  async listEditHistory(tripId: string) {
    return historyRepository.listEdits(tripId);
  },

  async saveJournalEntry(entry: JournalEntry): Promise<void> {
    const db = await getDatabase();
    await db.put("journal", entry);
  },

  async listJournalEntries(): Promise<JournalEntry[]> {
    const db = await getDatabase();
    return db.getAllFromIndex("journal", "by-createdAt");
  },

  async deleteJournalEntry(id: string): Promise<void> {
    const db = await getDatabase();
    await db.delete("journal", id);
  },

  // ---------- Local identity ----------

  async getLocalUser(): Promise<LocalUser | null> {
    return userRepository.getCurrent();
  },

  async ensureLocalUser(): Promise<LocalUser> {
    return userRepository.getOrCreate();
  },

  async updateDisplayName(displayName: string | null): Promise<LocalUser> {
    return userRepository.updateDisplayName(displayName);
  },

  // ---------- Preferences ----------

  async getPreferences(): Promise<UserPreferences | null> {
    return preferencesRepository.get();
  },

  async ensurePreferences(seed?: SettingsSnapshot): Promise<UserPreferences> {
    return preferencesRepository.getOrCreate(seed);
  },

  async updatePreferences(
    patch: PreferencesPatch,
  ): Promise<UserPreferences> {
    return preferencesRepository.update(patch);
  },

  async updatePreferencesFromSettings(
    settings: SettingsSnapshot,
  ): Promise<UserPreferences> {
    return preferencesRepository.updateFromSettings(settings);
  },

  async markBackupGenerated(at?: string): Promise<UserPreferences> {
    return preferencesRepository.markBackupGenerated(at);
  },

  // ---------- App session ----------

  async getSession(): Promise<AppSession | null> {
    return sessionRepository.get();
  },

  async saveSession(patch: AppSessionPatch): Promise<AppSession> {
    return sessionRepository.save(patch);
  },

  async clearSession(): Promise<void> {
    return sessionRepository.clear();
  },

  /** Remove user data but keep the local identity and preferences. */
  async resetLocalData(): Promise<void> {
    const db = await getDatabase();
    const stores = [
      "trips",
      "history",
      "journal",
      "trip_drafts",
      "edit_history",
      "app_sessions",
      "temporary_assets",
      "moments",
      "momentMedia",
      "momentMediaBlobs",
    ] as const;
    const tx = db.transaction(stores, "readwrite");
    await Promise.all(
      stores.map((name) =>
        tx.objectStore(name as Parameters<typeof tx.objectStore>[0]).clear(),
      ),
    );
    await tx.done;
  },

  // ---------- Drafts ----------

  async getCurrentDraft(): Promise<TripDraftRecord | null> {
    return draftRepository.getCurrent();
  },

  async saveDraft(
    data: unknown,
    source: TripDraftRecord["source"] = "text",
    stage: TripDraftRecord["stage"] = "reviewing",
  ): Promise<TripDraftRecord> {
    return draftRepository.saveCurrent(data, source, stage);
  },

  async clearDraft(): Promise<void> {
    return draftRepository.clearCurrent();
  },

  // ---------- Diagnostics ----------

  getDatabaseStatus,
  getDatabaseHealth,
  estimateStorage,

  async health(): Promise<DatabaseHealth> {
    return getDatabaseHealth();
  },

  async storageEstimate(): Promise<StorageEstimate> {
    return estimateStorage();
  },
};
