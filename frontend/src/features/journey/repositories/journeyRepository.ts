import { getDatabase } from "../../../database/database";
import type {
  Folder,
  Journey,
  JourneyCheckpoint,
  JourneyStatus,
  TrackPoint,
  TrackSegment,
} from "../../../database/types";
import { createId } from "../../../lib/id";
import { userRepository } from "../../../repositories/userRepository";
import { folderRepository } from "../../collections/repositories/folderRepository";

function now(): string {
  return new Date().toISOString();
}

async function ensureDefaultFolder(ownerId: string): Promise<Folder> {
  void ownerId;
  return folderRepository.resolveDefault("JOURNEY_COLLECTION");
}

export const journeyRepository = {
  async getActive(): Promise<Journey | null> {
    const db = await getDatabase();
    const all = await db.getAll("journeys");
    return (
      all
        .filter((journey) =>
          ["recording", "paused", "interrupted"].includes(journey.status),
        )
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0] ?? null
    );
  },

  async list(): Promise<Journey[]> {
    const db = await getDatabase();
    const all = await db.getAll("journeys");
    return all
      .filter((journey) => journey.status !== "deleted")
      .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  },

  async getById(id: string): Promise<Journey | null> {
    const db = await getDatabase();
    return (await db.get("journeys", id)) ?? null;
  },

  async start(input: {
    title?: string;
    tripId?: string | null;
    initialPoint: TrackPoint;
  }): Promise<Journey> {
    const user = await userRepository.getOrCreate();
    const folder = await ensureDefaultFolder(user.id);
    const db = await getDatabase();
    const active = await this.getActive();
    if (active) throw new Error("JOURNEY_ACTIVE_EXISTS");
    const timestamp = now();
    const journey: Journey = {
      id: createId(),
      ownerId: user.id,
      schemaVersion: 1,
      revision: 1,
      title: input.title?.trim() || "循游旅程",
      tripId: input.tripId ?? null,
      folderId: folder.id,
      status: "recording",
      startedAt: timestamp,
      endedAt: null,
      endReason: null,
      timezoneId: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
      updatedAt: timestamp,
      deletedAt: null,
    };
    const segment: TrackSegment = {
      id: input.initialPoint.segmentId,
      journeyId: journey.id,
      order: 1,
      startedAt: timestamp,
      endedAt: null,
      startReason: "start",
    };
    const point: TrackPoint = { ...input.initialPoint, journeyId: journey.id };
    const checkpoint: JourneyCheckpoint = {
      journeyId: journey.id,
      lastCommittedSeq: point.seq,
      lastAcceptedAt: point.observedAt,
      activeSegmentId: segment.id,
      sessionId: point.sessionId,
      lastWrittenAt: timestamp,
    };
    const tx = db.transaction(
      ["journeys", "track_points", "track_segments", "journey_checkpoints"],
      "readwrite",
    );
    await tx.objectStore("journeys").put(journey);
    await tx.objectStore("track_segments").put(segment);
    await tx.objectStore("track_points").put(point);
    await tx.objectStore("journey_checkpoints").put(checkpoint);
    await tx.done;
    return journey;
  },

  async updateStatus(
    journey: Journey,
    status: JourneyStatus,
    patch: Partial<Pick<Journey, "endedAt" | "endReason">> = {},
  ): Promise<Journey> {
    const next: Journey = {
      ...journey,
      ...patch,
      status,
      revision: journey.revision + 1,
      updatedAt: now(),
    };
    const db = await getDatabase();
    const tx = db.transaction("journeys", "readwrite");
    await tx.objectStore("journeys").put(next);
    await tx.done;
    return next;
  },

  async appendPoint(journey: Journey, point: TrackPoint): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction(
      ["track_points", "journey_checkpoints"],
      "readwrite",
    );
    await tx.objectStore("track_points").put({ ...point, journeyId: journey.id });
    await tx.objectStore("journey_checkpoints").put({
      journeyId: journey.id,
      lastCommittedSeq: point.seq,
      lastAcceptedAt: point.observedAt,
      activeSegmentId: point.segmentId,
      sessionId: point.sessionId,
      lastWrittenAt: now(),
    });
    await tx.done;
  },

  async listPoints(journeyId: string): Promise<TrackPoint[]> {
    const db = await getDatabase();
    const points = await db.getAllFromIndex(
      "track_points",
      "by-journeyId",
      journeyId,
    );
    return points.sort((a, b) => a.seq - b.seq);
  },

  async startSegment(
    journey: Journey,
    reason: TrackSegment["startReason"],
  ): Promise<TrackSegment> {
    const db = await getDatabase();
    const all = await db.getAll("track_segments");
    const existing = all.filter((segment) => segment.journeyId === journey.id);
    const segment: TrackSegment = {
      id: createId(),
      journeyId: journey.id,
      order: existing.length + 1,
      startedAt: now(),
      endedAt: null,
      startReason: reason,
    };
    const tx = db.transaction("track_segments", "readwrite");
    await tx.objectStore("track_segments").put(segment);
    await tx.done;
    return segment;
  },

  async deleteJourney(id: string): Promise<void> {
    const db = await getDatabase();
    const journey = await db.get("journeys", id);
    if (!journey) return;
    const tx = db.transaction("journeys", "readwrite");
    await tx.objectStore("journeys").put({
      ...journey,
      status: "deleted",
      deletedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    await tx.done;
  },

  async linkMoment(journeyId: string, momentId: string, relation: "during-journey" | "manual" = "during-journey"): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction("journey_moments", "readwrite");
    const existing = await tx
      .objectStore("journey_moments")
      .index("by-journey-moment")
      .get([journeyId, momentId]);
    if (!existing) {
      await tx.objectStore("journey_moments").put({
        id: createId(),
        journeyId,
        momentId,
        linkedAt: now(),
        relation,
      });
    }
    await tx.done;
  },

  async listMomentIds(journeyId: string): Promise<string[]> {
    const db = await getDatabase();
    const links = await db.getAllFromIndex(
      "journey_moments",
      "by-journeyId",
      journeyId,
    );
    return links.map((link) => link.momentId);
  },

  async end(journey: Journey, reason: Journey["endReason"]): Promise<Journey> {
    const timestamp = now();
    const next = await this.updateStatus(journey, "ended", {
      endedAt: timestamp,
      endReason: reason ?? "manual",
    });
    const db = await getDatabase();
    const segments = await db.getAll("track_segments");
    const tx = db.transaction("track_segments", "readwrite");
    await Promise.all(
      segments
        .filter((segment) => segment.journeyId === journey.id && segment.endedAt === null)
        .map((segment) =>
          tx.objectStore("track_segments").put({ ...segment, endedAt: timestamp }),
        ),
    );
    await tx.done;
    return next;
  },
};
