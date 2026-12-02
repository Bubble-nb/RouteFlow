import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import type { Moment, MomentMedia, MomentMediaBlobRecord } from "../src/database/types";
import { momentRepository } from "../src/features/moments/repositories/momentRepository";
import { momentService } from "../src/features/moments/services/momentService";
import { storage } from "../src/services/storage";
import type { Trip } from "../src/types/trip";

function linkedTrip(id: string): Trip {
  return {
    id,
    schemaVersion: 1,
    title: "Moment 关联测试",
    cities: ["西安"],
    startDate: null,
    endDate: null,
    days: [
      {
        id: "day-link",
        dayNumber: 1,
        date: null,
        title: "第一天",
        city: "西安",
        defaultTransport: "walking",
        stops: [
          {
            id: "stop-link",
            order: 1,
            originalName: "钟楼",
            name: "西安钟楼",
            category: null,
            city: "西安",
            address: null,
            poiId: null,
            coordinates: { longitude: 108.94, latitude: 34.26, coordinateSystem: "GCJ-02" },
            arrivalTime: null,
            departureTime: null,
            stayMinutes: null,
            transportToNext: "walking",
            required: false,
            optional: false,
            orderLocked: false,
            timeLocked: false,
            status: "pending",
            matchStatus: "matched",
            sourceText: null,
            sourceDocumentId: null,
            informationSource: "explicit",
            notes: "",
          },
        ],
        segments: [],
        notes: "",
      },
    ],
    unassignedStops: [],
    sourceDocuments: [],
    createdAt: "2026-11-29T00:00:00.000Z",
    updatedAt: "2026-11-29T00:00:00.000Z",
  };
}

describe("Moment", () => {
  it("creates a text draft, finalizes it, edits time and deletes it", async () => {
    const draft = await momentService.saveDraft({
      text: "在城墙边停下来。",
      occurredAt: "2026-11-29T06:00:00.000Z",
    });
    expect(draft.status).toBe("draft");
    const saved = await momentService.finalizeDraft(draft.id);
    expect(saved.status).toBe("saved");

    const updated = await momentService.updateMoment(draft.id, {
      text: "风从城墙边吹过来。",
      occurredAt: "2026-11-29T07:00:00.000Z",
    });
    expect(updated.timeSource).toBe("user_edited");
    expect(updated.createdAt).toBe(saved.createdAt);

    const list = await momentService.listRecent();
    expect(list.some((item) => item.id === draft.id)).toBe(true);
    await momentService.deleteMoment(draft.id);
    expect(await momentService.getById(draft.id)).toBeNull();
  });

  it("stores media metadata and blobs in the shared database and cleans them on delete", async () => {
    const moment: Moment = {
      id: "moment-media-test",
      schemaVersion: 1,
      text: null,
      mediaIds: ["media-test"],
      occurredAt: "2026-11-29T08:00:00.000Z",
      timeSource: "device_created",
      createdAt: "2026-11-29T08:00:00.000Z",
      updatedAt: "2026-11-29T08:00:00.000Z",
      tripId: null,
      dayId: null,
      stopId: null,
      location: null,
      status: "saved",
    };
    const media: MomentMedia = {
      id: "media-test",
      momentId: moment.id,
      type: "image",
      mimeType: "image/png",
      fileName: "test.png",
      sizeBytes: 3,
      width: 1,
      height: 1,
      createdAt: moment.createdAt,
      capturedAt: null,
      thumbnailAvailable: false,
    };
    const blob: MomentMediaBlobRecord = {
      id: media.id,
      originalBlob: new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }),
      thumbnailBlob: null,
    };
    await momentRepository.delete(moment.id);
    await momentRepository.createWithMedia(moment, [media], [blob]);
    expect(await momentService.getMediaMetadata(media.id)).toEqual(media);
    expect((await momentService.getMediaBlob(media.id))?.originalBlob.size).toBe(3);
    await momentService.deleteMoment(moment.id);
    expect(await momentService.getMediaBlob(media.id)).toBeNull();
    expect(await momentRepository.getById(moment.id)).toBeNull();
  });

  it("preserves a Moment when its Trip is deleted, clearing stale associations", async () => {
    const trip = linkedTrip("trip-moment-link");
    await storage.deleteTrip(trip.id);
    await storage.saveTrip(trip);
    const moment = await momentService.createAndSave({
      text: "关联钟楼",
      tripId: trip.id,
      dayId: "day-link",
      stopId: "stop-link",
    });
    expect(moment.tripId).toBe(trip.id);
    await storage.deleteTrip(trip.id);
    const remaining = await momentService.getById(moment.id);
    expect(remaining).not.toBeNull();
    expect(remaining?.tripId).toBeNull();
    expect(remaining?.dayId).toBeNull();
    expect(remaining?.stopId).toBeNull();
    await momentService.deleteMoment(moment.id);
  });
});
