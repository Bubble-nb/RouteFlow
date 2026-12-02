import { describe, expect, it } from "vitest";

import {
  createTripTransfer,
  migrateTrip,
  parseTripTransfer,
  TRIP_SCHEMA_VERSION,
} from "../src/services/tripTransfer";
import type { Stop, Trip } from "../src/types/trip";

function stop(id: string): Stop {
  return {
    id,
    order: 1,
    originalName: "钟楼",
    name: "西安钟楼",
    category: "地标",
    city: "西安",
    address: "西安市中心",
    poiId: "B001",
    coordinates: { longitude: 108.94, latitude: 34.26, coordinateSystem: "GCJ-02" },
    arrivalTime: "09:00",
    departureTime: "09:30",
    stayMinutes: 30,
    transportToNext: "walking",
    required: false,
    optional: false,
    orderLocked: false,
    timeLocked: false,
    status: "pending",
    matchStatus: "confirmed",
    sourceText: "09:00 钟楼",
    sourceDocumentId: "doc-1",
    informationSource: "explicit",
    notes: "提前预约",
  };
}

function trip(): Trip {
  return {
    id: "trip-transfer",
    schemaVersion: TRIP_SCHEMA_VERSION,
    title: "西安 · 一日",
    travelMode: "walking",
    cities: ["西安"],
    startDate: "2026-11-28",
    endDate: "2026-11-28",
    days: [
      {
        id: "day-1",
        dayNumber: 1,
        date: "2026-11-28",
        title: "城墙以内",
        city: "西安",
        defaultTransport: "walking",
        stops: [stop("stop-1"), { ...stop("stop-2"), order: 2, name: "回民街" }],
        segments: [
          {
            id: "segment-1",
            fromStopId: "stop-1",
            toStopId: "stop-2",
            transportMode: "walking",
            distanceMeters: 1200,
            durationSeconds: 900,
            polyline: [
              { longitude: 108.94, latitude: 34.26, coordinateSystem: "GCJ-02" },
              { longitude: 108.945, latitude: 34.262, coordinateSystem: "GCJ-02" },
            ],
            status: "ready",
            calculatedAt: "2026-11-28T01:00:00.000Z",
            errorMessage: null,
          },
        ],
        notes: "",
      },
    ],
    unassignedStops: [{ ...stop("unassigned-1"), city: null }],
    sourceDocuments: [
      {
        id: "doc-1",
        name: "攻略.md",
        type: "markdown",
        extractedText: "钟楼",
        createdAt: "2026-11-28T00:00:00.000Z",
      },
    ],
    createdAt: "2026-11-28T00:00:00.000Z",
    updatedAt: "2026-11-28T01:00:00.000Z",
  };
}

describe("tripTransfer", () => {
  it("exports a versioned envelope and restores it without data loss", () => {
    const source = trip();
    const transfer = createTripTransfer([source], "2026-11-29T00:00:00.000Z");
    const parsed = parseTripTransfer(JSON.stringify(transfer));

    expect(transfer.app).toBe("RouteFlow");
    expect(transfer.schemaVersion).toBe(TRIP_SCHEMA_VERSION);
    expect(transfer.exportedAt).toBe("2026-11-29T00:00:00.000Z");
    expect(parsed.skipped).toBe(0);
    expect(parsed.trips).toEqual([source]);
  });

  it("accepts a bare array backup and future versions are skipped", () => {
    const legacy = {
      id: "legacy",
      title: "旧行程",
      schemaVersion: 0,
      days: [
        {
          id: "legacy-day",
          title: "第一天",
          defaultTransport: "driving",
          stops: [{ name: "钟楼" }],
        },
      ],
    };
    const future = { ...legacy, id: "future", schemaVersion: 99 };
    const parsed = parseTripTransfer(JSON.stringify([legacy, future]));

    expect(parsed.trips).toHaveLength(1);
    expect(parsed.trips[0].id).toBe("legacy");
    expect(parsed.skipped).toBe(1);
  });

  it("migrates older trips and fills fields added later", () => {
    const migrated = migrateTrip({
      id: "legacy",
      title: "旧行程",
      schemaVersion: 0,
      cities: ["西安"],
      days: [
        {
          id: "legacy-day",
          title: "第一天",
          defaultTransport: "driving",
          stops: [{ name: "钟楼" }],
        },
      ],
    });

    expect(migrated).not.toBeNull();
    if (!migrated) return;
    const day = migrated.days[0];
    const legacyStop = day.stops[0];

    expect(migrated.schemaVersion).toBe(TRIP_SCHEMA_VERSION);
    expect(migrated.travelMode).toBe("driving");
    expect(migrated.createdAt).toBeTruthy();
    expect(day.date).toBeNull();
    expect(day.segments).toEqual([]);
    expect(legacyStop.id).toBe("legacy-day-stop-1");
    expect(legacyStop.order).toBe(1);
    expect(legacyStop.status).toBe("pending");
    expect(legacyStop.matchStatus).toBe("unmatched");
    expect(legacyStop.transportToNext).toBe("unknown");
  });

  it("rejects a future schema for an individual trip", () => {
    expect(
      migrateTrip({
        id: "future",
        schemaVersion: TRIP_SCHEMA_VERSION + 1,
        days: [],
      }),
    ).toBeNull();
  });

  it("rejects files without a usable trips array", () => {
    expect(() => parseTripTransfer("{")).toThrow();
    expect(() => parseTripTransfer(JSON.stringify({ trips: [] }))).toThrow();
    expect(() => parseTripTransfer(JSON.stringify({ nope: true }))).toThrow();
  });
});
