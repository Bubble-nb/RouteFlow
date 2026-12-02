import { describe, expect, it } from "vitest";

import { buildAmapNavigationUrl } from "../src/services/navigation";

describe("buildAmapNavigationUrl", () => {
  it("maps transport modes to AMap mode values", () => {
    const base = {
      name: "钟楼",
      longitude: 108.942344,
      latitude: 34.261004,
    };

    expect(
      new URL(buildAmapNavigationUrl({ ...base, mode: "walking" })).searchParams.get("mode"),
    ).toBe("walk");
    expect(
      new URL(buildAmapNavigationUrl({ ...base, mode: "cycling" })).searchParams.get("mode"),
    ).toBe("ride");
    expect(
      new URL(buildAmapNavigationUrl({ ...base, mode: "driving" })).searchParams.get("mode"),
    ).toBe("car");
    expect(
      new URL(buildAmapNavigationUrl({ ...base, mode: "transit" })).searchParams.get("mode"),
    ).toBe("bus");
  });

  it("uses the verified official parameters and omits coordinate", () => {
    const url = new URL(
      buildAmapNavigationUrl({
        name: "大雁塔",
        longitude: 108.964083,
        latitude: 34.218577,
        mode: "walking",
      }),
    );

    expect(url.origin).toBe("https://uri.amap.com");
    expect(url.pathname).toBe("/navigation");
    expect(url.searchParams.get("coordinate")).toBeNull();
    expect(url.searchParams.get("from")).toBe("");
    expect(url.searchParams.get("callnative")).toBe("1");
    expect(url.searchParams.get("src")).toBe("RouteFlow");
    expect(url.searchParams.get("to")).toBe("108.964083,34.218577,大雁塔");
  });

  it("supports explicit origin, H5 mode, and safe name handling", () => {
    const url = new URL(
      buildAmapNavigationUrl(
        {
          name: "钟楼,北门",
          longitude: 108.942344,
          latitude: 34.261004,
          mode: "cycling",
        },
        {
          native: false,
          origin: {
            coordinates: {
              longitude: 108.95,
              latitude: 34.26,
              coordinateSystem: "GCJ-02",
            },
            name: "当前位置",
          },
        },
      ),
    );

    expect(url.searchParams.get("callnative")).toBe("0");
    expect(url.searchParams.get("from")).toBe("108.950000,34.260000,当前位置");
    // A comma in the name is omitted instead of changing URI fields.
    expect(url.searchParams.get("to")).toBe("108.942344,34.261004");
  });

  it("requires an origin when the caller declares a desktop terminal", () => {
    expect(() =>
      buildAmapNavigationUrl(
        {
          name: "钟楼",
          longitude: 108.942344,
          latitude: 34.261004,
          mode: "walking",
        },
        { requireOrigin: true },
      ),
    ).toThrow("请先选择起点");
  });

  it("rejects an unknown mode", () => {
    expect(() =>
      buildAmapNavigationUrl({
        name: "钟楼",
        longitude: 108.942344,
        latitude: 34.261004,
        mode: "unknown",
      }),
    ).toThrow("请先选择交通方式");
  });

  it("rejects invalid coordinates", () => {
    expect(() =>
      buildAmapNavigationUrl({
        name: "钟楼",
        longitude: Number.NaN,
        latitude: 34.261004,
        mode: "walking",
      }),
    ).toThrow("地点坐标无效");
  });
});
