import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import type { TrackPoint } from "../src/database/types";
import { memoryCollectionRepository } from "../src/features/memories/repositories/memoryCollectionRepository";
import { journeyRepository } from "../src/features/journey/repositories/journeyRepository";
import { momentService } from "../src/features/moments/services/momentService";
import { queryTrackTimes } from "../src/features/journey/services/trackTimeQuery";

function point(seq: number, segmentId = "segment-1"): TrackPoint {
  return {
    id: `point-${seq}`,
    journeyId: "placeholder",
    segmentId,
    seq,
    observedAt: new Date(Date.UTC(2026, 10, 29, 8, 0, seq)).toISOString(),
    receivedAt: new Date().toISOString(),
    monotonicMs: seq * 1000,
    sessionId: "session-test",
    raw: { longitude: 108.94 + seq * 0.0001, latitude: 34.26, crs: "WGS84" },
    display: { longitude: 108.941 + seq * 0.0001, latitude: 34.261, crs: "GCJ-02" },
    accuracyMeters: 12,
    speedMps: 1.2,
    headingDegrees: 90,
    altitudeMeters: null,
    provider: "browser",
    quality: "accepted",
  };
}

describe("memory collections", () => {
  it("creates a collection and references Moments without copying them", async () => {
    const moment = await momentService.createAndSave({ text: "合集测试记录" });
    const collection = await memoryCollectionRepository.create({ title: "西安回忆" });
    await memoryCollectionRepository.addMoment(collection.id, moment.id);
    const members = await memoryCollectionRepository.listMoments(collection.id);
    expect(members.map((item) => item.id)).toEqual([moment.id]);
    expect(members[0]?.text).toBe("合集测试记录");

    await momentService.deleteMoment(moment.id);
    expect(await memoryCollectionRepository.listMoments(collection.id)).toEqual([]);
    await memoryCollectionRepository.delete(collection.id);
    expect(await memoryCollectionRepository.getById(collection.id)).toBeNull();
  });
});

describe("journey track time query", () => {
  it("returns an explicit interpolation range for a tap on a continuous segment", () => {
    const a = point(1);
    const b = point(2);
    const tap = {
      longitude: (a.display!.longitude + b.display!.longitude) / 2,
      latitude: (a.display!.latitude + b.display!.latitude) / 2,
    };
    const matches = queryTrackTimes([a, b], tap, 45);
    expect(matches).toHaveLength(1);
    expect(matches[0].source).toBe("sample");
    expect([a.observedAt, b.observedAt]).toContain(matches[0].estimatedAt);
  });

  it("stays usable across a paused segment gap by using the nearest sample", () => {
    const a = point(1, "segment-1");
    const b = point(2, "segment-2");
    const matches = queryTrackTimes(
      [a, b],
      { longitude: b.display!.longitude, latitude: b.display!.latitude },
      120,
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].estimatedAt).toBe(b.observedAt);
    expect(matches[0].distanceMeters).toBeLessThanOrEqual(2);
  });
});

describe("journey repository", () => {
  it("persists an active journey, track points and an ended summary", async () => {
    const current = await journeyRepository.getActive();
    if (current) await journeyRepository.end(current, "manual");
    const journey = await journeyRepository.start({
      title: "测试循游",
      initialPoint: point(1),
    });
    expect(journey.status).toBe("recording");
    expect((await journeyRepository.getActive())?.id).toBe(journey.id);
    await expect(
      journeyRepository.start({ initialPoint: point(1, "segment-2") }),
    ).rejects.toThrow("JOURNEY_ACTIVE_EXISTS");
    await journeyRepository.appendPoint(journey, point(2));
    expect((await journeyRepository.listPoints(journey.id)).length).toBe(2);
    const ended = await journeyRepository.end(journey, "manual");
    expect(ended.status).toBe("ended");
    expect(ended.endedAt).toBeTruthy();
    expect((await journeyRepository.getActive())).toBeNull();
  });
});
