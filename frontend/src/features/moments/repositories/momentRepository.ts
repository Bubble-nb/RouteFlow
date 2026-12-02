import { getDatabase } from "../../../database/database";
import type {
  Moment,
  MomentMedia,
  MomentMediaBlobRecord,
} from "../../../database/types";

function compareOccurredAt(a: Moment, b: Moment): number {
  return b.occurredAt.localeCompare(a.occurredAt);
}

export const momentRepository = {
  async createWithMedia(
    moment: Moment,
    media: MomentMedia[],
    blobs: MomentMediaBlobRecord[],
  ): Promise<Moment> {
    const db = await getDatabase();
    const tx = db.transaction(
      ["moments", "momentMedia", "momentMediaBlobs", "memory_collection_items"],
      "readwrite",
    );
    await tx.objectStore("moments").put(moment);
    for (const item of media) {
      await tx.objectStore("momentMedia").put(item);
    }
    for (const blob of blobs) {
      await tx.objectStore("momentMediaBlobs").put(blob);
    }
    await tx.done;
    return moment;
  },

  async create(moment: Moment): Promise<Moment> {
    const db = await getDatabase();
    const tx = db.transaction("moments", "readwrite");
    await tx.objectStore("moments").put(moment);
    await tx.done;
    return moment;
  },

  async getById(id: string): Promise<Moment | null> {
    const db = await getDatabase();
    return (await db.get("moments", id)) ?? null;
  },

  async listAll(): Promise<Moment[]> {
    const db = await getDatabase();
    const all = await db.getAll("moments");
    return all.sort(compareOccurredAt);
  },

  async listRecent(limit = 100): Promise<Moment[]> {
    return (await this.listAll()).slice(0, limit);
  },

  /** Media kinds per moment, used by the Records photo/video filters. */
  async listMediaKinds(): Promise<
    Record<string, { image: boolean; video: boolean }>
  > {
    const db = await getDatabase();
    const media = await db.getAll("momentMedia");
    const kinds: Record<string, { image: boolean; video: boolean }> = {};
    for (const item of media) {
      const entry = kinds[item.momentId] ?? { image: false, video: false };
      if (item.type === "video") entry.video = true;
      else entry.image = true;
      kinds[item.momentId] = entry;
    }
    return kinds;
  },

  async listByTrip(tripId: string): Promise<Moment[]> {
    const db = await getDatabase();
    const all = await db.getAllFromIndex("moments", "by-tripId", tripId);
    return all.sort(compareOccurredAt);
  },

  async listByDay(dayId: string): Promise<Moment[]> {
    const db = await getDatabase();
    const all = await db.getAllFromIndex("moments", "by-dayId", dayId);
    return all.sort(compareOccurredAt);
  },

  async listByStop(stopId: string): Promise<Moment[]> {
    const db = await getDatabase();
    const all = await db.getAllFromIndex("moments", "by-stopId", stopId);
    return all.sort(compareOccurredAt);
  },

  async update(moment: Moment): Promise<Moment> {
    const db = await getDatabase();
    const tx = db.transaction("moments", "readwrite");
    await tx.objectStore("moments").put(moment);
    await tx.done;
    return moment;
  },

  async delete(id: string): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction(
      ["moments", "momentMedia", "momentMediaBlobs", "memory_collection_items"],
      "readwrite",
    );
    const media = await tx
      .objectStore("momentMedia")
      .index("by-momentId")
      .getAll(id);
    for (const item of media) {
      await tx.objectStore("momentMedia").delete(item.id);
      await tx.objectStore("momentMediaBlobs").delete(item.id);
    }
    const collectionItems = await tx
      .objectStore("memory_collection_items")
      .index("by-momentId")
      .getAllKeys(id);
    for (const key of collectionItems) {
      await tx.objectStore("memory_collection_items").delete(key);
    }
    await tx.objectStore("moments").delete(id);
    await tx.done;
  },

  async count(): Promise<number> {
    const db = await getDatabase();
    return db.count("moments");
  },
};
