import { getDatabase } from "../../../database/database";
import type {
  Moment,
  MomentMedia,
  MomentMediaBlobRecord,
} from "../../../database/types";
import { createId } from "../../../lib/id";
import { tripRepository } from "../../../repositories/tripRepository";
import { momentRepository } from "../repositories/momentRepository";

const MIGRATION_KEY = "journalMomentsMigration";
const MIGRATION_VERSION = 1;

/**
 * The existing "记录" journal predates the Moment model. Preserve those local
 * entries by copying (not moving) them into Moment storage once. The original
 * journal store stays untouched so data is never destroyed.
 */
export async function migrateJournalEntriesToMoments(): Promise<void> {
  const db = await getDatabase();
  const metadata = await db.get("app_metadata", MIGRATION_KEY);
  if (metadata?.value === MIGRATION_VERSION) return;

  const journal = await db.getAllFromIndex("journal", "by-createdAt");
  for (const entry of journal) {
    const momentId = `moment-journal-${entry.id}`;
    const existing = await db.get("moments", momentId);
    if (existing) continue;

    let tripId = entry.tripId;
    if (tripId && !(await tripRepository.getById(tripId))) {
      tripId = null;
    }
    const title =
      entry.title && entry.title !== "旅行记录" && entry.title !== "Travel record"
        ? entry.title
        : "";
    const text = [title, entry.text].filter((value) => value?.trim()).join("\n\n") || null;
    const createdAt = entry.createdAt || new Date().toISOString();

    const mediaIds: string[] = [];
    const media: MomentMedia[] = [];
    const blobs: MomentMediaBlobRecord[] = [];
    if (entry.photo) {
      const mediaId = `moment-media-journal-${entry.id}`;
      mediaIds.push(mediaId);
      media.push({
        id: mediaId,
        momentId,
        type: "image",
        mimeType: entry.photo.type || "image/jpeg",
        fileName: `journal-${entry.id}`,
        sizeBytes: entry.photo.size,
        width: 0,
        height: 0,
        createdAt,
        capturedAt: null,
        thumbnailAvailable: false,
      });
      blobs.push({
        id: mediaId,
        originalBlob: entry.photo,
        thumbnailBlob: null,
      });
    }

    const moment: Moment = {
      id: momentId,
      schemaVersion: 1,
      text,
      mediaIds,
      occurredAt: createdAt,
      timeSource: "device_created",
      createdAt,
      updatedAt: createdAt,
      tripId,
      dayId: null,
      stopId: null,
      location: entry.location
        ? {
            longitude: entry.location.longitude,
            latitude: entry.location.latitude,
            coordinateSystem: entry.location.coordinateSystem,
            source: "browser_geolocation",
            accuracyMeters: null,
            capturedAt: createdAt,
            placeName: entry.location.name,
            address: null,
          }
        : null,
      status: "saved",
    };

    try {
      await momentRepository.createWithMedia(moment, media, blobs);
    } catch {
      // A single unreadable legacy photo must not block the rest of the data.
    }
  }

  const tx = db.transaction("app_metadata", "readwrite");
  await tx.objectStore("app_metadata").put({
    key: MIGRATION_KEY,
    value: MIGRATION_VERSION,
    updatedAt: new Date().toISOString(),
  });
  await tx.done;
}

export function newMomentId(): string {
  return createId();
}
