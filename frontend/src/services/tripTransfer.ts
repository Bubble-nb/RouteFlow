import type {
  Coordinates,
  InformationSource,
  MatchStatus,
  RouteSegment,
  SourceDocument,
  Stop,
  StopStatus,
  TransportMode,
  Trip,
  TripDay,
} from "../types/trip";

export const TRIP_SCHEMA_VERSION = 1;

export interface TripTransfer {
  app: "RouteFlow";
  schemaVersion: number;
  exportedAt: string;
  trips: Trip[];
}

export interface ParsedTripTransfer {
  trips: Trip[];
  skipped: number;
}

const TRANSPORT_MODES: readonly TransportMode[] = [
  "walking",
  "cycling",
  "driving",
  "transit",
  "unknown",
];
const STOP_STATUSES: readonly StopStatus[] = [
  "pending",
  "en_route",
  "visited",
  "skipped",
];
const MATCH_STATUSES: readonly MatchStatus[] = [
  "unmatched",
  "ambiguous",
  "matched",
  "confirmed",
  "failed",
];
const INFORMATION_SOURCES: readonly InformationSource[] = [
  "explicit",
  "inferred",
  "user_confirmed",
];
const SEGMENT_STATUSES: readonly RouteSegment["status"][] = [
  "pending",
  "loading",
  "ready",
  "failed",
  "stale",
];
const SOURCE_TYPES: readonly SourceDocument["type"][] = [
  "image",
  "markdown",
  "xmind",
  "freemind",
  "opml",
  "text",
];

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function nonEmptyText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function nonNegativeNumber(value: unknown): number | null {
  const number = finiteNumber(value);
  return number !== null && number >= 0 ? number : null;
}

function boolean(value: unknown, fallback = false): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function oneOf<T extends string>(
  value: unknown,
  options: readonly T[],
  fallback: T,
): T {
  return typeof value === "string" && (options as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function isoDate(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

function clockTime(value: unknown): string | null {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
    ? value
    : null;
}

function uniqueId(value: unknown, fallback: string, seen: Set<string>): string {
  const base = nonEmptyText(value) ?? fallback;
  let id = base;
  let suffix = 2;
  while (seen.has(id)) {
    id = `${base}-${suffix}`;
    suffix += 1;
  }
  seen.add(id);
  return id;
}

function coordinates(value: unknown): Coordinates | null {
  const raw = record(value);
  if (!raw) return null;
  const longitude = finiteNumber(raw.longitude);
  const latitude = finiteNumber(raw.latitude);
  if (longitude === null || latitude === null) return null;
  return { longitude, latitude, coordinateSystem: "GCJ-02" };
}

function normalizeStop(
  value: unknown,
  index: number,
  fallbackId: string,
  seen: Set<string>,
  dayCity: string | null,
): Stop | null {
  const raw = record(value);
  if (!raw) return null;
  const originalName = nonEmptyText(raw.originalName);
  const name = nonEmptyText(raw.name) ?? originalName;
  if (!name) return null;
  const stayMinutes = finiteNumber(raw.stayMinutes);

  return {
    id: uniqueId(raw.id, fallbackId, seen),
    order: index + 1,
    originalName: originalName ?? name,
    name,
    category: nonEmptyText(raw.category),
    city: nonEmptyText(raw.city) ?? dayCity,
    address: nonEmptyText(raw.address),
    poiId: nonEmptyText(raw.poiId),
    coordinates: coordinates(raw.coordinates),
    arrivalTime: clockTime(raw.arrivalTime),
    departureTime: clockTime(raw.departureTime),
    stayMinutes:
      stayMinutes === null
        ? null
        : Math.max(0, Math.min(24 * 60, Math.round(stayMinutes))),
    transportToNext: oneOf(raw.transportToNext, TRANSPORT_MODES, "unknown"),
    required: boolean(raw.required),
    optional: boolean(raw.optional),
    orderLocked: boolean(raw.orderLocked),
    timeLocked: boolean(raw.timeLocked),
    status: oneOf(raw.status, STOP_STATUSES, "pending"),
    matchStatus: oneOf(raw.matchStatus, MATCH_STATUSES, "unmatched"),
    sourceText: nonEmptyText(raw.sourceText),
    sourceDocumentId: nonEmptyText(raw.sourceDocumentId),
    informationSource: oneOf(
      raw.informationSource,
      INFORMATION_SOURCES,
      "explicit",
    ),
    notes: text(raw.notes),
  };
}

function normalizeSegment(
  value: unknown,
  fallbackId: string,
  defaultMode: TransportMode,
  seen: Set<string>,
): RouteSegment | null {
  const raw = record(value);
  if (!raw) return null;
  const fromStopId = nonEmptyText(raw.fromStopId) ?? "";
  const toStopId = nonEmptyText(raw.toStopId) ?? "";
  if (!fromStopId || !toStopId) return null;
  const polyline = Array.isArray(raw.polyline)
    ? raw.polyline
        .map((point) => coordinates(point))
        .filter((point): point is Coordinates => point !== null)
    : [];

  return {
    id: uniqueId(raw.id, fallbackId, seen),
    fromStopId,
    toStopId,
    transportMode: oneOf(raw.transportMode, TRANSPORT_MODES, defaultMode),
    distanceMeters: nonNegativeNumber(raw.distanceMeters),
    durationSeconds: nonNegativeNumber(raw.durationSeconds),
    polyline,
    status: oneOf(raw.status, SEGMENT_STATUSES, "pending"),
    calculatedAt: nonEmptyText(raw.calculatedAt),
    errorMessage: nonEmptyText(raw.errorMessage),
    ...(Array.isArray(raw.transitSegments)
      ? {
          transitSegments: raw.transitSegments
            .map((item) => record(item))
            .filter((item): item is Record<string, unknown> => item !== null)
            .map((item) => ({
              type: nonEmptyText(item.type) ?? "unknown",
              lineName: nonEmptyText(item.lineName),
              distanceMeters: nonNegativeNumber(item.distanceMeters),
              durationSeconds: nonNegativeNumber(item.durationSeconds),
            })),
        }
      : {}),
  };
}

function normalizeDay(
  value: unknown,
  index: number,
  tripId: string,
  seenDayIds: Set<string>,
): TripDay | null {
  const raw = record(value);
  if (!raw) return null;
  const id = uniqueId(raw.id, `${tripId}-day-${index + 1}`, seenDayIds);
  const city = nonEmptyText(raw.city);
  const defaultTransport = oneOf(
    raw.defaultTransport,
    TRANSPORT_MODES,
    "walking",
  );
  const seenStopIds = new Set<string>();
  const stops = (Array.isArray(raw.stops) ? raw.stops : [])
    .map((stop, stopIndex) =>
      normalizeStop(
        stop,
        stopIndex,
        `${id}-stop-${stopIndex + 1}`,
        seenStopIds,
        city,
      ),
    )
    .filter((stop): stop is Stop => stop !== null);
  const seenSegmentIds = new Set<string>();
  const segments = (Array.isArray(raw.segments) ? raw.segments : [])
    .map((segment, segmentIndex) =>
      normalizeSegment(
        segment,
        `${id}-segment-${segmentIndex + 1}`,
        defaultTransport,
        seenSegmentIds,
      ),
    )
    .filter((segment): segment is RouteSegment => segment !== null);
  const dayNumber = finiteNumber(raw.dayNumber);

  return {
    id,
    dayNumber:
      dayNumber !== null && Number.isInteger(dayNumber) && dayNumber > 0
        ? dayNumber
        : index + 1,
    date: isoDate(raw.date),
    title: nonEmptyText(raw.title) ?? `第 ${index + 1} 天`,
    city,
    defaultTransport,
    stops,
    segments,
    notes: text(raw.notes),
  };
}

function normalizeDocument(
  value: unknown,
  index: number,
  tripId: string,
): SourceDocument | null {
  const raw = record(value);
  if (!raw) return null;
  return {
    id: nonEmptyText(raw.id) ?? `${tripId}-source-${index + 1}`,
    name: nonEmptyText(raw.name) ?? "导入资料",
    type: oneOf(raw.type, SOURCE_TYPES, "text"),
    extractedText: nonEmptyText(raw.extractedText),
    createdAt: nonEmptyText(raw.createdAt) ?? new Date(0).toISOString(),
  };
}

/**
 * Normalize an imported trip and fill fields added after older exports.
 * Unknown/future schema versions are rejected instead of being misread.
 */
export function migrateTrip(value: unknown): Trip | null {
  const raw = record(value);
  if (!raw) return null;
  const id = nonEmptyText(raw.id);
  if (!id || !Array.isArray(raw.days)) return null;

  const version = finiteNumber(raw.schemaVersion) ?? 0;
  if (version > TRIP_SCHEMA_VERSION) return null;

  const seenDayIds = new Set<string>();
  const days = raw.days
    .map((day, index) => normalizeDay(day, index, id, seenDayIds))
    .filter((day): day is TripDay => day !== null);
  const fallbackMode = days[0]?.defaultTransport ?? "walking";
  const seenStopIds = new Set<string>();
  const unassignedStops = (Array.isArray(raw.unassignedStops)
    ? raw.unassignedStops
    : []
  )
    .map((stop, index) =>
      normalizeStop(
        stop,
        index,
        `${id}-unassigned-${index + 1}`,
        seenStopIds,
        null,
      ),
    )
    .filter((stop): stop is Stop => stop !== null);
  const cities = Array.isArray(raw.cities)
    ? raw.cities
        .filter((city): city is string => typeof city === "string")
        .map((city) => city.trim())
        .filter(Boolean)
    : [];
  const now = new Date().toISOString();

  return {
    id,
    schemaVersion: TRIP_SCHEMA_VERSION,
    title: nonEmptyText(raw.title) ?? "导入的行程",
    travelMode: oneOf(raw.travelMode, TRANSPORT_MODES, fallbackMode),
    cities: [...new Set(cities)],
    startDate: isoDate(raw.startDate),
    endDate: isoDate(raw.endDate),
    days,
    unassignedStops,
    sourceDocuments: (Array.isArray(raw.sourceDocuments)
      ? raw.sourceDocuments
      : []
    )
      .map((document, index) => normalizeDocument(document, index, id))
      .filter((document): document is SourceDocument => document !== null),
    createdAt: nonEmptyText(raw.createdAt) ?? now,
    updatedAt: nonEmptyText(raw.updatedAt) ?? now,
  };
}

export function createTripTransfer(
  trips: Trip[],
  exportedAt = new Date().toISOString(),
): TripTransfer {
  return {
    app: "RouteFlow",
    schemaVersion: TRIP_SCHEMA_VERSION,
    exportedAt,
    trips,
  };
}

export function parseTripTransfer(content: string): ParsedTripTransfer {
  const parsed: unknown = JSON.parse(content);
  const raw = record(parsed);
  const list = Array.isArray(parsed)
    ? parsed
    : raw && Array.isArray(raw.trips)
      ? raw.trips
      : null;
  if (!list) throw new Error("trip transfer must contain a trips array");

  const trips: Trip[] = [];
  const ids = new Set<string>();
  for (const item of list) {
    const trip = migrateTrip(item);
    if (!trip || ids.has(trip.id)) continue;
    ids.add(trip.id);
    trips.push(trip);
  }
  if (trips.length === 0) throw new Error("no valid trips");
  return { trips, skipped: list.length - trips.length };
}
