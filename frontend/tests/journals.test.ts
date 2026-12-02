import "fake-indexeddb/auto";

import { beforeEach, describe, expect, it } from "vitest";

import { getDatabase } from "../src/database/database";
import type { Journey, TrackPoint } from "../src/database/types";
import { folderRepository } from "../src/features/collections/repositories/folderRepository";
import { journalRepository } from "../src/features/journals/repositories/journalRepository";
import { computeJournalStats } from "../src/features/journals/services/journalStats";
import { momentService } from "../src/features/moments/services/momentService";
import { userRepository } from "../src/repositories/userRepository";
import { createId } from "../src/lib/id";

async function makeJourney(
  status: Journey["status"],
  startedAt: string,
  endedAt: string | null,
): Promise<Journey> {
  const db = await getDatabase();
  const owner = await userRepository.getOrCreate();
  const folders = await folderRepository.getOrCreateOwner();
  const timestamp = new Date().toISOString();
  const journey: Journey = {
    id: createId(),
    ownerId: owner.id,
    schemaVersion: 1,
    revision: 1,
    title: `测试旅程 ${status}`,
    tripId: null,
    folderId: folders.JOURNEY_COLLECTION.id,
    status,
    startedAt,
    endedAt,
    endReason: status === "ended" ? "manual" : null,
    timezoneId: "Asia/Shanghai",
    updatedAt: timestamp,
    deletedAt: null,
  };
  await db.put("journeys", journey);
  return journey;
}

function makeTrackPoint(journeyId: string, seq: number, observedAt: string): TrackPoint {
  return {
    id: createId(),
    journeyId,
    segmentId: `${journeyId}-segment`,
    seq,
    observedAt,
    receivedAt: observedAt,
    monotonicMs: null,
    sessionId: `${journeyId}-session`,
    raw: { longitude: 120 + seq * 0.001, latitude: 30 + seq * 0.001, crs: "WGS84" },
    display: {
      longitude: 120.001 + seq * 0.001,
      latitude: 30.001 + seq * 0.001,
      crs: "GCJ-02",
    },
    accuracyMeters: 8,
    speedMps: null,
    headingDegrees: null,
    altitudeMeters: null,
    provider: "browser",
    quality: "accepted",
  };
}

async function linkMoment(journeyId: string, momentId: string): Promise<void> {
  const db = await getDatabase();
  await db.put("journey_moments", {
    id: createId(),
    journeyId,
    momentId,
    linkedAt: new Date().toISOString(),
    relation: "during-journey",
  });
}

describe("travel journals", () => {
  let endedJourney: Journey;
  let momentAId = "";
  let momentBId = "";

  beforeEach(async () => {
    const db = await getDatabase();
    endedJourney = await makeJourney(
      "ended",
      "2026-11-28T01:00:00.000Z",
      "2026-11-29T09:00:00.000Z",
    );
    await db.put(
      "track_points",
      makeTrackPoint(endedJourney.id, 1, "2026-11-28T02:00:00.000Z"),
    );
    await db.put(
      "track_points",
      makeTrackPoint(endedJourney.id, 2, "2026-11-28T02:05:00.000Z"),
    );
    await db.put(
      "track_points",
      makeTrackPoint(endedJourney.id, 3, "2026-11-29T02:00:00.000Z"),
    );
    const momentA = await momentService.createAndSave({
      text: "第一天的记录",
      occurredAt: "2026-11-28T03:00:00.000Z",
    });
    const momentB = await momentService.createAndSave({
      text: "第二天的记录",
      occurredAt: "2026-11-29T03:00:00.000Z",
    });
    momentAId = momentA.id;
    momentBId = momentB.id;
    await linkMoment(endedJourney.id, momentA.id);
    await linkMoment(endedJourney.id, momentB.id);
  });

  it("creates a draft from an ended Journey and deduplicates moments", async () => {
    const journal = await journalRepository.createDraft({
      journeyIds: [endedJourney.id],
      manualMomentIds: [momentAId],
    });
    expect(journal.title).toContain("测试旅程 ended");
    const bundle = await journalRepository.getBundle(journal.id);
    expect(bundle).toBeTruthy();
    expect(bundle!.journeys).toHaveLength(1);
    expect(bundle!.moments).toHaveLength(2);
    expect(bundle!.blocks.filter((block) => block.content.type === "moment")).toHaveLength(2);
    expect(bundle!.blocks.some((block) => block.content.type === "journey-map")).toBe(true);
    const stats = await computeJournalStats(bundle!);
    expect(stats.momentCount).toBe(2);
    expect(stats.dayCount).toBeGreaterThanOrEqual(2);
    expect(stats.distanceMeters).toBeGreaterThan(0);
    await journalRepository.delete(journal.id);
  });

  it("rejects recording Journeys and keeps source data after journal deletion", async () => {
    const recording = await makeJourney("recording", "2026-11-29T10:00:00.000Z", null);
    await expect(
      journalRepository.createDraft({ journeyIds: [recording.id] }),
    ).rejects.toThrow("JOURNAL_SOURCE_NOT_READY");

    const journal = await journalRepository.createDraft({
      journeyIds: [endedJourney.id],
    });
    const duplicate = await journalRepository.duplicate(journal.id);
    expect(duplicate.id).not.toBe(journal.id);
    const blocks = await (await getDatabase()).getAllFromIndex(
      "journal_blocks",
      "by-journalId",
      duplicate.id,
    );
    expect(blocks.length).toBeGreaterThan(0);
    await journalRepository.delete(journal.id);
    await journalRepository.delete(duplicate.id);
    expect(await momentService.getById(momentAId)).toBeTruthy();
    await expect((getDatabase()).then((db) => db.get("journeys", endedJourney.id))).resolves.toBeTruthy();
  });

  it("hides a moment from preview statistics and edits captions without touching Moment", async () => {
    const journal = await journalRepository.createDraft({
      journeyIds: [endedJourney.id],
    });
    await journalRepository.setMomentVisible(journal.id, momentAId, false);
    let bundle = await journalRepository.getBundle(journal.id);
    let stats = await computeJournalStats(bundle!);
    expect(stats.momentCount).toBe(1);
    const momentBlock = bundle!.blocks.find(
      (block) => block.content.type === "moment" && block.content.momentId === momentBId,
    );
    expect(momentBlock).toBeTruthy();
    await journalRepository.updateBlock(momentBlock!.id, {
      content: {
        type: "moment",
        momentId: momentBId,
        captionOverride: "只在日志里出现的话",
        mediaIds: [],
      },
    });
    bundle = await journalRepository.getBundle(journal.id);
    const edited = bundle!.blocks.find((block) => block.id === momentBlock!.id);
    expect(edited?.content).toMatchObject({
      captionOverride: "只在日志里出现的话",
    });
    expect((await momentService.getById(momentBId))?.text).toBe("第二天的记录");
    await journalRepository.delete(journal.id);
  });

  it("detects stale journal revisions", async () => {
    const journal = await journalRepository.createDraft({
      journeyIds: [endedJourney.id],
    });
    const updated = await journalRepository.update(
      journal.id,
      { title: "新的标题" },
      journal.revision,
    );
    await expect(
      journalRepository.update(journal.id, { title: "过期修改" }, journal.revision),
    ).rejects.toThrow("JOURNAL_REVISION_CONFLICT");
    expect(updated.revision).toBe(journal.revision + 1);
    await journalRepository.delete(journal.id);
  });
});
