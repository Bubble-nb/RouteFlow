import { wgs84ToGcj02, type LngLat } from "../features/journey/services/geo";

export interface GcjPosition {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
}

/**
 * Wi-Fi / IP geolocation on a laptop can be tens of metres out. Watch for a
 * few seconds and keep the fix with the smallest reported accuracy instead of
 * accepting the first, often coarse, result. Phones with GPS usually settle
 * within a couple of seconds.
 */
export function getBestPosition(maxWaitMs = 6000): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("当前浏览器不支持定位。"));
      return;
    }
    let best: GeolocationPosition | null = null;
    let settled = false;
    let watchId = 0;

    const cleanup = () => {
      window.clearTimeout(timer);
      window.clearTimeout(hardTimeout);
      if (watchId) navigator.geolocation.clearWatch(watchId);
    };
    const finish = (position: GeolocationPosition) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(position);
    };
    const fail = (error: GeolocationPositionError) => {
      if (best) {
        finish(best);
        return;
      }
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    const timer = window.setTimeout(() => {
      if (best) finish(best);
    }, maxWaitMs);
    const hardTimeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      const error = new Error("定位超时，请靠近窗边或打开系统定位后重试。");
      (error as Error & { code?: number }).code = 3;
      reject(error);
    }, 16000);

    try {
      watchId = navigator.geolocation.watchPosition(
        (position) => {
          if (!best || position.coords.accuracy < best.coords.accuracy) {
            best = position;
          }
          // A precise fix is worth stopping for; otherwise keep improving
          // until the short listening window closes.
          if (position.coords.accuracy <= 25) finish(position);
        },
        fail,
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
      );
    } catch (error) {
      settled = true;
      cleanup();
      reject(error);
    }
  });
}

/**
 * A single fix for foreground capture flows. Unlike getBestPosition it settles
 * on the first available fix, so “记录此刻” never waits for a GPS refinement
 * window that can stall behind an existing journey watch.
 */
export function getFirstPosition(timeoutMs = 12000): Promise<GeolocationPosition> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      reject(new Error("当前浏览器不支持定位。"));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      resolve,
      reject,
      {
        enableHighAccuracy: true,
        timeout: timeoutMs,
        maximumAge: 30000,
      },
    );
  });
}

/** Browser coordinates are WGS84; every AMap surface is GCJ-02. */
export function browserPositionToGcj(position: GeolocationPosition): GcjPosition {
  const display = wgs84ToGcj02({
    longitude: position.coords.longitude,
    latitude: position.coords.latitude,
  });
  return {
    ...display,
    accuracyMeters: Number.isFinite(position.coords.accuracy)
      ? position.coords.accuracy
      : 0,
  };
}

/** Convert a stored WGS84 point for an AMap request/marker. */
export function wgs84PointToGcj(point: LngLat): LngLat {
  return wgs84ToGcj02(point);
}
