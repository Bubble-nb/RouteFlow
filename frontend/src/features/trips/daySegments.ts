import type { RouteSegment, Stop, TransportMode, TripDay } from "../../types/trip";

export interface DaySegmentsResult {
  /** One slot per adjacent stop pair, including cached and loading legs. */
  segments: RouteSegment[];
  /** Positions in `segments` that must be routed again. */
  pending: number[];
}

export function routeMode(stop: Stop): TransportMode {
  return stop.transportToNext === "unknown" ? "walking" : stop.transportToNext;
}

function isReusable(segment: RouteSegment): boolean {
  return segment.status === "ready" || segment.status === "failed";
}

/**
 * Reconcile a day's cached legs with its current stop order.
 *
 * Cache entries are matched by endpoints + transport mode, so moving one stop
 * only creates the new adjacent pairs; untouched legs keep their road data.
 */
export function buildDaySegments(
  day: TripDay,
  retryIds: ReadonlySet<string> = new Set(),
): DaySegmentsResult {
  const segments: RouteSegment[] = [];
  const pending: number[] = [];
  const usedIds = new Set<string>();

  const nextId = (from: Stop, to: Stop): string => {
    const base = `segment-${from.id}-${to.id}`;
    let id = base;
    let suffix = 1;
    while (usedIds.has(id)) {
      suffix += 1;
      id = `${base}-${suffix}`;
    }
    usedIds.add(id);
    return id;
  };

  for (let index = 0; index < Math.max(0, day.stops.length - 1); index += 1) {
    const from = day.stops[index];
    const to = day.stops[index + 1];
    const mode = routeMode(from);
    const cached = day.segments.find(
      (segment) =>
        segment.fromStopId === from.id &&
        segment.toStopId === to.id &&
        segment.transportMode === mode &&
        isReusable(segment),
    );
    const reusable = cached && (cached.status === "ready" || !retryIds.has(cached.id));

    if (reusable) {
      if (!usedIds.has(cached.id)) usedIds.add(cached.id);
      segments.push(cached);
      continue;
    }

    if (cached) {
      usedIds.add(cached.id);
      segments.push({
        ...cached,
        status: "loading",
        distanceMeters: null,
        durationSeconds: null,
        polyline: [],
        calculatedAt: null,
        errorMessage: null,
      });
    } else {
      segments.push({
        id: nextId(from, to),
        fromStopId: from.id,
        toStopId: to.id,
        transportMode: mode,
        distanceMeters: null,
        durationSeconds: null,
        polyline: [],
        status: "loading",
        calculatedAt: null,
        errorMessage: null,
      });
    }
    pending.push(index);
  }

  return { segments, pending };
}

/** Drop legs touching a stop whose coordinates or outgoing mode changed. */
export function invalidateSegments(
  segments: RouteSegment[],
  stopIds: ReadonlySet<string>,
): RouteSegment[] {
  return segments.filter(
    (segment) =>
      !stopIds.has(segment.fromStopId) && !stopIds.has(segment.toStopId),
  );
}
