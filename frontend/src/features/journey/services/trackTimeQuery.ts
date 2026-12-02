import type { TrackPoint } from "../../../database/types";
import { haversineMeters, type LngLat } from "./geo";

export interface TrackTimeMatch {
  segmentId: string;
  fromSeq: number;
  toSeq: number;
  estimatedAt: string;
  observedFromAt: string;
  observedToAt: string;
  distanceMeters: number;
  source: "sample" | "interpolated";
}

/**
 * Returns exactly one actual GPS sample for a map tap. The sample is the
 * nearest accepted point on the displayed track; its observedAt is a real
 * recorded timestamp, not an interpolation. Using the nearest sample makes
 * the whole polyline tappable even when a pause or gap happens between
 * segments.
 */
export function queryTrackTimes(
  points: TrackPoint[],
  tap: LngLat,
  maxDistanceMeters = 120,
): TrackTimeMatch[] {
  const valid = points.filter(
    (point) =>
      point.display &&
      point.quality === "accepted" &&
      Number.isFinite(Date.parse(point.observedAt)),
  ) as (TrackPoint & { display: NonNullable<TrackPoint["display"]> })[];

  let nearest:
    | {
        point: (typeof valid)[number];
        distance: number;
      }
    | null = null;

  for (const point of valid) {
    const distance = haversineMeters(tap, point.display);
    if (!nearest || distance < nearest.distance) {
      nearest = { point, distance };
    }
  }

  if (!nearest || nearest.distance > maxDistanceMeters) return [];

  const { point, distance } = nearest;
  return [
    {
      segmentId: point.segmentId,
      fromSeq: point.seq,
      toSeq: point.seq,
      estimatedAt: point.observedAt,
      observedFromAt: point.observedAt,
      observedToAt: point.observedAt,
      distanceMeters: Math.round(distance),
      source: "sample",
    },
  ];
}

export function nearestMomentsToTap<
  T extends {
    location: { longitude: number; latitude: number; coordinateSystem: string } | null;
  },
>(moments: T[], tap: LngLat, maxMeters = 120): T[] {
  return moments
    .filter((moment) => moment.location)
    .map((moment) => ({
      moment,
      distance: haversineMeters(
        {
          longitude: moment.location!.longitude,
          latitude: moment.location!.latitude,
        },
        tap,
      ),
    }))
    .filter((item) => item.distance <= maxMeters)
    .sort((a, b) => a.distance - b.distance)
    .map((item) => item.moment);
}
