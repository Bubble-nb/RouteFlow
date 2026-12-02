import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { getDatabase } from "../src/database/database";
import { creativeRepository } from "../src/features/creative/repositories/creativeRepository";

describe("creative works", () => {
  it("creates, loads, updates and deletes a versioned work", async () => {
    const journalId = "journal-creative-test";
    const snapshot = await creativeRepository.appendVersion({
      journalId,
      journalRevision: 3,
      sourceFingerprint: "fp-one",
      kind: "guide",
      title: "杭州漫游",
      origin: "ai",
      content: {
        kind: "guide",
        result: {
          title: "杭州漫游",
          intro: "",
          sections: [],
          hashtags: [],
          warnings: [],
        },
      },
    });
    expect(snapshot.work.revision).toBe(1);
    expect(snapshot.work.activeVersionId).toBe(snapshot.version.id);

    const loaded = await creativeRepository.loadLatest(journalId, "guide");
    expect(loaded?.work.title).toBe("杭州漫游");
    expect((loaded?.version.content as { kind: string }).kind).toBe("guide");

    const updated = await creativeRepository.updateActiveVersion(
      snapshot.work.id,
      {
        kind: "guide",
        result: {
          title: "湖边的两天",
          intro: "手动修改",
          sections: [],
          hashtags: [],
          warnings: [],
        },
      },
      "湖边的两天",
    );
    expect(updated?.work.revision).toBe(2);
    expect(updated?.work.title).toBe("湖边的两天");
    expect(updated?.version.id).toBe(snapshot.version.id);

    const second = await creativeRepository.appendVersion({
      journalId,
      journalRevision: 4,
      sourceFingerprint: "fp-two",
      kind: "cover",
      title: "封面",
      origin: "template",
      content: { kind: "cover", spec: { width: 1080, height: 1440 } },
    });
    expect(second.work.kind).toBe("cover");

    await creativeRepository.remove(snapshot.work.id);
    expect(await creativeRepository.get(snapshot.work.id)).toBeNull();
    const db = await getDatabase();
    const versions = await db.getAllFromIndex(
      "creative_versions",
      "by-workId",
      snapshot.work.id,
    );
    expect(versions).toHaveLength(0);
    await creativeRepository.remove(second.work.id);
  });
});
