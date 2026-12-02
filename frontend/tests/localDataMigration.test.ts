import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

import type { Trip } from "../src/types/trip";

const legacyTrip: Trip = {
  id: "legacy-v3",
  schemaVersion: 1,
  title: "v3 行程",
  cities: ["西安"],
  startDate: null,
  endDate: null,
  days: [],
  unassignedStops: [],
  sourceDocuments: [],
  createdAt: "2026-11-28T00:00:00.000Z",
  updatedAt: "2026-11-28T00:00:00.000Z",
};

function seedVersion3(): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("routeflow", 3);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains("trips")) {
        const trips = db.createObjectStore("trips", { keyPath: "id" });
        trips.createIndex("by-updatedAt", "updatedAt");
      }
      if (!db.objectStoreNames.contains("history")) {
        db.createObjectStore("history", { keyPath: "tripId" });
      }
      if (!db.objectStoreNames.contains("journal")) {
        const journal = db.createObjectStore("journal", { keyPath: "id" });
        journal.createIndex("by-createdAt", "createdAt");
      }
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("trips", "readwrite");
      tx.objectStore("trips").put(legacyTrip);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

describe("database v3 -> v4 migration", () => {
  it("keeps legacy trips readable and wraps them", async () => {
    await seedVersion3();
    const { storage } = await import("../src/services/storage");
    expect(await storage.getTrip(legacyTrip.id)).toEqual(legacyTrip);

    const raw = await new Promise<Record<string, unknown>>((resolve, reject) => {
      const request = indexedDB.open("routeflow");
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const tx = db.transaction("trips", "readonly");
        const get = tx.objectStore("trips").get(legacyTrip.id);
        get.onsuccess = () => resolve(get.result as Record<string, unknown>);
        get.onerror = () => reject(get.error);
      };
    });
    expect(raw.data).toEqual(legacyTrip);
    expect(typeof raw.ownerId).toBe("string");
    expect(raw.revision).toBe(1);
  });
});
