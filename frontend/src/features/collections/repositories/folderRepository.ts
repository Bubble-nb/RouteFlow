import { getDatabase } from "../../../database/database";
import type { Folder, FolderType } from "../../../database/types";
import { createId } from "../../../lib/id";
import { userRepository } from "../../../repositories/userRepository";

const DEFAULT_NAMES: Record<FolderType, string> = {
  PLACE_COLLECTION: "默认收藏",
  JOURNEY_COLLECTION: "默认旅程",
};

const RECENT_KEYS: Record<FolderType, string> = {
  PLACE_COLLECTION: "collectionRecentPlace",
  JOURNEY_COLLECTION: "collectionRecentJourney",
};

function now(): string {
  return new Date().toISOString();
}

export const folderRepository = {
  async ensureDefaults(
    ownerId: string,
  ): Promise<Record<FolderType, Folder>> {
    const db = await getDatabase();
    const existing = await db.getAllFromIndex(
      "folders",
      "by-owner-type",
      [ownerId, "PLACE_COLLECTION"] as [string, string],
    ).catch(() => [] as Folder[]);
    const journey = await db.getAllFromIndex(
      "folders",
      "by-owner-type",
      [ownerId, "JOURNEY_COLLECTION"] as [string, string],
    ).catch(() => [] as Folder[]);
    let place = existing.find((folder) => folder.isDefault);
    let journeyDefault = journey.find((folder) => folder.isDefault);
    const tx = db.transaction("folders", "readwrite");
    if (!place) {
      const timestamp = now();
      place = {
        id: createId(),
        ownerId,
        type: "PLACE_COLLECTION",
        name: DEFAULT_NAMES.PLACE_COLLECTION,
        isDefault: true,
        sortOrder: 0,
        createdAt: timestamp,
        updatedAt: timestamp,
        revision: 1,
      };
      await tx.objectStore("folders").put(place);
    }
    if (!journeyDefault) {
      const timestamp = now();
      journeyDefault = {
        id: createId(),
        ownerId,
        type: "JOURNEY_COLLECTION",
        name: DEFAULT_NAMES.JOURNEY_COLLECTION,
        isDefault: true,
        sortOrder: 0,
        createdAt: timestamp,
        updatedAt: timestamp,
        revision: 1,
      };
      await tx.objectStore("folders").put(journeyDefault);
    }
    await tx.done;
    return { PLACE_COLLECTION: place, JOURNEY_COLLECTION: journeyDefault };
  },

  async getOrCreateOwner(): Promise<Record<FolderType, Folder>> {
    const user = await userRepository.getOrCreate();
    return this.ensureDefaults(user.id);
  },

  async resolveDefault(type: FolderType): Promise<Folder> {
    const folders = await this.getOrCreateOwner();
    return folders[type];
  },

  /**
   * Resolve the destination for a newly saved item:
   * explicit valid choice → recent valid folder → system default.
   */
  async resolveTarget(type: FolderType, requestedId?: string | null): Promise<Folder> {
    if (requestedId) {
      const requested = await this.get(requestedId);
      if (requested && requested.type === type) return requested;
    }
    const recent = await this.getRecent(type);
    if (recent) return recent;
    return this.resolveDefault(type);
  },

  async getRecent(type: FolderType): Promise<Folder | null> {
    const user = await userRepository.getOrCreate();
    const db = await getDatabase();
    const metadata = await db.get("app_metadata", RECENT_KEYS[type]);
    const value = metadata?.value as { ownerId?: string; folderId?: string } | undefined;
    if (!value?.folderId || value.ownerId !== user.id) return null;
    const folder = await this.get(value.folderId);
    return folder && folder.ownerId === user.id && folder.type === type ? folder : null;
  },

  async recordRecent(type: FolderType, folderId: string): Promise<void> {
    const folder = await this.get(folderId);
    if (!folder || folder.type !== type) return;
    const db = await getDatabase();
    await db.put("app_metadata", {
      key: RECENT_KEYS[type],
      value: { ownerId: folder.ownerId, folderId: folder.id },
      updatedAt: now(),
    });
  },

  async list(type: FolderType): Promise<Folder[]> {
    const user = await userRepository.getOrCreate();
    const db = await getDatabase();
    const all = await db.getAllFromIndex(
      "folders",
      "by-owner-type",
      [user.id, type] as [string, string],
    ).catch(() => [] as Folder[]);
    return all.sort(
      (a, b) =>
        Number(b.isDefault) - Number(a.isDefault) ||
        a.sortOrder - b.sortOrder ||
        a.createdAt.localeCompare(b.createdAt),
    );
  },

  async get(id: string): Promise<Folder | null> {
    const db = await getDatabase();
    return (await db.get("folders", id)) ?? null;
  },

  async create(type: FolderType, name: string): Promise<Folder> {
    const user = await userRepository.getOrCreate();
    const folders = await this.list(type);
    const trimmed = name.trim().slice(0, 60);
    const normalized = trimmed.toLocaleLowerCase();
    if (!normalized) throw new Error("FOLDER_NAME_INVALID");
    if (folders.some((folder) => folder.name.trim().toLocaleLowerCase() === normalized)) {
      throw new Error("FOLDER_NAME_DUPLICATE");
    }
    const timestamp = now();
    const folder: Folder = {
      id: createId(),
      ownerId: user.id,
      type,
      name: trimmed,
      isDefault: false,
      sortOrder: folders.length,
      createdAt: timestamp,
      updatedAt: timestamp,
      revision: 1,
    };
    const db = await getDatabase();
    const tx = db.transaction("folders", "readwrite");
    await tx.objectStore("folders").put(folder);
    await tx.done;
    return folder;
  },

  async rename(id: string, name: string): Promise<Folder> {
    const folder = await this.get(id);
    if (!folder) throw new Error("FOLDER_NOT_FOUND");
    if (folder.isDefault) throw new Error("DEFAULT_FOLDER_CANNOT_DELETE");
    const trimmed = name.trim().slice(0, 60);
    const normalized = trimmed.toLocaleLowerCase();
    if (!normalized) throw new Error("FOLDER_NAME_INVALID");
    const siblings = await this.list(folder.type);
    if (
      siblings.some(
        (item) =>
          item.id !== id &&
          item.name.trim().toLocaleLowerCase() === normalized,
      )
    ) {
      throw new Error("FOLDER_NAME_DUPLICATE");
    }
    const next: Folder = {
      ...folder,
      name: trimmed,
      updatedAt: now(),
      revision: folder.revision + 1,
    };
    const db = await getDatabase();
    const tx = db.transaction("folders", "readwrite");
    await tx.objectStore("folders").put(next);
    await tx.done;
    return next;
  },

  async deleteAndMoveToDefault(id: string): Promise<void> {
    const folder = await this.get(id);
    if (!folder) return;
    if (folder.isDefault) throw new Error("DEFAULT_FOLDER_CANNOT_DELETE");
    const defaults = await this.enforceOwnerDefaults(folder.ownerId);
    const target = defaults[folder.type];
    const db = await getDatabase();
    const tx = db.transaction(["folders", "moments", "journeys"], "readwrite");
    if (folder.type === "PLACE_COLLECTION") {
      const moments = await tx.objectStore("moments").index("by-folderId").getAll(id);
      for (const moment of moments) {
        await tx.objectStore("moments").put({ ...moment, folderId: target.id });
      }
    } else {
      const journeys = await tx.objectStore("journeys").getAll();
      for (const journey of journeys) {
        if (journey.folderId === id) {
          await tx.objectStore("journeys").put({ ...journey, folderId: target.id });
        }
      }
    }
    await tx.objectStore("folders").delete(id);
    await tx.done;
  },

  async enforceOwnerDefaults(ownerId: string): Promise<Record<FolderType, Folder>> {
    return this.ensureDefaults(ownerId);
  },

  async moveMoments(ids: string[], targetFolderId: string): Promise<void> {
    const target = await this.get(targetFolderId);
    if (!target || target.type !== "PLACE_COLLECTION") throw new Error("FOLDER_TYPE_MISMATCH");
    const db = await getDatabase();
    const tx = db.transaction("moments", "readwrite");
    for (const id of ids) {
      const moment = await tx.objectStore("moments").get(id);
      if (moment) await tx.objectStore("moments").put({ ...moment, folderId: targetFolderId });
    }
    await tx.done;
  },

  async moveJourneys(ids: string[], targetFolderId: string): Promise<void> {
    const target = await this.get(targetFolderId);
    if (!target || target.type !== "JOURNEY_COLLECTION") throw new Error("FOLDER_TYPE_MISMATCH");
    const db = await getDatabase();
    const tx = db.transaction("journeys", "readwrite");
    for (const id of ids) {
      const journey = await tx.objectStore("journeys").get(id);
      if (journey && journey.status !== "recording" && journey.status !== "paused") {
        await tx.objectStore("journeys").put({ ...journey, folderId: targetFolderId, updatedAt: new Date().toISOString() });
      }
    }
    await tx.done;
  },

  async reorder(type: FolderType, orderedIds: string[]): Promise<void> {
    const user = await userRepository.getOrCreate();
    const db = await getDatabase();
    const tx = db.transaction("folders", "readwrite");
    let order = 1;
    for (const id of orderedIds) {
      const folder = await tx.objectStore("folders").get(id);
      if (!folder || folder.ownerId !== user.id || folder.type !== type) continue;
      await tx.objectStore("folders").put({
        ...folder,
        sortOrder: order,
        updatedAt: now(),
      });
      order += 1;
    }
    await tx.done;
  },
};
