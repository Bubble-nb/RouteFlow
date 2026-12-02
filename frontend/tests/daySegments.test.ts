import { describe, expect, it } from "vitest";

import {
  buildDaySegments,
  invalidateSegments,
} from "../src/features/trips/daySegments";
import type { RouteSegment, Stop, TripDay } from "../src/types/trip";

function stop(id: string, transportToNext: Stop["transportToNext"] = "walking"): Stop {
  return {
    id,
    order: 1,
    originalName: id,
    name: id,
    category: null,
    city: "西安",
    address: null,
    poiId: null,
    coordinates: { longitude: 108.94, latitude: 34.26, coordinateSystem: "GCJ-02" },
    arrivalTime: null,
    departureTime: null,
    stayMinutes: null,
    transportToNext,
    required: false,
    optional: false,
    orderLocked: false,
    timeLocked: false,
    status: "pending",
    matchStatus: "confirmed",
    sourceText: null,
    sourceDocumentId: null,
    informationSource: "explicit",
    notes: "",
  };
}

function segment(
  id: string,
  from: string,
  to: string,
  status: RouteSegment["status"] = "ready",
): RouteSegment {
  return {
    id,
    fromStopId: from,
    toStopId: to,
    transportMode: "walking",
    distanceMeters: status === "ready" ? 100 : null,
    durationSeconds: status === "ready" ? 80 : null,
    polyline:
      status === "ready"
        ? [
            { longitude: 108.94, latitude: 34.26, coordinateSystem: "GCJ-02" },
            { longitude: 108.95, latitude: 34.27, coordinateSystem: "GCJ-02" },
          ]
        : [],
    status,
    calculatedAt: status === "ready" ? "2026-11-29T00:00:00.000Z" : null,
    errorMessage: status === "failed" ? "route failed" : null,
  };
}

function day(stops: Stop[], segments: RouteSegment[] = []): TripDay {
  return {
    id: "day-1",
    dayNumber: 1,
    date: "2026-11-29",
    title: "第一天",
    city: "西安",
    defaultTransport: "walking",
    stops,
    segments,
    notes: "",
  };
}

describe("buildDaySegments", () => {
  it("creates one pending leg per adjacent pair", () => {
    const result = buildDaySegments(day([stop("a"), stop("b"), stop("c")]));

    expect(result.segments).toHaveLength(2);
    expect(result.pending).toEqual([0, 1]);
    expect(result.segments.every((item) => item.status === "loading")).toBe(true);
  });

  it("only reroutes new adjacent pairs after a reorder", () => {
    const a = stop("a");
    const b = stop("b");
    const c = stop("c");
    const d = stop("d");
    const cached = [
      segment("ab", "a", "b"),
      segment("bc", "b", "c"),
      segment("cd", "c", "d"),
    ];
    const result = buildDaySegments(day([b, a, c, d], cached));

    expect(result.segments.map((item) => item.id)).toEqual([
      "segment-b-a",
      "segment-a-c",
      "cd",
    ]);
    expect(result.segments[2]).toBe(cached[2]);
    expect(result.pending).toEqual([0, 1]);
  });

  it("reuses existing legs when appending a stop", () => {
    const cached = [segment("ab", "a", "b"), segment("bc", "b", "c")];
    const result = buildDaySegments(
      day([stop("a"), stop("b"), stop("c"), stop("d")], cached),
    );

    expect(result.segments.slice(0, 2)).toEqual(cached);
    expect(result.pending).toEqual([2]);
    expect(result.segments[2].fromStopId).toBe("c");
    expect(result.segments[2].toStopId).toBe("d");
  });

  it("invalidates a leg when its outgoing transport mode changes", () => {
    const a = stop("a");
    const b = stop("b");
    const cached = [segment("ab", "a", "b")];
    const driving = [{ ...a, transportToNext: "driving" as const }, b];

    const result = buildDaySegments(day(driving, cached));

    expect(result.pending).toEqual([0]);
    expect(result.segments[0].transportMode).toBe("driving");
    expect(result.segments[0].distanceMeters).toBeNull();
  });

  it("keeps failed legs cached until explicitly retried", () => {
    const cached = [segment("ab", "a", "b", "failed")];
    const dayData = day([stop("a"), stop("b")], cached);

    const normal = buildDaySegments(dayData);
    expect(normal.pending).toEqual([]);
    expect(normal.segments[0].status).toBe("failed");

    const retried = buildDaySegments(dayData, new Set(["ab"]));
    expect(retried.pending).toEqual([0]);
    expect(retried.segments[0].status).toBe("loading");
    expect(retried.segments[0].errorMessage).toBeNull();
  });

  it("drops legs that touch an invalidated stop", () => {
    const cached = [
      segment("ab", "a", "b"),
      segment("bc", "b", "c"),
      segment("cd", "c", "d"),
    ];

    expect(invalidateSegments(cached, new Set(["b"])).map((item) => item.id)).toEqual([
      "cd",
    ]);
  });
});
