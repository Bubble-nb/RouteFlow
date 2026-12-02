import { openDB, type DBSchema, type IDBPDatabase } from "idb";

import { createId } from "../lib/id";
import type { JournalEntry } from "../types/journal";
import type { Trip } from "../types/trip";
import {
  DATABASE_MIGRATIONS,
  DATABASE_VERSION,
} from "./migrations/migrationRegistry";
import type {
  AppMetadata,
  AppSession,
  DatabaseHealth,
  DatabaseStatus,
  EditHistoryRecord,
  Folder,
  Journey,
  JournalBlock,
  JournalJourney,
  JournalMoment,
  JourneyCheckpoint,
  JourneyFolder,
  JourneyGap,
  JourneyMoment,
  LocalUser,
  MemoryCollection,
  MemoryCollectionItem,
  Moment,
  MomentMedia,
  TrackPoint,
  TrackSegment,
  MomentMediaBlobRecord,
  StorageEstimate,
  StoredTrip,
  TemporaryAsset,
  TravelJournal,
  TripDraftRecord,
  TripHistoryRecord,
  UserPreferences,
} from "./types";

interface RouteFlowDBSchema extends DBSchema {
  trips: {
    key: string;
    value: StoredTrip;
    indexes: {
      "by-updatedAt": string;
      "by-owner-updatedAt": [string, string];
    };
  };
  history: {
    key: string;
    value: TripHistoryRecord;
  };
  journal: {
    key: string;
    value: JournalEntry;
    indexes: { "by-createdAt": string };
  };
  local_users: {
    key: string;
    value: LocalUser;
    indexes: { "by-createdAt": string };
  };
  user_preferences: {
    key: string;
    value: UserPreferences;
  };
  trip_drafts: {
    key: string;
    value: TripDraftRecord;
    indexes: { "by-tripId": string; "by-updatedAt": string };
  };
  edit_history: {
    key: string;
    value: EditHistoryRecord;
    indexes: {
      "by-tripId": string;
      "by-createdAt": string;
      "by-trip-createdAt": [string, string];
    };
  };
  app_sessions: {
    key: string;
    value: AppSession;
    indexes: { "by-updatedAt": string };
  };
  app_metadata: {
    key: string;
    value: AppMetadata;
  };
  temporary_assets: {
    key: string;
    value: TemporaryAsset;
    indexes: { "by-expiresAt": string };
  };
  moments: {
    key: string;
    value: Moment;
    indexes: {
      "by-occurredAt": string;
      "by-createdAt": string;
      "by-tripId": string;
      "by-dayId": string;
      "by-stopId": string;
      "by-folderId": string;
      "by-folder-occurredAt": [string, string];
    };
  };
  momentMedia: {
    key: string;
    value: MomentMedia;
    indexes: { "by-momentId": string; "by-createdAt": string };
  };
  momentMediaBlobs: {
    key: string;
    value: MomentMediaBlobRecord;
  };
  memory_collections: {
    key: string;
    value: MemoryCollection;
    indexes: {
      "by-ownerId": string;
      "by-updatedAt": string;
      "by-owner-updatedAt": [string, string];
    };
  };
  memory_collection_items: {
    key: string;
    value: MemoryCollectionItem;
    indexes: {
      "by-collectionId": string;
      "by-momentId": string;
      "by-collection-sort": [string, number];
      "by-collection-moment": [string, string];
    };
  };
  journeys: {
    key: string;
    value: Journey;
    indexes: {
      "by-ownerId": string;
      "by-status": string;
      "by-startedAt": string;
      "by-folder-startedAt": [string, string];
    };
  };
  track_points: {
    key: string;
    value: TrackPoint;
    indexes: {
      "by-journeyId": string;
      "by-journey-seq": [string, number];
      "by-segment-seq": [string, number];
    };
  };
  track_segments: {
    key: string;
    value: TrackSegment;
    indexes: { "by-journey-order": [string, number] };
  };
  journey_gaps: {
    key: string;
    value: JourneyGap;
    indexes: { "by-journeyId": string };
  };
  journey_moments: {
    key: string;
    value: JourneyMoment;
    indexes: {
      "by-journeyId": string;
      "by-momentId": string;
      "by-journey-moment": [string, string];
    };
  };
  journey_checkpoints: {
    key: string;
    value: JourneyCheckpoint;
    indexes: { "by-journeyId": string };
  };
  journey_folders: {
    key: string;
    value: JourneyFolder;
    indexes: { "by-ownerId": string; "by-type": string };
  };
  creative_works: {
    key: string;
    value: import("./types").CreativeWorkRecord;
    indexes: {
      "by-ownerId": string;
      "by-journalId": string;
      "by-journal-kind": [string, string];
      "by-updatedAt": string;
    };
  };
  creative_versions: {
    key: string;
    value: import("./types").CreativeVersionRecord;
    indexes: {
      "by-workId": string;
      "by-work-createdAt": [string, string];
    };
  };
  folders: {
    key: string;
    value: Folder;
    indexes: {
      "by-owner-type": [string, string];
      "by-owner-type-sort": [string, string, number];
    };
  };
  travel_journals: {
    key: string;
    value: TravelJournal;
    indexes: {
      "by-ownerId": string;
      "by-owner-updatedAt": [string, string];
    };
  };
  journal_journeys: {
    key: [string, string];
    value: JournalJourney;
    indexes: {
      "by-journalId": string;
      "by-journeyId": string;
      "by-journal-sort": [string, number];
    };
  };
  journal_moments: {
    key: [string, string];
    value: JournalMoment;
    indexes: {
      "by-journalId": string;
      "by-momentId": string;
    };
  };
  journal_blocks: {
    key: string;
    value: JournalBlock;
    indexes: {
      "by-journalId": string;
      "by-journal-sort": [string, number];
    };
  };
}

export type RouteFlowDB = IDBPDatabase<RouteFlowDBSchema>;

const DB_NAME = "routeflow";
const ACCOUNT_DB_PREFIX = "routeflow-account-";
const FOUNDATION_KEY = "dataFoundationVersion";
const FOUNDATION_VERSION = 1;

let activeDatabaseName = DB_NAME;
let dbPromise: Promise<RouteFlowDB> | null = null;
let status: DatabaseStatus = "idle";
let lastError: string | null = null;
let ownerId: string | null = null;
let initialized = false;

/**
 * Each signed-in account gets its own IndexedDB file. Photos, journals,
 * Moments, trips and drafts therefore never mix between accounts on the same
 * browser. The original `routeflow` database is kept as the migration source
 * for the first account that signs in after this change.
 */
export function databaseNameForAccount(accountId: string | null): string {
  const safe = accountId?.replace(/[^A-Za-z0-9_-]/g, "");
  return safe ? `${ACCOUNT_DB_PREFIX}${safe}` : DB_NAME;
}

export function setDatabaseAccount(accountId: string | null): void {
  activeDatabaseName = databaseNameForAccount(accountId);
}

export function getActiveDatabaseName(): string {
  return activeDatabaseName;
}

export async function openUninitializedAccountDatabase(): Promise<RouteFlowDB> {
  return openRouteFlowDatabase(false);
}

export async function closeDatabase(): Promise<void> {
  const pending = dbPromise;
  dbPromise = null;
  initialized = false;
  ownerId = null;
  status = "idle";
  lastError = null;
  if (pending) {
    try {
      const db = await pending;
      db.close();
    } catch {
      // A failed open has nothing to close.
    }
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function now(): string {
  return new Date().toISOString();
}

function isStoredTrip(value: unknown): value is StoredTrip {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.ownerId === "string" &&
    typeof record.revision === "number" &&
    typeof record.data === "object" &&
    record.data !== null
  );
}

function createLocalUser(): LocalUser {
  const timestamp = now();
  return {
    id: createId(),
    identityType: "LOCAL",
    displayName: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

/**
 * Migrate v1-v3 data without deleting anything. Trips become thin
 * storage wrappers; the public Trip object stays in `data`.
 */
async function initializeDatabase(db: RouteFlowDB): Promise<void> {
  if (initialized) return;
  status = "migrating";
  initialized = true;

  const tx = db.transaction(["trips", "local_users", "app_metadata"], "readwrite");
  try {
    const usersStore = tx.objectStore("local_users");
    const metadataStore = tx.objectStore("app_metadata");
    const foundationMeta = await metadataStore.get(FOUNDATION_KEY);
    const existingUsers = await usersStore.getAll();
    let user = existingUsers[0];

    if (!user) {
      user = createLocalUser();
      await usersStore.put(user);
    }
    ownerId = user.id;

    if (foundationMeta?.value !== FOUNDATION_VERSION) {
      const tripsStore = tx.objectStore("trips");
      const existingTrips = (await tripsStore.getAll()) as unknown[];
      for (const value of existingTrips) {
        if (isStoredTrip(value)) continue;
        const legacy = value as Partial<Trip>;
        if (typeof legacy.id !== "string") continue;
        const createdAt = legacy.createdAt || now();
        const updatedAt = legacy.updatedAt || createdAt;
        const wrapped: StoredTrip = {
          id: legacy.id,
          ownerId: user.id,
          revision: 1,
          data: legacy as Trip,
          createdAt,
          updatedAt,
        };
        await tripsStore.put(wrapped);
      }
      await metadataStore.put({
        key: FOUNDATION_KEY,
        value: FOUNDATION_VERSION,
        updatedAt: now(),
      });
    }

    // An app/browser crash can leave a route segment in "loading". Never keep
    // showing a permanent spinner; recover it to pending on the next launch.
    const tripsStoreForRepair = tx.objectStore("trips");
    const storedTrips = (await tripsStoreForRepair.getAll()) as unknown[];
    for (const value of storedTrips) {
      if (!isStoredTrip(value)) continue;
      let changed = false;
      const days = value.data.days.map((day) => {
        const segments = day.segments.map((segment) => {
          if (segment.status !== "loading") return segment;
          changed = true;
          return { ...segment, status: "pending" as const };
        });
        return changed ? { ...day, segments } : day;
      });
      if (!changed) continue;
      await tripsStoreForRepair.put({
        ...value,
        revision: value.revision + 1,
        data: { ...value.data, days },
        updatedAt: now(),
      });
    }

    await metadataStore.put({
      key: "ownerId",
      value: user.id,
      updatedAt: now(),
    });
    await tx.done;
    status = "ready";
    lastError = null;
  } catch (error) {
    lastError = errorText(error);
    status = "error";
    throw error;
  }
}

async function initializeFolders(db: RouteFlowDB): Promise<void> {
  const users = await db.getAll("local_users");
  const user = users[0];
  if (!user) return;
  const timestamp = now();
  const tx = db.transaction(
    ["folders", "journey_folders", "moments", "journeys", "app_metadata"],
    "readwrite",
  );
  const folderStore = tx.objectStore("folders");
  const existing = await folderStore.getAll();
  const placeDefault =
    existing.find(
      (folder) => folder.type === "PLACE_COLLECTION" && folder.isDefault,
    ) ??
    ({
      id: createId(),
      ownerId: user.id,
      type: "PLACE_COLLECTION",
      name: "默认收藏",
      isDefault: true,
      sortOrder: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
      revision: 1,
    } satisfies Folder);
  if (!existing.some((folder) => folder.id === placeDefault.id)) {
    await folderStore.put(placeDefault);
  }

  const oldFolders = await tx.objectStore("journey_folders").getAll();
  let journeyDefault =
    existing.find(
      (folder) => folder.type === "JOURNEY_COLLECTION" && folder.isDefault,
    ) ?? null;
  if (!journeyDefault) {
    const oldDefault = oldFolders[0];
    journeyDefault = {
      id: oldDefault?.id ?? createId(),
      ownerId: user.id,
      type: "JOURNEY_COLLECTION",
      name: oldDefault?.name ?? "默认旅程",
      isDefault: true,
      sortOrder: 0,
      createdAt: oldDefault?.createdAt ?? timestamp,
      updatedAt: oldDefault?.updatedAt ?? timestamp,
      revision: 1,
    };
  }
  for (const oldFolder of oldFolders) {
    if (existing.some((folder) => folder.id === oldFolder.id)) continue;
    await folderStore.put({
      id: oldFolder.id,
      ownerId: oldFolder.ownerId,
      type: "JOURNEY_COLLECTION",
      name: oldFolder.name,
      isDefault: oldFolder.id === journeyDefault.id,
      sortOrder: oldDefaultSort(oldFolders, oldFolder.id),
      createdAt: oldFolder.createdAt,
      updatedAt: oldFolder.updatedAt,
      revision: 1,
    });
  }
  if (!existing.some((folder) => folder.id === journeyDefault.id)) {
    await folderStore.put(journeyDefault);
  }

  const validIds = new Set(
    (await folderStore.getAll()).map((folder) => folder.id),
  );
  const moments = await tx.objectStore("moments").getAll();
  for (const moment of moments) {
    const folderId =
      moment.folderId && validIds.has(moment.folderId)
        ? moment.folderId
        : placeDefault.id;
    if (folderId !== moment.folderId) {
      await tx.objectStore("moments").put({
        ...moment,
        folderId,
      });
    }
  }
  const journeys = await tx.objectStore("journeys").getAll();
  for (const journey of journeys) {
    if (journey.folderId && validIds.has(journey.folderId)) continue;
    await tx.objectStore("journeys").put({
      ...journey,
      folderId: journeyDefault.id,
      updatedAt: timestamp,
    });
  }
  await tx.objectStore("app_metadata").put({
    key: "folderFoundationVersion",
    value: 1,
    updatedAt: timestamp,
  });
  await tx.done;
}

function oldDefaultSort(
  folders: { id: string; createdAt: string }[],
  id: string,
): number {
  return folders
    .slice()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .findIndex((folder) => folder.id === id);
}

function openRouteFlowDatabase(initialize = true): Promise<RouteFlowDB> {
  status = "initializing";
  const promise = openDB<RouteFlowDBSchema>(activeDatabaseName, DATABASE_VERSION, {
    upgrade(db, oldVersion, _newVersion, tx) {
      if (oldVersion < 1) {
        const trips = db.createObjectStore("trips", { keyPath: "id" });
        trips.createIndex("by-updatedAt", "updatedAt");
      }
      if (oldVersion < 2) {
        db.createObjectStore("history", { keyPath: "tripId" });
      }
      if (oldVersion < 3) {
        const journal = db.createObjectStore("journal", { keyPath: "id" });
        journal.createIndex("by-createdAt", "createdAt");
      }
      if (oldVersion < 4) {
        if (!db.objectStoreNames.contains("local_users")) {
          const users = db.createObjectStore("local_users", { keyPath: "id" });
          users.createIndex("by-createdAt", "createdAt");
        }
        if (!db.objectStoreNames.contains("user_preferences")) {
          db.createObjectStore("user_preferences", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("trip_drafts")) {
          const drafts = db.createObjectStore("trip_drafts", { keyPath: "id" });
          drafts.createIndex("by-tripId", "tripId");
          drafts.createIndex("by-updatedAt", "updatedAt");
        }
        if (!db.objectStoreNames.contains("edit_history")) {
          const history = db.createObjectStore("edit_history", { keyPath: "id" });
          history.createIndex("by-tripId", "tripId");
          history.createIndex("by-createdAt", "createdAt");
          history.createIndex("by-trip-createdAt", ["tripId", "createdAt"]);
        }
        if (!db.objectStoreNames.contains("app_sessions")) {
          const sessions = db.createObjectStore("app_sessions", { keyPath: "id" });
          sessions.createIndex("by-updatedAt", "updatedAt");
        }
        if (!db.objectStoreNames.contains("app_metadata")) {
          db.createObjectStore("app_metadata", { keyPath: "key" });
        }
        if (!db.objectStoreNames.contains("temporary_assets")) {
          const assets = db.createObjectStore("temporary_assets", { keyPath: "id" });
          assets.createIndex("by-expiresAt", "expiresAt");
        }
        if (db.objectStoreNames.contains("trips")) {
          const trips = tx.objectStore("trips");
          if (!trips.indexNames.contains("by-owner-updatedAt")) {
            trips.createIndex("by-owner-updatedAt", ["ownerId", "updatedAt"]);
          }
        }
        void DATABASE_MIGRATIONS[4];
      }
      if (oldVersion < 5) {
        if (!db.objectStoreNames.contains("moments")) {
          const moments = db.createObjectStore("moments", { keyPath: "id" });
          moments.createIndex("by-occurredAt", "occurredAt");
          moments.createIndex("by-createdAt", "createdAt");
          moments.createIndex("by-tripId", "tripId");
          moments.createIndex("by-dayId", "dayId");
          moments.createIndex("by-stopId", "stopId");
        }
        if (!db.objectStoreNames.contains("momentMedia")) {
          const media = db.createObjectStore("momentMedia", { keyPath: "id" });
          media.createIndex("by-momentId", "momentId");
          media.createIndex("by-createdAt", "createdAt");
        }
        if (!db.objectStoreNames.contains("momentMediaBlobs")) {
          db.createObjectStore("momentMediaBlobs", { keyPath: "id" });
        }
        void DATABASE_MIGRATIONS[5];
      }
      if (oldVersion < 6) {
        if (!db.objectStoreNames.contains("memory_collections")) {
          const collections = db.createObjectStore("memory_collections", {
            keyPath: "id",
          });
          collections.createIndex("by-ownerId", "ownerId");
          collections.createIndex("by-updatedAt", "updatedAt");
          collections.createIndex("by-owner-updatedAt", ["ownerId", "updatedAt"]);
        }
        if (!db.objectStoreNames.contains("memory_collection_items")) {
          const items = db.createObjectStore("memory_collection_items", {
            keyPath: "id",
          });
          items.createIndex("by-collectionId", "collectionId");
          items.createIndex("by-momentId", "momentId");
          items.createIndex("by-collection-sort", ["collectionId", "sortOrder"]);
          items.createIndex("by-collection-moment", ["collectionId", "momentId"], {
            unique: true,
          });
        }
        void DATABASE_MIGRATIONS[6];
      }
      if (oldVersion < 7) {
        if (!db.objectStoreNames.contains("journeys")) {
          const store = db.createObjectStore("journeys", { keyPath: "id" });
          store.createIndex("by-ownerId", "ownerId");
          store.createIndex("by-status", "status");
          store.createIndex("by-startedAt", "startedAt");
        }
        if (!db.objectStoreNames.contains("track_points")) {
          const store = db.createObjectStore("track_points", { keyPath: "id" });
          store.createIndex("by-journeyId", "journeyId");
          store.createIndex("by-journey-seq", ["journeyId", "seq"]);
          store.createIndex("by-segment-seq", ["segmentId", "seq"]);
        }
        if (!db.objectStoreNames.contains("track_segments")) {
          const store = db.createObjectStore("track_segments", { keyPath: "id" });
          store.createIndex("by-journey-order", ["journeyId", "order"]);
        }
        if (!db.objectStoreNames.contains("journey_gaps")) {
          const store = db.createObjectStore("journey_gaps", { keyPath: "id" });
          store.createIndex("by-journeyId", "journeyId");
        }
        if (!db.objectStoreNames.contains("journey_moments")) {
          const store = db.createObjectStore("journey_moments", { keyPath: "id" });
          store.createIndex("by-journeyId", "journeyId");
          store.createIndex("by-momentId", "momentId");
          store.createIndex("by-journey-moment", ["journeyId", "momentId"], {
            unique: true,
          });
        }
        if (!db.objectStoreNames.contains("journey_checkpoints")) {
          db.createObjectStore("journey_checkpoints", { keyPath: "journeyId" });
        }
        if (!db.objectStoreNames.contains("journey_folders")) {
          const store = db.createObjectStore("journey_folders", { keyPath: "id" });
          store.createIndex("by-ownerId", "ownerId");
          store.createIndex("by-type", "type");
        }
        void DATABASE_MIGRATIONS[7];
      }
      if (oldVersion < 8) {
        if (!db.objectStoreNames.contains("folders")) {
          const folders = db.createObjectStore("folders", { keyPath: "id" });
          folders.createIndex("by-owner-type", ["ownerId", "type"]);
          folders.createIndex("by-owner-type-sort", [
            "ownerId",
            "type",
            "sortOrder",
          ]);
        }
        if (db.objectStoreNames.contains("moments")) {
          const moments = tx.objectStore("moments");
          if (!moments.indexNames.contains("by-folderId")) {
            moments.createIndex("by-folderId", "folderId");
          }
          if (!moments.indexNames.contains("by-folder-occurredAt")) {
            moments.createIndex("by-folder-occurredAt", [
              "folderId",
              "occurredAt",
            ]);
          }
        }
        if (db.objectStoreNames.contains("journeys")) {
          const journeys = tx.objectStore("journeys");
          if (!journeys.indexNames.contains("by-folder-startedAt")) {
            journeys.createIndex("by-folder-startedAt", [
              "folderId",
              "startedAt",
            ]);
          }
        }
        void DATABASE_MIGRATIONS[8];
      }
      if (oldVersion < 9) {
        if (!db.objectStoreNames.contains("travel_journals")) {
          const store = db.createObjectStore("travel_journals", { keyPath: "id" });
          store.createIndex("by-ownerId", "ownerId");
          store.createIndex("by-owner-updatedAt", ["ownerId", "updatedAt"]);
        }
        if (!db.objectStoreNames.contains("journal_journeys")) {
          const store = db.createObjectStore("journal_journeys", {
            keyPath: ["journalId", "journeyId"],
          });
          store.createIndex("by-journalId", "journalId");
          store.createIndex("by-journeyId", "journeyId");
          store.createIndex("by-journal-sort", ["journalId", "sortOrder"]);
        }
        if (!db.objectStoreNames.contains("journal_moments")) {
          const store = db.createObjectStore("journal_moments", {
            keyPath: ["journalId", "momentId"],
          });
          store.createIndex("by-journalId", "journalId");
          store.createIndex("by-momentId", "momentId");
        }
        if (!db.objectStoreNames.contains("journal_blocks")) {
          const store = db.createObjectStore("journal_blocks", { keyPath: "id" });
          store.createIndex("by-journalId", "journalId");
          store.createIndex("by-journal-sort", ["journalId", "sortOrder"]);
        }
        void DATABASE_MIGRATIONS[9];
      }
      if (oldVersion < 11) {
        const ensure = (
          name: string,
          keyPath: string | string[],
          indexes: Array<[string, string | string[], boolean?]> = [],
        ) => {
          if ((Array.from(db.objectStoreNames) as string[]).includes(name)) return;
          const store = db.createObjectStore(name as never, { keyPath });
          for (const [indexName, indexKey, unique] of indexes) {
            (store as unknown as IDBObjectStore).createIndex(
              indexName,
              indexKey as string,
              unique ? { unique: true } : undefined,
            );
          }
        };
        // A v10 reopen also repairs any core store missing from an older or
        // partially provisioned workspace before UI transactions run.
        ensure("trips", "id", [
          ["by-updatedAt", "updatedAt"],
          ["by-owner-updatedAt", ["ownerId", "updatedAt"]],
        ]);
        ensure("history", "tripId");
        ensure("journal", "id", [["by-createdAt", "createdAt"]]);
        ensure("local_users", "id", [["by-createdAt", "createdAt"]]);
        ensure("user_preferences", "id");
        ensure("trip_drafts", "id", [
          ["by-tripId", "tripId"],
          ["by-updatedAt", "updatedAt"],
        ]);
        ensure("edit_history", "id", [
          ["by-tripId", "tripId"],
          ["by-createdAt", "createdAt"],
          ["by-trip-createdAt", ["tripId", "createdAt"]],
        ]);
        ensure("app_sessions", "id", [["by-updatedAt", "updatedAt"]]);
        ensure("app_metadata", "key");
        ensure("temporary_assets", "id", [["by-expiresAt", "expiresAt"]]);
        ensure("moments", "id", [
          ["by-occurredAt", "occurredAt"],
          ["by-createdAt", "createdAt"],
          ["by-tripId", "tripId"],
          ["by-dayId", "dayId"],
          ["by-stopId", "stopId"],
          ["by-folderId", "folderId"],
          ["by-folder-occurredAt", ["folderId", "occurredAt"]],
        ]);
        ensure("momentMedia", "id", [
          ["by-momentId", "momentId"],
          ["by-createdAt", "createdAt"],
        ]);
        ensure("momentMediaBlobs", "id");
        ensure("memory_collections", "id", [
          ["by-ownerId", "ownerId"],
          ["by-updatedAt", "updatedAt"],
          ["by-owner-updatedAt", ["ownerId", "updatedAt"]],
        ]);
        ensure("memory_collection_items", "id", [
          ["by-collectionId", "collectionId"],
          ["by-momentId", "momentId"],
          ["by-collection-sort", ["collectionId", "sortOrder"]],
          ["by-collection-moment", ["collectionId", "momentId"], true],
        ]);
        ensure("journeys", "id", [
          ["by-ownerId", "ownerId"],
          ["by-status", "status"],
          ["by-startedAt", "startedAt"],
          ["by-folder-startedAt", ["folderId", "startedAt"]],
        ]);
        ensure("track_points", "id", [
          ["by-journeyId", "journeyId"],
          ["by-journey-seq", ["journeyId", "seq"]],
          ["by-segment-seq", ["segmentId", "seq"]],
        ]);
        ensure("track_segments", "id", [["by-journey-order", ["journeyId", "order"]]]);
        ensure("journey_gaps", "id", [["by-journeyId", "journeyId"]]);
        ensure("journey_moments", "id", [
          ["by-journeyId", "journeyId"],
          ["by-momentId", "momentId"],
          ["by-journey-moment", ["journeyId", "momentId"], true],
        ]);
        ensure("journey_checkpoints", "journeyId");
        ensure("journey_folders", "id", [
          ["by-ownerId", "ownerId"],
          ["by-type", "type"],
        ]);
        ensure("folders", "id", [
          ["by-owner-type", ["ownerId", "type"]],
          ["by-owner-type-sort", ["ownerId", "type", "sortOrder"]],
        ]);
        ensure("travel_journals", "id", [
          ["by-ownerId", "ownerId"],
          ["by-owner-updatedAt", ["ownerId", "updatedAt"]],
        ]);
        ensure("journal_journeys", ["journalId", "journeyId"], [
          ["by-journalId", "journalId"],
          ["by-journeyId", "journeyId"],
          ["by-journal-sort", ["journalId", "sortOrder"]],
        ]);
        ensure("journal_moments", ["journalId", "momentId"], [
          ["by-journalId", "journalId"],
          ["by-momentId", "momentId"],
        ]);
        ensure("journal_blocks", "id", [
          ["by-journalId", "journalId"],
          ["by-journal-sort", ["journalId", "sortOrder"]],
        ]);
        ensure("creative_works", "id", [
          ["by-ownerId", "ownerId"],
          ["by-journalId", "journalId"],
          ["by-journal-kind", ["journalId", "kind"]],
          ["by-updatedAt", "updatedAt"],
        ]);
        ensure("creative_versions", "id", [
          ["by-workId", "workId"],
          ["by-work-createdAt", ["workId", "createdAt"]],
        ]);
        void DATABASE_MIGRATIONS[11];
      }
    },
    blocked() {
      status = "blocked";
    },
    blocking() {
      status = "blocked";
    },
    terminated() {
      status = "unavailable";
    },
  });

  if (!initialize) return promise;

  return promise
    .then(async (db) => {
      await initializeDatabase(db);
      await initializeFolders(db);
      return db;
    })
    .catch((error: unknown) => {
      status = "error";
      lastError = errorText(error);
      throw error;
    });
}

export function getDatabase(): Promise<RouteFlowDB> {
  if (!dbPromise) {
    dbPromise = openRouteFlowDatabase().catch((error) => {
      // Keep a retry path for UI code while surfacing the failure each call.
      dbPromise = null;
      initialized = false;
      throw error;
    });
  }
  return dbPromise;
}

export function getCachedOwnerId(): string | null {
  return ownerId;
}

export function getDatabaseStatus(): DatabaseStatus {
  return status;
}

export function getDatabaseError(): string | null {
  return lastError;
}

export async function getDatabaseHealth(): Promise<DatabaseHealth> {
  try {
    const db = await getDatabase();
    return {
      status,
      version: db.version,
      stores: Array.from(db.objectStoreNames),
      error: lastError,
    };
  } catch (error) {
    return {
      status: "error",
      version: DATABASE_VERSION,
      stores: [],
      error: errorText(error),
    };
  }
}

export async function estimateStorage(): Promise<StorageEstimate> {
  if (typeof navigator === "undefined" || !navigator.storage?.estimate) {
    return { usage: null, quota: null, supported: false };
  }
  try {
    const estimate = await navigator.storage.estimate();
    return {
      usage: typeof estimate.usage === "number" ? estimate.usage : null,
      quota: typeof estimate.quota === "number" ? estimate.quota : null,
      supported: true,
    };
  } catch {
    return { usage: null, quota: null, supported: false };
  }
}

/** Exposed for diagnostics/tests; does not delete data. */
export async function verifyDatabase(): Promise<boolean> {
  try {
    const db = await getDatabase();
    return (
      db.objectStoreNames.contains("trips") &&
      db.objectStoreNames.contains("local_users")
    );
  } catch {
    return false;
  }
}
