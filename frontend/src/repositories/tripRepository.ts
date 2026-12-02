import { getDatabase } from "../database/database";
import type { EditHistoryRecord, StoredTrip } from "../database/types";
import { createId } from "../lib/id";
import type { RouteSegment, Stop, Trip, TripDay } from "../types/trip";
import { validateTripForSave } from "../schemas/tripSchema";
import { publishDataChange } from "../services/dataEvents";
import { historyRepository } from "./historyRepository";
import { userRepository } from "./userRepository";

export class RevisionConflictError extends Error {
  readonly currentRevision: number;

  constructor(currentRevision: number) {
    super("Trip was modified in another window");
    this.name = "RevisionConflictError";
    this.currentRevision = currentRevision;
  }
}

export interface TripSaveOptions {
  expectedRevision?: number;
  actionType?: string;
  description?: string;
  snapshotBefore?: Trip;
}

const queues = new Map<string, Promise<unknown>>();

function enqueue<T>(tripId: string, task: () => Promise<T>): Promise<T> {
  const previous = queues.get(tripId) ?? Promise.resolve();
  const run = previous.catch(() => undefined).then(task);
  queues.set(tripId, run);
  const cleanup = () => {
    if (queues.get(tripId) === run) queues.delete(tripId);
  };
  run.then(cleanup, cleanup);
  return run;
}

/** Called when switching accounts so pending work never crosses workspaces. */
export function resetTripWriteQueues(): void {
  queues.clear();
}

function isStoredTrip(value: unknown): value is StoredTrip {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.ownerId === "string" &&
    typeof record.revision === "number" &&
    typeof record.data === "object" &&
    record.data !== null
  );
}

function unwrap(value: unknown): Trip | undefined {
  if (!value) return undefined;
  if (isStoredTrip(value)) return value.data;
  const trip = value as Partial<Trip>;
  return typeof trip.id === "string" ? (trip as Trip) : undefined;
}

function validateTrip(trip: Trip): void {
  if (!trip || typeof trip.id !== "string" || !trip.id.trim()) {
    throw new Error("旅行 ID 无效");
  }
  if (!Array.isArray(trip.days) || !Array.isArray(trip.unassignedStops)) {
    throw new Error("旅行数据结构无效");
  }
}

function resetStop(stop: Stop): Stop {
  return { ...stop, status: "pending" };
}

function cloneTrip(trip: Trip, idMap: Map<string, string>): Trip {
  const timestamp = new Date().toISOString();
  const newTripId = createId();
  idMap.set(trip.id, newTripId);
  const days: TripDay[] = trip.days.map((day) => {
    const newDayId = createId();
    idMap.set(day.id, newDayId);
    const stops = day.stops.map((stop) => {
      const newStopId = createId();
      idMap.set(stop.id, newStopId);
      return resetStop({ ...stop, id: newStopId, coordinates: stop.coordinates ? { ...stop.coordinates } : null });
    });
    const segments: RouteSegment[] = day.segments.map((segment) => {
      const newSegmentId = createId();
      idMap.set(segment.id, newSegmentId);
      return {
        ...segment,
        id: newSegmentId,
        fromStopId: idMap.get(segment.fromStopId) ?? segment.fromStopId,
        toStopId: idMap.get(segment.toStopId) ?? segment.toStopId,
        polyline: segment.polyline.map((point) => ({ ...point })),
      };
    });
    return {
      ...day,
      id: newDayId,
      stops,
      segments,
    };
  });
  const unassignedStops = trip.unassignedStops.map((stop) => {
    const newStopId = createId();
    return resetStop({ ...stop, id: newStopId });
  });
  return {
    ...trip,
    id: newTripId,
    title: `${trip.title}（副本）`,
    days,
    unassignedStops,
    sourceDocuments: trip.sourceDocuments.map((document) => ({
      ...document,
      id: createId(),
    })),
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

async function reconcileMomentAssociations(trip: Trip): Promise<void> {
  const db = await getDatabase();
  const moments = await db.getAllFromIndex("moments", "by-tripId", trip.id);
  if (moments.length === 0) return;
  const dayIds = new Set(trip.days.map((day) => day.id));
  const tx = db.transaction("moments", "readwrite");
  for (const moment of moments) {
    const day = moment.dayId ? trip.days.find((item) => item.id === moment.dayId) : null;
    const dayId = moment.dayId && dayIds.has(moment.dayId) ? moment.dayId : null;
    const stopId =
      day && moment.stopId && day.stops.some((stop) => stop.id === moment.stopId)
        ? moment.stopId
        : null;
    if (dayId === moment.dayId && stopId === moment.stopId) continue;
    await tx.objectStore("moments").put({
      ...moment,
      dayId,
      stopId,
      updatedAt: new Date().toISOString(),
    });
  }
  await tx.done;
}

export const tripRepository = {
  async getById(id: string): Promise<Trip | undefined> {
    const db = await getDatabase();
    return unwrap(await db.get("trips", id));
  },

  async getStoredById(id: string): Promise<StoredTrip | null> {
    const db = await getDatabase();
    const value = await db.get("trips", id);
    if (!value) return null;
    if (isStoredTrip(value)) return value;
    const legacy = value as unknown as Trip;
    return {
      id: legacy.id,
      ownerId: (await userRepository.getOrCreate()).id,
      revision: 1,
      data: legacy,
      createdAt: legacy.createdAt,
      updatedAt: legacy.updatedAt,
    };
  },

  async getRevision(id: string): Promise<number> {
    return (await this.getStoredById(id))?.revision ?? 0;
  },

  async list(): Promise<Trip[]> {
    const db = await getDatabase();
    const values = await db.getAll("trips");
    return values
      .map((value) => unwrap(value))
      .filter((trip): trip is Trip => Boolean(trip));
  },

  async save(
    trip: Trip,
    options: TripSaveOptions = {},
  ): Promise<StoredTrip> {
    validateTrip(trip);
    validateTripForSave(trip);
    return enqueue(trip.id, async () => {
      const user = await userRepository.getOrCreate();
      const db = await getDatabase();
      const tx = db.transaction(["trips", "edit_history"], "readwrite");
      const tripStore = tx.objectStore("trips");
      const raw = await tripStore.get(trip.id);
      const existing = isStoredTrip(raw) ? raw : null;
      const existingRevision = existing?.revision ?? 0;

      if (
        options.expectedRevision !== undefined &&
        options.expectedRevision !== existingRevision
      ) {
        await tx.done.catch(() => undefined);
        throw new RevisionConflictError(existingRevision);
      }

      const timestamp = new Date().toISOString();
      const updatedAt = trip.updatedAt || timestamp;
      const stored: StoredTrip = {
        id: trip.id,
        ownerId: existing?.ownerId ?? user.id,
        revision: existingRevision + 1,
        data: trip,
        createdAt: existing?.createdAt ?? trip.createdAt ?? timestamp,
        updatedAt,
      };
      await tripStore.put(stored);

      const edit: EditHistoryRecord = {
        id: createId(),
        tripId: trip.id,
        revisionBefore: existingRevision,
        revisionAfter: stored.revision,
        actionType: options.actionType ?? "autosave",
        description: options.description ?? "保存行程",
        createdAt: timestamp,
        ...(options.snapshotBefore ? { snapshotBefore: options.snapshotBefore } : {}),
      };
      await tx.objectStore("edit_history").put(edit);
      await tx.done;
      void historyRepository.pruneEdits(trip.id).catch(() => undefined);
      void reconcileMomentAssociations(trip).catch(() => undefined);
      publishDataChange({
        entityType: "trip",
        entityId: trip.id,
        revision: stored.revision,
        action: existing ? "updated" : "created",
      });
      return stored;
    });
  },

  async rename(id: string, title: string): Promise<StoredTrip> {
    const existing = await this.getStoredById(id);
    if (!existing) throw new Error("没有找到这个行程");
    const updated = {
      ...existing.data,
      title: title.trim() || existing.data.title,
      updatedAt: new Date().toISOString(),
    };
    return this.save(updated, {
      expectedRevision: existing.revision,
      actionType: "rename",
      description: "重命名行程",
    });
  },

  async duplicate(id: string): Promise<StoredTrip> {
    const existing = await this.getById(id);
    if (!existing) throw new Error("没有找到这个行程");
    const copy = cloneTrip(existing, new Map());
    return this.save(copy, {
      actionType: "duplicate",
      description: "复制行程",
    });
  },

  async delete(id: string): Promise<void> {
    await enqueue(id, async () => {
      const db = await getDatabase();
      const tx = db.transaction(
        ["trips", "history", "edit_history", "trip_drafts", "app_sessions", "moments"],
        "readwrite",
      );
      await tx.objectStore("trips").delete(id);
      await tx.objectStore("history").delete(id);
      const edits = await tx
        .objectStore("edit_history")
        .index("by-tripId")
        .getAllKeys(id);
      await Promise.all(edits.map((key) => tx.objectStore("edit_history").delete(key)));
      const drafts = await tx
        .objectStore("trip_drafts")
        .index("by-tripId")
        .getAllKeys(id);
      await Promise.all(drafts.map((key) => tx.objectStore("trip_drafts").delete(key)));
      const session = await tx.objectStore("app_sessions").get("current");
      if (session?.activeTripId === id) {
        await tx.objectStore("app_sessions").delete("current");
      }
      const moments = await tx
        .objectStore("moments")
        .index("by-tripId")
        .getAll(id);
      for (const moment of moments) {
        await tx.objectStore("moments").put({
          ...moment,
          tripId: null,
          dayId: null,
          stopId: null,
          updatedAt: new Date().toISOString(),
        });
      }
      await tx.done;
      publishDataChange({
        entityType: "trip",
        entityId: id,
        action: "deleted",
      });
    });
  },

  async search(keyword: string): Promise<Trip[]> {
    const needle = keyword.trim().toLowerCase();
    if (!needle) return this.list();
    return (await this.list()).filter(
      (trip) =>
        trip.title.toLowerCase().includes(needle) ||
        trip.cities.some((city) => city.toLowerCase().includes(needle)) ||
        trip.days.some((day) =>
          day.stops.some((stop) => stop.name.toLowerCase().includes(needle)),
        ),
    );
  },

  async count(): Promise<number> {
    const db = await getDatabase();
    return db.count("trips");
  },
};
