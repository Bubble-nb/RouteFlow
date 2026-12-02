import { getDatabase } from "../database/database";
import type { DraftSource, DraftStage, TripDraftRecord } from "../database/types";

const CURRENT_DRAFT_ID = "current-import";
const DRAFT_SCHEMA_VERSION = 1;

export const draftRepository = {
  async getCurrent(): Promise<TripDraftRecord | null> {
    const db = await getDatabase();
    const direct = await db.get("trip_drafts", CURRENT_DRAFT_ID);
    if (direct) return direct;
    const all = await db.getAll("trip_drafts");
    return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null;
  },

  async saveCurrent(
    data: unknown,
    source: DraftSource = "text",
    stage: DraftStage = "reviewing",
  ): Promise<TripDraftRecord> {
    const db = await getDatabase();
    const previous = await db.get("trip_drafts", CURRENT_DRAFT_ID);
    const timestamp = new Date().toISOString();
    const record: TripDraftRecord = {
      id: CURRENT_DRAFT_ID,
      tripId: null,
      source,
      stage,
      data,
      schemaVersion: DRAFT_SCHEMA_VERSION,
      createdAt: previous?.createdAt ?? timestamp,
      updatedAt: timestamp,
    };
    const tx = db.transaction("trip_drafts", "readwrite");
    await tx.objectStore("trip_drafts").put(record);
    await tx.done;
    return record;
  },

  async clearCurrent(): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction("trip_drafts", "readwrite");
    await tx.objectStore("trip_drafts").delete(CURRENT_DRAFT_ID);
    await tx.done;
  },

  async list(): Promise<TripDraftRecord[]> {
    const db = await getDatabase();
    return db.getAllFromIndex("trip_drafts", "by-updatedAt");
  },

  async delete(id: string): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction("trip_drafts", "readwrite");
    await tx.objectStore("trip_drafts").delete(id);
    await tx.done;
  },
};
