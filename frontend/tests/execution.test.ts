import { describe, expect, it } from "vitest";

import {
  executionProgress,
  nextActionStop,
  resolveActionStop,
  withStopStatus,
} from "../src/features/execution/state";
import type { Stop } from "../src/types/trip";

function stop(id: string, status: Stop["status"]): Stop {
  return {
    id,
    order: 1,
    originalName: id,
    name: id,
    category: null,
    city: null,
    address: null,
    poiId: null,
    coordinates: null,
    arrivalTime: null,
    departureTime: null,
    stayMinutes: null,
    transportToNext: "walking",
    required: false,
    optional: false,
    orderLocked: false,
    timeLocked: false,
    status,
    matchStatus: "confirmed",
    sourceText: null,
    sourceDocumentId: null,
    informationSource: "user_confirmed",
    notes: "",
  };
}

describe("execution state", () => {
  it("counts visited, skipped and remaining", () => {
    expect(
      executionProgress([
        stop("a", "visited"),
        stop("b", "skipped"),
        stop("c", "pending"),
      ]),
    ).toEqual({ total: 3, visited: 1, skipped: 1, remaining: 1 });
  });

  it("chooses the next actionable stop after the current one", () => {
    const stops = [stop("a", "visited"), stop("b", "pending"), stop("c", "pending")];
    expect(nextActionStop(stops, "a")?.id).toBe("b");
    expect(nextActionStop(stops, "c")?.id).toBe("b");
  });

  it("restores a stored actionable target and ignores completed ones", () => {
    const stops = [stop("a", "visited"), stop("b", "pending")];
    expect(resolveActionStop(stops, "a")?.id).toBe("b");
    expect(resolveActionStop(stops, "b")?.id).toBe("b");
  });

  it("updates only one stop status", () => {
    const stops = [stop("a", "pending"), stop("b", "pending")];
    const updated = withStopStatus(stops, "a", "en_route");
    expect(updated[0].status).toBe("en_route");
    expect(updated[1].status).toBe("pending");
  });
});
