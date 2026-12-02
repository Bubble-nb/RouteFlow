import { getDatabase } from "../database/database";
import type { EditHistoryRecord } from "../database/types";
import type { Trip } from "../types/trip";

const MAX_SNAPSHOTS = 30;
const MAX_EDIT_HISTORY = 30;

export const historyRepository = {
  async getSnapshots(tripId: string): Promise<Trip[]> {
    const db = await getDatabase();
    const record = await db.get("history", tripId);
    return record?.snapshots ?? [];
  },

  async saveSnapshots(tripId: string, snapshots: Trip[]): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction("history", "readwrite");
    await tx.objectStore("history").put({
      tripId,
      snapshots: snapshots.slice(-MAX_SNAPSHOTS),
      updatedAt: new Date().toISOString(),
    });
    await tx.done;
  },

  async recordEdit(record: EditHistoryRecord): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction("edit_history", "readwrite");
    await tx.objectStore("edit_history").put(record);
    await tx.done;
    await this.pruneEdits(record.tripId);
  },

  async listEdits(tripId: string): Promise<EditHistoryRecord[]> {
    const db = await getDatabase();
    const records = await db.getAllFromIndex("edit_history", "by-tripId", tripId);
    return records.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async pruneEdits(tripId: string): Promise<void> {
    const db = await getDatabase();
    const records = await db.getAllFromIndex("edit_history", "by-tripId", tripId);
    if (records.length <= MAX_EDIT_HISTORY) return;
    const stale = records
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
      .slice(0, records.length - MAX_EDIT_HISTORY);
    const tx = db.transaction("edit_history", "readwrite");
    await Promise.all(
      stale.map((record) => tx.objectStore("edit_history").delete(record.id)),
    );
    await tx.done;
  },
};
