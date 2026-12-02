import { describe, expect, it } from "vitest";

import { friendlyImportWarnings } from "../src/features/import/warnings";

describe("friendlyImportWarnings", () => {
  it("rewrites AI schema language as actionable copy", () => {
    expect(
      friendlyImportWarnings([
        "未提供日期信息，日期字段为 null",
        "未提供到达时间、停留时间和交通方式",
        "城市“长春”为根据地点推断（inferred）",
      ]),
    ).toEqual([
      "原文没有写日期，已先填入一个日期，可在上方调整。",
      "原文没有写到达时间、停留时间或交通方式，生成后可在编辑页补充。",
      "城市「长春」是根据地点推测的，可在上方修改。",
    ]);
  });

  it("removes duplicate notices and technical parentheses", () => {
    expect(
      friendlyImportWarnings([
        "未提供日期信息，日期字段为 null",
        "未提供日期信息，日期字段为 null",
        "第 1 天「钟楼」的停留时间存在冲突（inferred）",
      ]),
    ).toEqual([
      "原文没有写日期，已先填入一个日期，可在上方调整。",
      "第 1 天「钟楼」的停留时间存在冲突",
    ]);
  });
});
