import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { storage } from "../src/services/storage";
import type { JournalEntry } from "../src/types/journal";
import type { Trip } from "../src/types/trip";

const trip: Trip = {
  id: "trip-test-1",
  schemaVersion: 1,
  title: "测试行程",
  cities: ["西安"],
  startDate: null,
  endDate: null,
  days: [],
  unassignedStops: [],
  sourceDocuments: [],
  createdAt: "2026-11-28T00:00:00.000Z",
  updatedAt: "2026-11-28T00:00:00.000Z",
};

describe("storage", () => {
  it("saves, reads, lists and deletes a trip", async () => {
    await storage.deleteTrip(trip.id);
    await storage.saveTrip(trip);

    expect(await storage.getTrip(trip.id)).toEqual(trip);
    expect((await storage.listTrips()).some((item) => item.id === trip.id)).toBe(true);

    await storage.deleteTrip(trip.id);
    expect(await storage.getTrip(trip.id)).toBeUndefined();
  });

  it("saves, lists and deletes journal entries", async () => {
    const entry: JournalEntry = {
      id: "journal-test",
      schemaVersion: 1,
      tripId: trip.id,
      title: "第一天",
      text: "风很轻。",
      mood: "calm",
      createdAt: "2026-11-29T08:00:00.000Z",
      photo: null,
      location: null,
    };
    await storage.deleteJournalEntry(entry.id);
    await storage.saveJournalEntry(entry);

    expect(await storage.listJournalEntries()).toEqual([entry]);

    await storage.deleteJournalEntry(entry.id);
    expect(await storage.listJournalEntries()).toEqual([]);
  });

  it("persists edit history and clears it with the trip", async () => {
    await storage.deleteTrip(trip.id);
    const snapshot = { ...trip, title: "修改前" };
    await storage.saveHistory(trip.id, [snapshot]);

    expect(await storage.getHistory(trip.id)).toEqual([snapshot]);

    await storage.saveTrip(trip);
    await storage.deleteTrip(trip.id);
    expect(await storage.getHistory(trip.id)).toEqual([]);
  });
});
