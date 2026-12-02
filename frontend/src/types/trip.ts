export type TransportMode = "walking" | "cycling" | "driving" | "transit" | "unknown";

export type StopStatus = "pending" | "en_route" | "visited" | "skipped";

export type MatchStatus = "unmatched" | "ambiguous" | "matched" | "confirmed" | "failed";

export type InformationSource = "explicit" | "inferred" | "user_confirmed";

export interface Coordinates {
  longitude: number;
  latitude: number;
  coordinateSystem: "GCJ-02";
}

export interface Trip {
  id: string;
  schemaVersion: number;
  title: string;
  /** Trip-level travel mode; older trips fall back to the day default. */
  travelMode?: TransportMode;
  cities: string[];
  startDate: string | null;
  endDate: string | null;
  days: TripDay[];
  unassignedStops: Stop[];
  sourceDocuments: SourceDocument[];
  createdAt: string;
  updatedAt: string;
}

export interface TripDay {
  id: string;
  dayNumber: number;
  date: string | null;
  title: string;
  city: string | null;
  defaultTransport: TransportMode;
  stops: Stop[];
  segments: RouteSegment[];
  notes: string;
}

export interface Stop {
  id: string;
  order: number;

  originalName: string;
  name: string;
  category: string | null;

  city: string | null;
  address: string | null;
  poiId: string | null;
  coordinates: Coordinates | null;

  arrivalTime: string | null;
  departureTime: string | null;
  stayMinutes: number | null;

  transportToNext: TransportMode;

  required: boolean;
  optional: boolean;
  orderLocked: boolean;
  timeLocked: boolean;

  status: StopStatus;
  matchStatus: MatchStatus;

  sourceText: string | null;
  sourceDocumentId: string | null;
  informationSource: InformationSource;

  notes: string;
}

export interface TransitSubSegment {
  type: string;
  lineName: string | null;
  distanceMeters: number | null;
  durationSeconds: number | null;
}

export interface RouteSegment {
  id: string;
  fromStopId: string;
  toStopId: string;

  transportMode: TransportMode;

  distanceMeters: number | null;
  durationSeconds: number | null;

  polyline: Coordinates[];

  status: "pending" | "loading" | "ready" | "failed" | "stale";

  calculatedAt: string | null;
  errorMessage: string | null;
  /** Real transit walk/bus/rail sub-intervals. Optional for old trips. */
  transitSegments?: TransitSubSegment[] | null;
}

export interface SourceDocument {
  id: string;
  name: string;

  type: "image" | "markdown" | "xmind" | "freemind" | "opml" | "text";

  extractedText: string | null;
  createdAt: string;
}
