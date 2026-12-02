import { describe, expect, it } from "vitest";

import { tripToMarkdown } from "../src/features/export/tripMarkdown";
import type { Stop, Trip, TripDay } from "../src/types/trip";

function stop(): Stop {
  return {
    id: "s1",
    order: 1,
    originalName: "钟楼",
    name: "西安钟楼",
    category: null,
    city: "西安",
    address: "西安市中心",
    poiId: null,
    coordinates: null,
    arrivalTime: "09:00",
    departureTime: null,
    stayMinutes: 30,
    transportToNext: "walking",
    required: false,
    optional: false,
    orderLocked: false,
    timeLocked: false,
    status: "pending",
    matchStatus: "confirmed",
    sourceText: null,
    sourceDocumentId: null,
    informationSource: "user_confirmed",
    notes: "提前预约",
  };
}

function trip(): Trip {
  const day: TripDay = {
    id: "d1",
    dayNumber: 1,
    date: "2026-11-28",
    title: "城墙以内",
    city: "西安",
    defaultTransport: "walking",
    stops: [stop()],
    segments: [],
    notes: "",
  };
  return {
    id: "t1",
    schemaVersion: 1,
    title: "西安 · 三日",
    cities: ["西安"],
    startDate: "2026-11-28",
    endDate: "2026-11-28",
    days: [day],
    unassignedStops: [],
    sourceDocuments: [],
    createdAt: "",
    updatedAt: "",
  };
}

describe("tripToMarkdown", () => {
  it("exports title, day, stop details and notes", () => {
    const markdown = tripToMarkdown(trip());

    expect(markdown).toContain("# 西安 · 三日");
    expect(markdown).toContain("## Day 1 · 城墙以内");
    expect(markdown).toContain("1. **西安钟楼** — 09:00 · 停留 30 分钟 · 步行");
    expect(markdown).toContain("提前预约");
  });
});
