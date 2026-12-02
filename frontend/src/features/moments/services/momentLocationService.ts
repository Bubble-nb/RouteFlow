import type { MomentLocation } from "../../../database/types";
import { getFirstPosition } from "../../../lib/geolocation";
import { MomentError } from "../errors";

export interface OneShotLocationResult {
  longitude: number;
  latitude: number;
  accuracyMeters: number;
  capturedAt: string;
  coordinateSystem: "WGS84";
}

export async function getCurrentLocationOnce(): Promise<OneShotLocationResult> {
  if (typeof window === "undefined" || !window.isSecureContext) {
    throw new MomentError(
      "MOMENT_LOCATION_UNAVAILABLE",
      "定位需要 HTTPS 或 localhost；当前环境不能使用浏览器定位。",
    );
  }
  if (!navigator.geolocation) {
    throw new MomentError(
      "MOMENT_LOCATION_UNAVAILABLE",
      "当前浏览器不支持定位。",
    );
  }
  try {
    const position = await getFirstPosition();
    return {
      longitude: position.coords.longitude,
      latitude: position.coords.latitude,
      accuracyMeters: Number.isFinite(position.coords.accuracy)
        ? position.coords.accuracy
        : 0,
      capturedAt: new Date().toISOString(),
      coordinateSystem: "WGS84",
    };
  } catch (error) {
    const browserCode = (error as { code?: number } | null)?.code;
    const code =
      browserCode === 1
        ? "MOMENT_LOCATION_PERMISSION_DENIED"
        : browserCode === 3
          ? "MOMENT_LOCATION_TIMEOUT"
          : "MOMENT_LOCATION_UNAVAILABLE";
    throw new MomentError(
      code,
      code === "MOMENT_LOCATION_PERMISSION_DENIED"
        ? "没有获得定位权限；不添加地点也可以保存记录。"
        : "暂时拿不到当前位置；不添加地点也可以保存记录。",
    );
  }
}

export function locationFromBrowser(
  result: OneShotLocationResult,
): MomentLocation {
  return {
    longitude: result.longitude,
    latitude: result.latitude,
    coordinateSystem: "WGS84",
    source: "browser_geolocation",
    accuracyMeters: result.accuracyMeters,
    capturedAt: result.capturedAt,
    placeName: null,
    address: null,
  };
}
