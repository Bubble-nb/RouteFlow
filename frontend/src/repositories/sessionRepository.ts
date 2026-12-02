import { getDatabase } from "../database/database";
import type { AppSession } from "../database/types";

export type AppSessionPatch = Partial<Omit<AppSession, "id" | "updatedAt">>;

const EMPTY_SESSION: AppSession = {
  id: "current",
  activeTripId: null,
  activeDayId: null,
  selectedStopId: null,
  activePage: "home",
  listScrollOffset: 0,
  updatedAt: "1970-01-01T00:00:00.000Z",
};

export const sessionRepository = {
  async get(): Promise<AppSession | null> {
    const db = await getDatabase();
    return (await db.get("app_sessions", "current")) ?? null;
  },

  async save(patch: AppSessionPatch): Promise<AppSession> {
    const db = await getDatabase();
    const previous = (await db.get("app_sessions", "current")) ?? EMPTY_SESSION;
    const next: AppSession = {
      ...previous,
      ...patch,
      id: "current",
      updatedAt: new Date().toISOString(),
    };
    const tx = db.transaction("app_sessions", "readwrite");
    await tx.objectStore("app_sessions").put(next);
    await tx.done;
    return next;
  },

  async clear(): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction("app_sessions", "readwrite");
    await tx.objectStore("app_sessions").delete("current");
    await tx.done;
  },
};
