import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import { storage } from "../src/services/storage";
import type { Trip } from "../src/types/trip";

function trip(id: string): Trip {
  return {
    id,
    schemaVersion: 1,
    title: "本地数据测试",
    cities: ["西安"],
    startDate: null,
    endDate: null,
    days: [],
    unassignedStops: [],
    sourceDocuments: [],
    createdAt: "2026-11-29T00:00:00.000Z",
    updatedAt: "2026-11-29T00:00:00.000Z",
  };
}

describe("local data foundation", () => {
  it("creates one stable local identity", async () => {
    const first = await storage.ensureLocalUser();
    const second = await storage.ensureLocalUser();
    expect(first.identityType).toBe("LOCAL");
    expect(first.id).toBe(second.id);
    expect(first.displayName).toBeNull();
  });

  it("persists preferences with field-level merge", async () => {
    const initial = await storage.ensurePreferences({
      theme: "dark",
      language: "zh",
      mapStyle: "normal",
      reduceMotion: false,
      defaultTransport: "walking",
      showStats: true,
    });
    await storage.updatePreferences({
      appearance: { theme: "light" },
    });
    const updated = await storage.getPreferences();
    expect(updated?.appearance.theme).toBe("light");
    expect(updated?.appearance.mapTheme).toBe(initial.appearance.mapTheme);
    expect(updated?.planning.defaultTransport).toBe(
      initial.planning.defaultTransport,
    );
  });

  it("wraps trips with owner and revision metadata", async () => {
    const value = trip("local-data-revision");
    await storage.deleteTrip(value.id);
    await storage.saveTrip(value);
    const firstRevision = await storage.getTripRevision(value.id);
    expect(firstRevision).toBeGreaterThanOrEqual(1);

    await storage.saveTrip({ ...value, title: "更新后" });
    const secondRevision = await storage.getTripRevision(value.id);
    expect(secondRevision).toBe(firstRevision + 1);
    expect((await storage.getTrip(value.id))?.title).toBe("更新后");

    await expect(
      storage.saveTrip(value, { expectedRevision: firstRevision }),
    ).rejects.toThrow("another window");

    const stored = await storage.getStoredTrip(value.id);
    expect(stored?.revision).toBe(secondRevision);
    expect(stored?.ownerId).toBe((await storage.ensureLocalUser()).id);
    await storage.deleteTrip(value.id);
  });

  it("stores the current session and import draft", async () => {
    await storage.saveSession({
      activeTripId: "trip-session",
      activeDayId: "day-1",
      selectedStopId: "stop-1",
      activePage: "execution",
      listScrollOffset: 120,
    });
    const session = await storage.getSession();
    expect(session?.activeTripId).toBe("trip-session");
    expect(session?.listScrollOffset).toBe(120);

    const draftData = { plan: { title: "草稿" }, documents: [] };
    await storage.saveDraft(draftData, "text", "reviewing");
    expect((await storage.getCurrentDraft())?.data).toEqual(draftData);
    await storage.clearDraft();
    expect(await storage.getCurrentDraft()).toBeNull();
    await storage.clearSession();
  });
});
