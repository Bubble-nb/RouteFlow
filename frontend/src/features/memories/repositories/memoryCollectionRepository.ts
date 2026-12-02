import { getDatabase } from "../../../database/database";
import type {
  MemoryCollection,
  MemoryCollectionItem,
  Moment,
} from "../../../database/types";
import { createId } from "../../../lib/id";
import { userRepository } from "../../../repositories/userRepository";

function now(): string {
  return new Date().toISOString();
}

export const memoryCollectionRepository = {
  async list(): Promise<MemoryCollection[]> {
    const db = await getDatabase();
    const all = await db.getAll("memory_collections");
    return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async getById(id: string): Promise<MemoryCollection | null> {
    const db = await getDatabase();
    return (await db.get("memory_collections", id)) ?? null;
  },

  async create(input: {
    title: string;
    description?: string | null;
    coverMediaId?: string | null;
  }): Promise<MemoryCollection> {
    const user = await userRepository.getOrCreate();
    const timestamp = now();
    const collection: MemoryCollection = {
      id: createId(),
      schemaVersion: 1,
      ownerId: user.id,
      title: input.title.trim() || "旅行回忆",
      description: input.description?.trim() || null,
      coverType: input.coverMediaId ? "moment-media" : "automatic",
      coverMediaId: input.coverMediaId ?? null,
      sortMode: "time-desc",
      createdAt: timestamp,
      updatedAt: timestamp,
      revision: 1,
    };
    const db = await getDatabase();
    const tx = db.transaction("memory_collections", "readwrite");
    await tx.objectStore("memory_collections").put(collection);
    await tx.done;
    return collection;
  },

  async update(
    id: string,
    patch: Partial<Pick<MemoryCollection, "title" | "description" | "coverType" | "coverMediaId" | "sortMode">>,
  ): Promise<MemoryCollection> {
    const existing = await this.getById(id);
    if (!existing) throw new Error("回忆合集不存在");
    const next: MemoryCollection = {
      ...existing,
      ...patch,
      title: patch.title?.trim() || existing.title,
      updatedAt: now(),
      revision: existing.revision + 1,
    };
    const db = await getDatabase();
    const tx = db.transaction("memory_collections", "readwrite");
    await tx.objectStore("memory_collections").put(next);
    await tx.done;
    return next;
  },

  async delete(id: string): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction(
      ["memory_collections", "memory_collection_items"],
      "readwrite",
    );
    await tx.objectStore("memory_collections").delete(id);
    const keys = await tx
      .objectStore("memory_collection_items")
      .index("by-collectionId")
      .getAllKeys(id);
    await Promise.all(
      keys.map((key) => tx.objectStore("memory_collection_items").delete(key)),
    );
    await tx.done;
  },

  async addMoment(collectionId: string, momentId: string): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction(
      ["memory_collections", "memory_collection_items"],
      "readwrite",
    );
    const collection = await tx
      .objectStore("memory_collections")
      .get(collectionId);
    if (!collection) {
      await tx.done;
      throw new Error("回忆合集不存在");
    }
    const existing = await tx
      .objectStore("memory_collection_items")
      .index("by-collection-moment")
      .get([collectionId, momentId]);
    if (existing) {
      await tx.done;
      return;
    }
    const items = await tx
      .objectStore("memory_collection_items")
      .index("by-collectionId")
      .getAll(collectionId);
    const maxSort = items.reduce((max, item) => Math.max(max, item.sortOrder), 0);
    const item: MemoryCollectionItem = {
      id: createId(),
      collectionId,
      momentId,
      sortOrder: maxSort + 1,
      addedAt: now(),
    };
    await tx.objectStore("memory_collection_items").put(item);
    await tx.objectStore("memory_collections").put({
      ...collection,
      updatedAt: now(),
      revision: collection.revision + 1,
    });
    await tx.done;
  },

  async removeMoment(collectionId: string, momentId: string): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction(
      ["memory_collections", "memory_collection_items"],
      "readwrite",
    );
    const item = await tx
      .objectStore("memory_collection_items")
      .index("by-collection-moment")
      .get([collectionId, momentId]);
    if (item) {
      await tx.objectStore("memory_collection_items").delete(item.id);
    }
    const collection = await tx
      .objectStore("memory_collections")
      .get(collectionId);
    if (collection) {
      await tx.objectStore("memory_collections").put({
        ...collection,
        updatedAt: now(),
        revision: collection.revision + 1,
      });
    }
    await tx.done;
  },

  async listMoments(collectionId: string): Promise<Moment[]> {
    const db = await getDatabase();
    const items = await db.getAllFromIndex(
      "memory_collection_items",
      "by-collectionId",
      collectionId,
    );
    const moments = await Promise.all(
      items.map((item) => db.get("moments", item.momentId)),
    );
    const byId = new Map(
      moments
        .filter((moment): moment is Moment => Boolean(moment))
        .map((moment) => [moment.id, moment]),
    );
    return items
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((item) => byId.get(item.momentId))
      .filter((moment): moment is Moment => Boolean(moment));
  },

  async collectionIdsForMoment(momentId: string): Promise<string[]> {
    const db = await getDatabase();
    const items = await db.getAllFromIndex(
      "memory_collection_items",
      "by-momentId",
      momentId,
    );
    return items.map((item) => item.collectionId);
  },
};
