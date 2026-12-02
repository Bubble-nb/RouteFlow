import { getDatabase } from "../database/database";
import type {
  CreativeVersionRecord,
  CreativeWorkRecord,
  Folder,
  FolderType,
  JournalBlock,
  JournalJourney,
  JournalMoment,
  Journey,
  JourneyFolder,
  JourneyMoment,
  MemoryCollection,
  MemoryCollectionItem,
  Moment,
  MomentMedia,
  MomentMediaBlobRecord,
  TrackPoint,
  TrackSegment,
  TravelJournal,
  UserPreferences,
} from "../database/types";
import { folderRepository } from "../features/collections/repositories/folderRepository";
import { momentRepository } from "../features/moments/repositories/momentRepository";
import { momentService } from "../features/moments/services/momentService";
import { createId } from "../lib/id";
import { preferencesToSettings } from "../repositories/preferencesRepository";
import { userRepository } from "../repositories/userRepository";
import { storage } from "./storage";
import { parseTripTransfer } from "./tripTransfer";
import type { Trip } from "../types/trip";
import { useSettings } from "../stores/settingsStore";

export const WORKSPACE_BACKUP_VERSION = 5;

interface BackupMedia extends MomentMedia {
  dataBase64: string;
  thumbnailBase64: string | null;
}

export interface WorkspaceBackup {
  app: "RouteFlow";
  kind: "workspace";
  schemaVersion: number;
  exportedAt: string;
  trips: Trip[];
  preferences: UserPreferences | null;
  moments: Moment[];
  media: BackupMedia[];
  memoryCollections?: MemoryCollection[];
  memoryCollectionItems?: MemoryCollectionItem[];
  journeys?: Journey[];
  trackPoints?: TrackPoint[];
  trackSegments?: TrackSegment[];
  journeyMoments?: JourneyMoment[];
  /** Legacy pre-v8 journey-only folders. */
  journeyFolders?: JourneyFolder[];
  folders?: Folder[];
  travelJournals?: TravelJournal[];
  journalJourneys?: JournalJourney[];
  journalMoments?: JournalMoment[];
  journalBlocks?: JournalBlock[];
  creativeWorks?: CreativeWorkRecord[];
  creativeVersions?: CreativeVersionRecord[];
}

export interface WorkspaceImportResult {
  trips: number;
  moments: number;
  skipped: number;
  warnings: string[];
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

async function blobToBase64(blob: Blob): Promise<string> {
  return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new Blob([bytes], { type: mimeType });
}

export async function createWorkspaceBackup(): Promise<WorkspaceBackup> {
  const [trips, preferences, moments, db] = await Promise.all([
    storage.listTrips(),
    storage.getPreferences(),
    momentService.listRecent(10000),
    getDatabase(),
  ]);
  const [
    memoryCollections,
    memoryCollectionItems,
    journeys,
    trackPoints,
    trackSegments,
    journeyMoments,
    journeyFolders,
    folders,
    travelJournals,
    journalJourneys,
    journalMoments,
    journalBlocks,
    creativeWorks,
    creativeVersions,
  ] = await Promise.all([
    db.getAll("memory_collections"),
    db.getAll("memory_collection_items"),
    db.getAll("journeys"),
    db.getAll("track_points"),
    db.getAll("track_segments"),
    db.getAll("journey_moments"),
    db.getAll("journey_folders"),
    db.getAll("folders"),
    db.getAll("travel_journals"),
    db.getAll("journal_journeys"),
    db.getAll("journal_moments"),
    db.getAll("journal_blocks"),
    db.getAll("creative_works"),
    db.getAll("creative_versions"),
  ]);
  const media: BackupMedia[] = [];
  for (const moment of moments) {
    const list = await momentService.getMediaList(moment.id);
    for (const item of list) {
      const blob = await momentService.getMediaBlob(item.id);
      if (!blob) continue;
      media.push({
        ...item,
        dataBase64: await blobToBase64(blob.originalBlob),
        thumbnailBase64: blob.thumbnailBlob
          ? await blobToBase64(blob.thumbnailBlob)
          : null,
      });
    }
  }
  return {
    app: "RouteFlow",
    kind: "workspace",
    schemaVersion: WORKSPACE_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    trips,
    preferences,
    moments,
    media,
    memoryCollections,
    memoryCollectionItems,
    journeys,
    trackPoints,
    trackSegments,
    journeyMoments,
    journeyFolders,
    folders,
    travelJournals,
    journalJourneys,
    journalMoments,
    journalBlocks,
    creativeWorks,
    creativeVersions,
  };
}

function parseTrips(raw: unknown): { trips: Trip[]; skipped: number } {
  if (Array.isArray(raw)) {
    const parsed = parseTripTransfer(JSON.stringify(raw));
    return { trips: parsed.trips, skipped: parsed.skipped };
  }
  const candidate = raw as { trips?: unknown };
  if (!candidate || !Array.isArray(candidate.trips)) {
    return { trips: [], skipped: 0 };
  }
  if (candidate.trips.length === 0) return { trips: [], skipped: 0 };
  const parsed = parseTripTransfer(
    JSON.stringify({ ...(raw as object), trips: candidate.trips }),
  );
  return { trips: parsed.trips, skipped: parsed.skipped };
}

function isBackupMedia(value: unknown): value is BackupMedia {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Partial<BackupMedia>;
  return (
    typeof item.id === "string" &&
    typeof item.momentId === "string" &&
    typeof item.mimeType === "string" &&
    typeof item.dataBase64 === "string" &&
    ["image/jpeg", "image/png", "image/webp"].includes(item.mimeType)
  );
}

export async function importWorkspaceBackup(
  content: string,
): Promise<WorkspaceImportResult> {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    throw new Error("备份文件不是有效的 JSON。");
  }
  const record = (typeof raw === "object" && raw !== null ? raw : {}) as Record<
    string,
    unknown
  >;
  const { trips, skipped: skippedTrips } = parseTrips(record);
  const preferences =
    typeof record.preferences === "object" && record.preferences !== null
      ? (record.preferences as UserPreferences)
      : null;
  const moments = Array.isArray(record.moments)
    ? (record.moments as unknown[]).filter(
        (item): item is Moment =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as Moment).id === "string" &&
          typeof (item as Moment).occurredAt === "string",
      )
    : [];
  const media = Array.isArray(record.media)
    ? record.media.filter(isBackupMedia)
    : [];
  const mediaById = new Map(media.map((item) => [item.id, item]));
  const importedTrips = new Map(trips.map((trip) => [trip.id, trip]));
  const warnings: string[] = [];
  let importedMoments = 0;
  let skipped = skippedTrips;

  for (const trip of trips) {
    await storage.saveTrip(trip);
  }

  const localDefaults = await folderRepository.getOrCreateOwner();
  const localUser = await userRepository.getOrCreate();
  const importDb = await getDatabase();
  const legacyFolders = Array.isArray(record.journeyFolders)
    ? (record.journeyFolders as JourneyFolder[]).map((folder) => ({
        ...folder,
        type: "JOURNEY_COLLECTION" as const,
        isDefault: false,
        sortOrder: 0,
        revision: 1,
      }))
    : [];
  const sourceFolders = [
    ...(Array.isArray(record.folders) ? (record.folders as Folder[]) : []),
    ...legacyFolders,
  ];
  const folderIdMap = new Map<string, string>();
  const seenFolders = new Set<string>();

  for (const source of sourceFolders) {
    if (
      typeof source?.id !== "string" ||
      typeof source?.name !== "string" ||
      (source.type !== "PLACE_COLLECTION" && source.type !== "JOURNEY_COLLECTION") ||
      seenFolders.has(source.id)
    ) {
      continue;
    }
    seenFolders.add(source.id);
    const type = source.type as FolderType;
    if (source.isDefault) {
      folderIdMap.set(source.id, localDefaults[type].id);
      continue;
    }
    const existing = await importDb.get("folders", source.id);
    if (existing) {
      if (existing.type === type) {
        folderIdMap.set(source.id, existing.id);
        continue;
      }
      const fallback = await folderRepository.create(
        type,
        `${source.name.trim().slice(0, 54) || "导入文件夹"}（导入）`,
      ).catch(() => null);
      folderIdMap.set(
        source.id,
        fallback?.id ?? localDefaults[type].id,
      );
      continue;
    }
    const siblings = await importDb.getAllFromIndex(
      "folders",
      "by-owner-type",
      [localUser.id, type] as [string, string],
    );
    let name = source.name.trim().slice(0, 60) || "导入文件夹";
    if (siblings.some((folder) => folder.name.toLocaleLowerCase() === name.toLocaleLowerCase())) {
      name = `${source.name.trim().slice(0, 54) || "导入文件夹"}（导入）`;
    }
    const folder: Folder = {
      id: source.id,
      ownerId: localUser.id,
      type,
      name,
      isDefault: false,
      sortOrder: siblings.length + 1,
      createdAt: source.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      revision: 1,
    };
    await importDb.put("folders", folder);
    folderIdMap.set(source.id, folder.id);
  }

  for (const moment of moments) {
    if (await momentRepository.getById(moment.id)) {
      skipped += 1;
      continue;
    }
    let tripId = moment.tripId;
    let dayId = moment.dayId;
    let stopId = moment.stopId;
    const linkedTrip = tripId ? importedTrips.get(tripId) : null;
    if (tripId && !linkedTrip) {
      tripId = null;
      dayId = null;
      stopId = null;
      warnings.push(`Moment ${moment.id} 的旅行关联已解除。`);
    } else if (linkedTrip && dayId) {
      const linkedDay = linkedTrip.days.find((day) => day.id === dayId);
      if (!linkedDay) {
        dayId = null;
        stopId = null;
        warnings.push(`Moment ${moment.id} 的日期关联已解除。`);
      } else if (stopId && !linkedDay.stops.some((stop) => stop.id === stopId)) {
        stopId = null;
        warnings.push(`Moment ${moment.id} 的地点关联已解除。`);
      }
    }
    const mediaRecords: MomentMedia[] = [];
    const blobs: MomentMediaBlobRecord[] = [];
    for (const mediaId of moment.mediaIds ?? []) {
      const item = mediaById.get(mediaId);
      if (!item) {
        warnings.push(`Moment ${moment.id} 有图片缺失，已跳过该图片。`);
        continue;
      }
      try {
        mediaRecords.push({
          id: item.id,
          momentId: moment.id,
          type: "image",
          mimeType: item.mimeType,
          fileName: item.fileName,
          sizeBytes: item.sizeBytes,
          width: item.width,
          height: item.height,
          createdAt: item.createdAt,
          capturedAt: item.capturedAt,
          thumbnailAvailable: Boolean(item.thumbnailBase64),
        });
        blobs.push({
          id: item.id,
          originalBlob: base64ToBlob(item.dataBase64, item.mimeType),
          thumbnailBlob: item.thumbnailBase64
            ? base64ToBlob(item.thumbnailBase64, item.mimeType)
            : null,
        });
      } catch {
        warnings.push(`Moment ${moment.id} 的图片无法解码，已跳过。`);
      }
    }
    const next: Moment = {
      ...moment,
      tripId,
      dayId,
      stopId,
      folderId:
        folderIdMap.get(moment.folderId ?? "") ??
        localDefaults.PLACE_COLLECTION.id,
      mediaIds: mediaRecords.map((item) => item.id),
      text: moment.text?.trim() || null,
    };
    if (!next.text && next.mediaIds.length === 0) {
      skipped += 1;
      continue;
    }
    await momentRepository.createWithMedia(next, mediaRecords, blobs);
    importedMoments += 1;
  }

  const db = await getDatabase();
  const collections = Array.isArray(record.memoryCollections)
    ? (record.memoryCollections as MemoryCollection[])
    : [];
  const collectionItems = Array.isArray(record.memoryCollectionItems)
    ? (record.memoryCollectionItems as MemoryCollectionItem[])
    : [];
  for (const collection of collections) {
    if (typeof collection?.id !== "string") continue;
    if (!(await db.get("memory_collections", collection.id))) {
      await db.put("memory_collections", collection);
    }
  }
  for (const item of collectionItems) {
    if (
      typeof item?.id !== "string" ||
      !(await db.get("memory_collections", item.collectionId)) ||
      !(await db.get("moments", item.momentId))
    ) {
      continue;
    }
    if (!(await db.get("memory_collection_items", item.id))) {
      await db.put("memory_collection_items", item);
    }
  }

  const folders = Array.isArray(record.journeyFolders)
    ? (record.journeyFolders as JourneyFolder[])
    : [];
  for (const folder of folders) {
    if (typeof folder?.id !== "string") continue;
    if (!(await db.get("journey_folders", folder.id))) {
      await db.put("journey_folders", folder);
    }
  }
  const journeys = Array.isArray(record.journeys)
    ? (record.journeys as Journey[])
    : [];
  for (const journey of journeys) {
    if (typeof journey?.id !== "string") continue;
    if (!(await db.get("journeys", journey.id))) {
      await db.put("journeys", {
        ...journey,
        folderId:
          folderIdMap.get(journey.folderId) ??
          localDefaults.JOURNEY_COLLECTION.id,
        status:
          journey.status === "recording" || journey.status === "paused"
            ? "interrupted"
            : journey.status,
        updatedAt: new Date().toISOString(),
      });
    }
  }
  const trackPoints = Array.isArray(record.trackPoints)
    ? (record.trackPoints as TrackPoint[])
    : [];
  for (const point of trackPoints) {
    if (
      typeof point?.id === "string" &&
      (await db.get("journeys", point.journeyId)) &&
      !(await db.get("track_points", point.id))
    ) {
      await db.put("track_points", point);
    }
  }
  const trackSegments = Array.isArray(record.trackSegments)
    ? (record.trackSegments as TrackSegment[])
    : [];
  for (const segment of trackSegments) {
    if (
      typeof segment?.id === "string" &&
      (await db.get("journeys", segment.journeyId)) &&
      !(await db.get("track_segments", segment.id))
    ) {
      await db.put("track_segments", segment);
    }
  }
  const journeyMoments = Array.isArray(record.journeyMoments)
    ? (record.journeyMoments as JourneyMoment[])
    : [];
  for (const link of journeyMoments) {
    if (
      typeof link?.id === "string" &&
      (await db.get("journeys", link.journeyId)) &&
      (await db.get("moments", link.momentId)) &&
      !(await db.get("journey_moments", link.id))
    ) {
      await db.put("journey_moments", link);
    }
  }

  const sourceJournals = Array.isArray(record.travelJournals)
    ? (record.travelJournals as TravelJournal[])
    : [];
  for (const journal of sourceJournals) {
    if (
      typeof journal?.id !== "string" ||
      typeof journal.title !== "string" ||
      (await db.get("travel_journals", journal.id))
    ) {
      continue;
    }
    await db.put("travel_journals", {
      ...journal,
      ownerId: localUser.id,
      status: "draft",
      revision: 1,
      updatedAt: new Date().toISOString(),
    });
  }
  const sourceJournalJourneys = Array.isArray(record.journalJourneys)
    ? (record.journalJourneys as JournalJourney[])
    : [];
  for (const link of sourceJournalJourneys) {
    if (
      typeof link?.journalId !== "string" ||
      typeof link?.journeyId !== "string" ||
      !(await db.get("travel_journals", link.journalId)) ||
      !(await db.get("journeys", link.journeyId)) ||
      (await db.get("journal_journeys", [link.journalId, link.journeyId]))
    ) {
      continue;
    }
    await db.put("journal_journeys", {
      ...link,
      id: typeof link.id === "string" ? link.id : createId(),
    });
  }
  const sourceJournalMoments = Array.isArray(record.journalMoments)
    ? (record.journalMoments as JournalMoment[])
    : [];
  for (const link of sourceJournalMoments) {
    if (
      typeof link?.journalId !== "string" ||
      typeof link?.momentId !== "string" ||
      !(await db.get("travel_journals", link.journalId)) ||
      !(await db.get("moments", link.momentId)) ||
      (await db.get("journal_moments", [link.journalId, link.momentId]))
    ) {
      continue;
    }
    await db.put("journal_moments", {
      ...link,
      id: typeof link.id === "string" ? link.id : createId(),
    });
  }
  const sourceJournalBlocks = Array.isArray(record.journalBlocks)
    ? (record.journalBlocks as JournalBlock[])
    : [];
  for (const block of sourceJournalBlocks) {
    if (
      typeof block?.id !== "string" ||
      typeof block?.journalId !== "string" ||
      !(await db.get("travel_journals", block.journalId)) ||
      (await db.get("journal_blocks", block.id))
    ) {
      continue;
    }
    await db.put("journal_blocks", block);
  }

  const sourceWorks = Array.isArray(record.creativeWorks)
    ? (record.creativeWorks as CreativeWorkRecord[])
    : [];
  for (const work of sourceWorks) {
    if (
      typeof work?.id !== "string" ||
      typeof work.journalId !== "string" ||
      !(await db.get("travel_journals", work.journalId)) ||
      (await db.get("creative_works", work.id))
    ) {
      continue;
    }
    await db.put("creative_works", { ...work, ownerId: localUser.id });
  }
  const sourceVersions = Array.isArray(record.creativeVersions)
    ? (record.creativeVersions as CreativeVersionRecord[])
    : [];
  for (const version of sourceVersions) {
    if (
      typeof version?.id !== "string" ||
      typeof version.workId !== "string" ||
      !(await db.get("creative_works", version.workId)) ||
      (await db.get("creative_versions", version.id))
    ) {
      continue;
    }
    await db.put("creative_versions", version);
  }

  if (preferences) {
    try {
      const applied = await storage.updatePreferences({
        appearance: preferences.appearance,
        planning: preferences.planning,
        storage: {
          backupReminderEnabled: preferences.storage?.backupReminderEnabled,
          lastBackupGeneratedAt: preferences.storage?.lastBackupGeneratedAt,
        },
      });
      useSettings.setState(preferencesToSettings(applied));
    } catch {
      warnings.push("偏好设置未能恢复。");
    }
  }

  return {
    trips: trips.length,
    moments: importedMoments,
    skipped,
    warnings,
  };
}
