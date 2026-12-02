import { describe, expect, it } from "vitest";

import { choosePoiMatch, normalizePoiName } from "../src/lib/poiMatch";
import type { PoiCandidate } from "../src/types/api";

function candidate(poiId: string, name: string, city = "西安"): PoiCandidate {
  return {
    poiId,
    name,
    city,
    address: `${city}市`,
    longitude: 108.94,
    latitude: 34.26,
    category: "风景名胜",
  };
}

describe("POI matching", () => {
  it("normalizes punctuation and spacing", () => {
    expect(normalizePoiName("西安 · 钟楼（钟楼）")).toBe("西安钟楼钟楼");
  });

  it("auto-recommends a unique exact match", () => {
    const decision = choosePoiMatch("钟楼", "西安", [
      candidate("1", "钟楼"),
      candidate("2", "西安城墙"),
    ]);

    expect(decision.state).toBe("matched");
    expect(decision.recommended?.poiId).toBe("1");
  });

  it("requires a choice when several exact candidates exist", () => {
    const decision = choosePoiMatch("钟楼", "西安", [
      candidate("1", "钟楼"),
      candidate("2", "钟楼"),
    ]);

    expect(decision.state).toBe("ambiguous");
    expect(decision.recommended?.poiId).toBe("1");
  });

  it("returns unmatched when there is no candidate", () => {
    expect(choosePoiMatch("不存在的地方", "西安", []).state).toBe("unmatched");
  });

  it("treats non-exact candidates as needing confirmation", () => {
    const decision = choosePoiMatch("钟楼", "西安", [
      candidate("1", "西安钟楼"),
      candidate("2", "钟楼广场"),
    ]);

    expect(decision.state).toBe("ambiguous");
    expect(decision.ranked.length).toBe(2);
  });
});
