import { getDatabase } from "../../../database/database";
import type {
  Moment,
  MomentMedia,
  MomentMediaBlobRecord,
} from "../../../database/types";

export const momentMediaRepository = {
  async addMedia(
    moment: Moment,
    media: MomentMedia,
    blob: MomentMediaBlobRecord,
  ): Promise<Moment> {
    const db = await getDatabase();
    const tx = db.transaction(
      ["moments", "momentMedia", "momentMediaBlobs"],
      "readwrite",
    );
    await tx.objectStore("momentMedia").put(media);
    await tx.objectStore("momentMediaBlobs").put(blob);
    const current = (await tx.objectStore("moments").get(moment.id)) ?? moment;
    const next: Moment = {
      ...current,
      mediaIds: [...current.mediaIds.filter((id) => id !== media.id), media.id],
      updatedAt: new Date().toISOString(),
    };
    await tx.objectStore("moments").put(next);
    await tx.done;
    return next;
  },

  async getMetadata(id: string): Promise<MomentMedia | null> {
    const db = await getDatabase();
    return (await db.get("momentMedia", id)) ?? null;
  },

  async getBlob(id: string): Promise<MomentMediaBlobRecord | null> {
    const db = await getDatabase();
    return (await db.get("momentMediaBlobs", id)) ?? null;
  },

  async listByMoment(momentId: string): Promise<MomentMedia[]> {
    const db = await getDatabase();
    return db.getAllFromIndex("momentMedia", "by-momentId", momentId);
  },

  async deleteMedia(id: string): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction(
      ["moments", "momentMedia", "momentMediaBlobs"],
      "readwrite",
    );
    const metadata = await tx.objectStore("momentMedia").get(id);
    if (metadata) {
      const moment = await tx.objectStore("moments").get(metadata.momentId);
      if (moment) {
        await tx.objectStore("moments").put({
          ...moment,
          mediaIds: moment.mediaIds.filter((mediaId) => mediaId !== id),
          updatedAt: new Date().toISOString(),
        });
      }
    }
    await tx.objectStore("momentMedia").delete(id);
    await tx.objectStore("momentMediaBlobs").delete(id);
    await tx.done;
  },

  async deleteByMoment(momentId: string): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction(
      ["momentMedia", "momentMediaBlobs"],
      "readwrite",
    );
    const keys = await tx
      .objectStore("momentMedia")
      .index("by-momentId")
      .getAllKeys(momentId);
    for (const key of keys) {
      await tx.objectStore("momentMedia").delete(key);
      await tx.objectStore("momentMediaBlobs").delete(key);
    }
    await tx.done;
  },
};
