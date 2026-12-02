import type { JournalEntry } from "../types/journal";
import type { TransportMode, Trip, SourceDocument } from "../types/trip";

export type AppTheme = "system" | "light" | "dark";
export type AppLanguage = "zh" | "en";
export type AppMapStyle = "normal" | "fresh";
export type ReducedMotionPreference = "system" | "enabled" | "disabled";

export interface LocalUser {
  id: string;
  identityType: "LOCAL";
  displayName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserPreferences {
  id: "default";
  appearance: {
    theme: AppTheme;
    language: AppLanguage;
    mapTheme: AppMapStyle;
    reducedMotion: ReducedMotionPreference;
  };
  planning: {
    defaultTransport: TransportMode;
    optimizationTarget: "distance" | "duration";
    showStats: boolean;
  };
  storage: {
    backupReminderEnabled: boolean;
    lastBackupGeneratedAt: string | null;
  };
  updatedAt: string;
}

/**
 * The stable public Trip type is kept inside `data`. Database-only metadata
 * lives on the wrapper so imports, exports and API payloads stay unchanged.
 */
export interface StoredTrip {
  id: string;
  ownerId: string;
  revision: number;
  data: Trip;
  createdAt: string;
  updatedAt: string;
}

export interface TripHistoryRecord {
  tripId: string;
  snapshots: Trip[];
  updatedAt: string;
}

export type DraftSource = "manual" | "image" | "markdown" | "mindmap" | "text" | "json";
export type DraftStage = "editing" | "importing" | "reviewing" | "failed";

export interface TripDraftRecord {
  id: string;
  tripId: string | null;
  source: DraftSource;
  stage: DraftStage;
  data: unknown;
  schemaVersion: number;
  createdAt: string;
  updatedAt: string;
}

export interface EditHistoryRecord {
  id: string;
  tripId: string;
  revisionBefore: number;
  revisionAfter: number;
  actionType: string;
  description: string;
  snapshotBefore?: Trip;
  createdAt: string;
}

export interface AppSession {
  id: "current";
  activeTripId: string | null;
  activeDayId: string | null;
  selectedStopId: string | null;
  activePage: string;
  listScrollOffset: number;
  updatedAt: string;
}

export interface AppMetadata {
  key: string;
  value: unknown;
  updatedAt: string;
}

export interface TemporaryAsset {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  blob: Blob;
  expiresAt: string | null;
  createdAt: string;
}

export interface DatabaseHealth {
  status: DatabaseStatus;
  version: number;
  stores: string[];
  error: string | null;
}

export interface StorageEstimate {
  usage: number | null;
  quota: number | null;
  supported: boolean;
}

export type DatabaseStatus =
  | "idle"
  | "initializing"
  | "ready"
  | "migrating"
  | "blocked"
  | "unavailable"
  | "error";

export interface JournalRecord extends JournalEntry {}

export interface SourceDocumentLike extends SourceDocument {}


// ---------- Moments (module 05) ----------

export type MomentStatus = "draft" | "saved";
export type MomentTimeSource = "device_created" | "user_edited" | "media_metadata";
export type MomentLocationSource =
  | "browser_geolocation"
  | "journey_track"
  | "user_map_selection"
  | "user_manual_input";
export type MomentCoordinateSystem = "WGS84" | "GCJ-02";
export type MomentMediaType = "image" | "video";

export interface MomentLocation {
  longitude: number;
  latitude: number;
  coordinateSystem: MomentCoordinateSystem;
  source: MomentLocationSource;
  accuracyMeters: number | null;
  capturedAt: string | null;
  placeName: string | null;
  address: string | null;
}

export interface Moment {
  id: string;
  /** 08: optional for legacy records; normalized to the default place folder. */
  folderId?: string;
  schemaVersion: number;
  text: string | null;
  mediaIds: string[];
  occurredAt: string;
  timeSource: MomentTimeSource;
  createdAt: string;
  updatedAt: string;
  tripId: string | null;
  dayId: string | null;
  stopId: string | null;
  location: MomentLocation | null;
  status: MomentStatus;
  /** Whether this record is also shown on the account's public profile. */
  visibility?: "private" | "public";
}

export interface MomentMedia {
  id: string;
  momentId: string;
  type: MomentMediaType;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  width: number;
  height: number;
  durationSeconds?: number | null;
  createdAt: string;
  capturedAt: string | null;
  thumbnailAvailable: boolean;
}

export interface MomentMediaBlobRecord {
  id: string;
  originalBlob: Blob;
  thumbnailBlob: Blob | null;
}


// ---------- Memories (module 06) ----------

export interface MemoryCollection {
  id: string;
  schemaVersion: number;
  ownerId: string;
  title: string;
  description: string | null;
  coverType: "automatic" | "moment-media" | "none";
  coverMediaId: string | null;
  sortMode: "time-asc" | "time-desc" | "manual";
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface MemoryCollectionItem {
  id: string;
  collectionId: string;
  momentId: string;
  sortOrder: number;
  addedAt: string;
}


// ---------- Journey (module 07) ----------

export type JourneyStatus =
  | "recording"
  | "paused"
  | "interrupted"
  | "ended"
  | "deleted";
export type JourneyEndReason = "manual" | "stationary" | "recovery";

export interface Journey {
  id: string;
  ownerId: string;
  schemaVersion: number;
  revision: number;
  title: string;
  tripId: string | null;
  folderId: string;
  status: JourneyStatus;
  startedAt: string;
  endedAt: string | null;
  endReason: JourneyEndReason | null;
  timezoneId: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface TrackPoint {
  id: string;
  journeyId: string;
  segmentId: string;
  seq: number;
  observedAt: string;
  receivedAt: string;
  monotonicMs: number | null;
  sessionId: string;
  raw: { longitude: number; latitude: number; crs: "WGS84" | "GCJ-02" };
  display: { longitude: number; latitude: number; crs: "GCJ-02" } | null;
  accuracyMeters: number | null;
  speedMps: number | null;
  headingDegrees: number | null;
  altitudeMeters: number | null;
  provider: "browser" | "amap";
  quality: "accepted" | "low" | "outlier";
}

export interface TrackSegment {
  id: string;
  journeyId: string;
  order: number;
  startedAt: string;
  endedAt: string | null;
  startReason: "start" | "resume" | "recovery" | "signal-return";
}

export interface JourneyGap {
  id: string;
  journeyId: string;
  fromAt: string;
  toAt: string | null;
  reason:
    | "background"
    | "pause"
    | "signal-loss"
    | "crash"
    | "clock-change"
    | "storage-error";
}

export interface JourneyMoment {
  id: string;
  journeyId: string;
  momentId: string;
  linkedAt: string;
  relation: "during-journey" | "manual";
}

export interface JourneyCheckpoint {
  journeyId: string;
  lastCommittedSeq: number;
  lastAcceptedAt: string | null;
  activeSegmentId: string | null;
  sessionId: string | null;
  lastWrittenAt: string;
}

export interface JourneyFolder {
  id: string;
  ownerId: string;
  type: "JOURNEY_COLLECTION";
  name: string;
  createdAt: string;
  updatedAt: string;
}


// ---------- Collections / folders (module 08) ----------

export type FolderType = "PLACE_COLLECTION" | "JOURNEY_COLLECTION";

export interface Folder {
  id: string;
  ownerId: string;
  type: FolderType;
  name: string;
  isDefault: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  revision: number;
}

export interface CollectionPreferences {
  ownerId: string;
  lastPlaceFolderId: string | null;
  lastJourneyFolderId: string | null;
}

// ---------- Travel journals (module 09) ----------

export type JournalCover =
  | { type: "auto" }
  | { type: "text" }
  | { type: "media"; mediaId: string };

export interface TravelJournal {
  id: string;
  ownerId: string;
  schemaVersion: number;
  revision: number;
  title: string;
  introduction: string | null;
  conclusion: string | null;
  status: "draft" | "saved";
  timezoneId: string;
  sortMode: "chronological" | "manual";
  cover: JournalCover;
  createdAt: string;
  updatedAt: string;
}

export interface JournalJourney {
  id: string;
  journalId: string;
  journeyId: string;
  sortOrder: number;
  addedAt: string;
}

export interface JournalMoment {
  id: string;
  journalId: string;
  momentId: string;
  origin: "journey" | "manual";
  visible: boolean;
  addedAt: string;
}

export type JournalBlockContent =
  | { type: "text"; text: string }
  | {
      type: "moment";
      momentId: string;
      captionOverride: string | null;
      mediaIds: string[];
    }
  | { type: "journey-map"; journeyIds: string[] }
  | { type: "heading"; text: string };

export interface JournalBlock {
  id: string;
  journalId: string;
  dayKey: string | null;
  sortOrder: number;
  content: JournalBlockContent;
  visible: boolean;
}

export interface CreativeWorkRecord {
  id: string;
  ownerId: string;
  schemaVersion: number;
  journalId: string;
  journalRevision: number;
  sourceFingerprint: string;
  kind: "guide" | "cover";
  title: string;
  revision: number;
  status: "draft" | "saved";
  sourceState: "current" | "stale" | "missing";
  createdAt: string;
  updatedAt: string;
  activeVersionId: string | null;
}

export interface CreativeVersionRecord {
  id: string;
  workId: string;
  createdAt: string;
  origin: "ai" | "user" | "template";
  /** GuideResult or CoverSpec from module 10, kept opaque to the DB layer. */
  content: unknown;
}
