import { useEffect, useRef, useState } from "react";

import { api, ApiError } from "../../services/api";
import type { RouteSegment, Trip } from "../../types/trip";
import { buildDaySegments } from "./daySegments";

/** Friendly, translatable copy instead of raw AMap codes and vendor text. */
function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "ROUTE_NOT_FOUND":
        return "这段路暂时没有找到合适路线，换个出行方式或地点试试。";
      case "AMAP_RATE_LIMITED":
      case "AMAP_QUOTA_EXCEEDED":
        return "路线服务有点忙，稍后再试。";
      case "AMAP_TIMEOUT":
      case "AMAP_UNREACHABLE":
      case "AMAP_UPSTREAM_ERROR":
      case "NETWORK_ERROR":
        return "路线暂时没算出来，稍后再试。";
      case "AMAP_KEY_MISSING":
      case "AMAP_KEY_INVALID":
      case "AMAP_PERMISSION_DENIED":
        return "路线服务暂时不可用。";
      default:
        return "路线暂时没算出来，稍后再试。";
    }
  }
  return "路线暂时没算出来，稍后再试。";
}

interface DayRoutesState {
  segments: RouteSegment[];
  loading: boolean;
  error: string | null;
  reload: () => void;
}

export function useDayRoutes(
  trip: Trip | null,
  dayIndex: number,
  onSegmentsChange?: (segments: RouteSegment[]) => void,
): DayRoutesState {
  const [segments, setSegments] = useState<RouteSegment[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retryIdsRef = useRef<Set<string>>(new Set());
  const segmentsRef = useRef<RouteSegment[]>([]);
  segmentsRef.current = segments;

  useEffect(() => {
    if (!trip) return;
    const day = trip.days[dayIndex];
    if (!day) return;

    const retryIds = retryIdsRef.current;
    retryIdsRef.current = new Set();
    const { segments: initialSegments, pending } = buildDaySegments(day, retryIds);
    setSegments(initialSegments);

    if (pending.length === 0) {
      setLoading(false);
      setError(
        initialSegments.find((segment) => segment.status === "failed")
          ?.errorMessage ?? null,
      );
      if (JSON.stringify(day.segments) !== JSON.stringify(initialSegments)) {
        onSegmentsChange?.(initialSegments);
      }
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    const results = [...initialSegments];

    void (async () => {
      for (const index of pending) {
        const base = results[index];
        const from = day.stops[index];
        const to = day.stops[index + 1];
        if (!from || !to) continue;

        if (!from.coordinates || !to.coordinates) {
          results[index] = {
            ...base,
            status: "failed",
            calculatedAt: new Date().toISOString(),
            errorMessage: "有地点还没有匹配，暂时无法规划路线。",
          };
          if (!cancelled) setSegments([...results]);
          continue;
        }

        try {
          const route = await api.planSegment({
            origin: {
              longitude: from.coordinates.longitude,
              latitude: from.coordinates.latitude,
            },
            destination: {
              longitude: to.coordinates.longitude,
              latitude: to.coordinates.latitude,
            },
            mode: base.transportMode,
            city: day.city ?? trip.cities[0],
          });
          results[index] = {
            ...base,
            distanceMeters: route.distanceMeters,
            durationSeconds: route.durationSeconds,
            polyline: route.polyline.map((point) => ({
              longitude: point.longitude,
              latitude: point.latitude,
              coordinateSystem: "GCJ-02" as const,
            })),
            status: "ready",
            calculatedAt: route.calculatedAt ?? new Date().toISOString(),
            errorMessage: null,
            transitSegments: route.transitSegments ?? null,
          };
        } catch (caught) {
          results[index] = {
            ...base,
            status: "failed",
            calculatedAt: new Date().toISOString(),
            errorMessage: errorMessage(caught),
          };
        }
        if (!cancelled) setSegments([...results]);
      }

      if (!cancelled) {
        setLoading(false);
        const failed = results.find((segment) => segment.status === "failed");
        setError(failed?.errorMessage ?? null);
        onSegmentsChange?.(results);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [trip, dayIndex, attempt, onSegmentsChange]);

  return {
    segments,
    loading,
    error,
    reload: () => {
      retryIdsRef.current = new Set(
        segmentsRef.current
          .filter((segment) => segment.status === "failed")
          .map((segment) => segment.id),
      );
      setAttempt((value) => value + 1);
    },
  };
}
