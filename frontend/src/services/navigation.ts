import type { Coordinates, TransportMode } from "../types/trip";

export interface NavigationTarget {
  name: string;
  longitude: number;
  latitude: number;
  poiId?: string;
  mode: TransportMode;
}

export interface NavigationOrigin {
  coordinates: Coordinates;
  name?: string;
}

export interface NavigationOptions {
  /** Mobile may use AMap's current location by leaving `from` empty. */
  origin?: NavigationOrigin | null;
  /** callnative=1 only attempts to open the App; it is not an install check. */
  native?: boolean;
  /** Desktop/unsupported terminals must send an explicit origin. */
  requireOrigin?: boolean;
}

const MODE_MAP: Record<Exclude<TransportMode, "unknown">, string> = {
  walking: "walk",
  driving: "car",
  cycling: "ride",
  transit: "bus",
};

function number(value: number, label: string, min: number, max: number) {
  if (!Number.isFinite(value)) throw new Error("地点坐标无效");
  if (value < min || value > max) throw new Error(`${label}超出范围`);
  return value;
}

function point(
  longitude: number,
  latitude: number,
  name?: string,
): string {
  number(longitude, "经度", -180, 180);
  number(latitude, "纬度", -90, 90);
  // Commas separate URI fields; drop a name that would alter that contract.
  const safeName = name && !/[,，\r\n]/.test(name) ? name : undefined;
  return [longitude.toFixed(6), latitude.toFixed(6), safeName]
    .filter((value) => value !== undefined)
    .join(",");
}

/**
 * Official AMap HTTPS URI for one destination.
 *
 * 11 §6 deliberately omits the unverified `coordinate` query parameter. All
 * RouteFlow coordinates are already GCJ-02. The app does not read AMap's
 * native location, heading or account session.
 */
export function buildAmapNavigationUrl(
  target: NavigationTarget,
  options: NavigationOptions = {},
): string {
  if (target.mode === "unknown") {
    throw new Error("请先选择交通方式");
  }
  if (options.requireOrigin && !options.origin) {
    throw new Error("请先选择起点");
  }

  const params = new URLSearchParams();
  params.set(
    "from",
    options.origin
      ? point(
          options.origin.coordinates.longitude,
          options.origin.coordinates.latitude,
          options.origin.name,
        )
      : "",
  );
  params.set("to", point(target.longitude, target.latitude, target.name));
  params.set("mode", MODE_MAP[target.mode]);
  params.set("src", "RouteFlow");
  params.set("callnative", options.native === false ? "0" : "1");
  return `https://uri.amap.com/navigation?${params.toString()}`;
}
