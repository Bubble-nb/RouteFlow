import { describe, expect, it } from "vitest";

import { reflowArrivalTimes } from "../src/lib/schedule";
import type { Stop } from "../src/types/trip";

function stop(id: string, arrivalTime: string | null, extra: Partial<Stop> = {}): Stop {
  return {
    id,
    order: 1,
    originalName: id,
    name: id,
    category: null,
    city: "西安",
    address: null,
    poiId: null,
    coordinates: null,
    arrivalTime,
    departureTime: null,
    stayMinutes: 60,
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
    notes: "",
    ...extra,
  };
}

describe("reflowArrivalTimes", () => {
  it("assigns the original chronological slots to the new order", () => {
    const reordered = [
      stop("huimin", "09:40"),
      stop("wall", "11:00"),
      stop("bell", "09:00"),
    ];

    expect(reflowArrivalTimes(reordered).map((item) => item.arrivalTime)).toEqual([
      "09:00",
      "09:40",
      "11:00",
    ]);
  });

  it("keeps missing times missing and does not consume a slot for them", () => {
    const reordered = [stop("a", null), stop("b", "13:00"), stop("c", "09:00")];

    expect(reflowArrivalTimes(reordered).map((item) => item.arrivalTime)).toEqual([
      null,
      "09:00",
      "13:00",
    ]);
  });

  it("leaves a locked schedule alone", () => {
    const reordered = [
      stop("a", "09:00", { timeLocked: true }),
      stop("b", "10:00"),
      stop("c", "08:00"),
    ];

    expect(reflowArrivalTimes(reordered).map((item) => item.arrivalTime)).toEqual([
      "09:00",
      "10:00",
      "08:00",
    ]);
  });
});
