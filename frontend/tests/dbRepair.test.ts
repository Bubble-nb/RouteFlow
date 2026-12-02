import "fake-indexeddb/auto";

import { describe, expect, it } from "vitest";

describe("workspace schema repair", () => {
  it("creates missing core stores when upgrading a damaged v10 workspace", async () => {
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("routeflow", 10);
      request.onupgradeneeded = () => {
        // Simulate a field build whose upgrade aborted after making an
        // unrelated store, leaving no trips/folders/journal stores.
        if (!request.result.objectStoreNames.contains("orphan")) {
          request.result.createObjectStore("orphan", { keyPath: "id" });
        }
      };
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
      request.onerror = () => reject(request.error);
    });

    const { getDatabase } = await import("../src/database/database");
    const db = await getDatabase();
    expect(db.version).toBe(11);
    for (const store of [
      "trips",
      "local_users",
      "moments",
      "journeys",
      "folders",
      "travel_journals",
      "journal_blocks",
      "creative_works",
      "creative_versions",
    ]) {
      expect(Array.from(db.objectStoreNames)).toContain(store);
    }
    db.close();
  });
});
