import { getDatabase } from "../../../database/database";
import type {
  CreativeVersionRecord,
  CreativeWorkRecord,
} from "../../../database/types";
import { createId } from "../../../lib/id";
import { userRepository } from "../../../repositories/userRepository";

const MAX_VERSIONS = 10;

function now(): string {
  return new Date().toISOString();
}

export interface CreativeSnapshot {
  work: CreativeWorkRecord;
  version: CreativeVersionRecord;
}

export const creativeRepository = {
  async listByJournal(journalId: string): Promise<CreativeWorkRecord[]> {
    const db = await getDatabase();
    const works = await db.getAllFromIndex(
      "creative_works",
      "by-journalId",
      journalId,
    );
    return works.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async get(id: string): Promise<CreativeWorkRecord | null> {
    const db = await getDatabase();
    return (await db.get("creative_works", id)) ?? null;
  },

  async getVersion(id: string): Promise<CreativeVersionRecord | null> {
    const db = await getDatabase();
    return (await db.get("creative_versions", id)) ?? null;
  },

  async loadLatest(
    journalId: string,
    kind: CreativeWorkRecord["kind"],
  ): Promise<CreativeSnapshot | null> {
    const db = await getDatabase();
    const works = await db.getAllFromIndex(
      "creative_works",
      "by-journal-kind",
      [journalId, kind],
    );
    const work = works.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    if (!work?.activeVersionId) return null;
    const version = await db.get("creative_versions", work.activeVersionId);
    return version ? { work, version } : null;
  },

  /**
   * Create or update the journal's single work of this kind and append a
   * version. Source Moment/Journey blobs are never copied.
   */
  async appendVersion(input: {
    journalId: string;
    journalRevision: number;
    sourceFingerprint: string;
    kind: CreativeWorkRecord["kind"];
    title: string;
    origin: CreativeVersionRecord["origin"];
    content: unknown;
  }): Promise<CreativeSnapshot> {
    const db = await getDatabase();
    const owner = await userRepository.getOrCreate();
    const timestamp = now();
    const existing = (
      await db.getAllFromIndex("creative_works", "by-journal-kind", [
        input.journalId,
        input.kind,
      ])
    ).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    const version: CreativeVersionRecord = {
      id: createId(),
      workId: existing?.id ?? createId(),
      createdAt: timestamp,
      origin: input.origin,
      content: input.content,
    };
    const work: CreativeWorkRecord = {
      id: version.workId,
      ownerId: owner.id,
      schemaVersion: 1,
      journalId: input.journalId,
      journalRevision: input.journalRevision,
      sourceFingerprint: input.sourceFingerprint,
      kind: input.kind,
      title: input.title.trim().slice(0, 120) || "未命名旅行作品",
      revision: (existing?.revision ?? 0) + 1,
      status: "saved",
      sourceState: "current",
      createdAt: existing?.createdAt ?? timestamp,
      updatedAt: timestamp,
      activeVersionId: version.id,
    };
    const tx = db.transaction(
      ["creative_works", "creative_versions"],
      "readwrite",
    );
    await tx.objectStore("creative_works").put(work);
    await tx.objectStore("creative_versions").put(version);
    const versions = await tx
      .objectStore("creative_versions")
      .index("by-workId")
      .getAll(work.id);
    const old = versions
      .filter((item) => item.id !== version.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(MAX_VERSIONS - 1);
    for (const item of old) {
      await tx.objectStore("creative_versions").delete(item.id);
    }
    await tx.done;
    return { work, version };
  },

  async updateActiveVersion(
    workId: string,
    content: unknown,
    title?: string,
  ): Promise<CreativeSnapshot | null> {
    const db = await getDatabase();
    const work = await db.get("creative_works", workId);
    if (!work?.activeVersionId) return null;
    const version = await db.get("creative_versions", work.activeVersionId);
    if (!version) return null;
    const timestamp = now();
    const nextVersion = { ...version, content, origin: "user" as const };
    const nextWork: CreativeWorkRecord = {
      ...work,
      title: title?.trim().slice(0, 120) || work.title,
      revision: work.revision + 1,
      updatedAt: timestamp,
      status: "saved",
      sourceState: "current",
    };
    const tx = db.transaction(
      ["creative_works", "creative_versions"],
      "readwrite",
    );
    await tx.objectStore("creative_works").put(nextWork);
    await tx.objectStore("creative_versions").put(nextVersion);
    await tx.done;
    return { work: nextWork, version: nextVersion };
  },

  async remove(id: string): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction(
      ["creative_works", "creative_versions"],
      "readwrite",
    );
    const versions = await tx
      .objectStore("creative_versions")
      .index("by-workId")
      .getAll(id);
    for (const version of versions) {
      await tx.objectStore("creative_versions").delete(version.id);
    }
    await tx.objectStore("creative_works").delete(id);
    await tx.done;
  },
};
