import type { InformationSource, TransportMode } from "./trip";

export interface ApiErrorPayload {
  code: string;
  message: string;
  retryable: boolean;
}

export interface ApiEnvelope<T> {
  success: boolean;
  data?: T;
  error?: ApiErrorPayload;
  requestId: string;
}

export interface Health {
  status: string;
  version: string;
  amapConfigured: boolean;
  amapSecurityConfigured: boolean;
  aiConfigured: boolean;
  aiVisionConfigured: boolean;
  maxFileSizeMb?: number;
  maxUploadTotalMb?: number;
  maxUploadFiles?: number;
}

export interface PoiCandidate {
  poiId: string;
  name: string;
  address: string | null;
  city: string | null;
  longitude: number | null;
  latitude: number | null;
  category: string | null;
}

export interface PoiSearchResult {
  candidates: PoiCandidate[];
}

export interface RoutePoint {
  longitude: number;
  latitude: number;
  coordinateSystem?: string;
}

export interface TransitSegment {
  type: string;
  lineName: string | null;
  distanceMeters: number | null;
  durationSeconds: number | null;
}

export interface RouteSegmentResult {
  distanceMeters: number;
  durationSeconds: number;
  polyline: RoutePoint[];
  mode: TransportMode;
  status: string;
  transitSegments?: TransitSegment[] | null;
  calculatedAt?: string;
}

export interface TraceNode {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  poiId: string | null;
  nodeType: string;
  traceCount: number;
  highestLevel: number;
  distanceMeters: number | null;
  updatedAt: string;
}

export interface TraceItem {
  id: string;
  authorId: string;
  authorName: string;
  nodeId: string;
  content: string;
  nodeType: string;
  level: number;
  status: string;
  likeCount: number;
  helpfulCount: number;
  encounterCount: number;
  commentCount: number;
  liked?: boolean;
  visitedAt: string;
  publishedAt: string;
  revision: number;
}

export interface TraceComment {
  id: string;
  traceId: string;
  authorId: string;
  authorName: string;
  content: string;
  parentId?: string | null;
  likeCount?: number;
  liked?: boolean;
  createdAt: string;
}

export interface LeaderboardEntry {
  id: string;
  kind: "trace" | "comment";
  traceId: string;
  commentId: string | null;
  authorId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  level: number;
  liked: boolean;
  value: number;
  content: string;
  traceContent: string;
  traceAuthorId: string;
  traceAuthorName: string;
  traceAuthorAvatarUrl: string | null;
  traceLiked: boolean;
  tracePublishedAt: string;
  traceLikeCount: number;
  traceCommentCount: number;
  placeName: string | null;
  latitude: number;
  longitude: number;
  createdAt: string;
}

export interface LeaderboardResult {
  radiusMeters: number;
  center: { latitude: number; longitude: number };
  entries: LeaderboardEntry[];
}

export interface CityCenter {
  city: string;
  name: string;
  longitude: number;
  latitude: number;
}

export interface Account {
  id: string;
  uid: string;
  username: string;
  displayName: string;
  bio: string;
  level: number;
  isAdmin?: boolean;
  avatarUrl?: string | null;
  createdAt: string;
}

export interface AuthSession {
  token: string;
  account: Account;
}

export interface PublicRecord {
  id: string;
  accountId: string;
  localMomentId: string;
  text: string;
  occurredAt: string;
  placeName: string | null;
  mediaCount: number;
  coverUrl: string | null;
  publishedAt: string;
  updatedAt: string;
}

export interface PublicAccountProfile {
  account: Account;
  traceCount: number;
  traces: TraceItem[];
  recordCount: number;
  records: PublicRecord[];
}

export interface AdminOverview {
  accounts: number;
  invitesUnused: number;
  invitesUsed: number;
  traces: number;
  records: number;
  nodes: number;
}

export interface AdminInvite {
  code: string;
  createdAt: string;
  usedAt: string | null;
  usedBy: {
    id: string;
    username: string;
    displayName: string;
  } | null;
}

export interface AdminContent {
  traces: TraceItem[];
  records: PublicRecord[];
}

export interface AdminUser extends Account {
  traceCount: number;
  commentCount: number;
  recordCount: number;
  sessionCount: number;
  lastLoginAt: string | null;
  sessionExpiresAt: string | null;
  inviteCode: string | null;
}

export interface AdminCloudAccount {
  accountId: string;
  role: "admin" | "users";
  count: number;
  latest: {
    name: string;
    bytes: number;
    createdAt: string;
  } | null;
}

export interface ReverseGeocodeResult {
  placeName: string;
  address: string | null;
  city: string | null;
  district: string | null;
}

export interface PoiSearchInput {
  keyword: string;
  city?: string;
  limit?: number;
}

export interface RouteSegmentInput {
  origin: { longitude: number; latitude: number };
  destination: { longitude: number; latitude: number };
  mode: TransportMode;
  city?: string;
}

export interface ExtractedStop {
  originalName: string;
  name: string;
  city: string | null;
  address: string | null;
  arrivalTime: string | null;
  stayMinutes: number | null;
  transportToNext: TransportMode;
  required: boolean;
  optional: boolean;
  order: number;
  informationSource: InformationSource;
  notes: string;
  sourceText?: string | null;
}

export interface ExtractedDay {
  dayNumber: number;
  date: string | null;
  title: string;
  city: string | null;
  stops: ExtractedStop[];
  notes: string;
}

export interface ExtractedDocument {
  name: string;
  type: string;
  size?: number | null;
}

export interface ExtractedPlan {
  title: string;
  cities: string[];
  startDate: string | null;
  endDate: string | null;
  days: ExtractedDay[];
  unassignedStops: ExtractedStop[];
  warnings: string[];
  conflicts: string[];
  source: "ai" | "local" | string;
  documents: ExtractedDocument[];
}

export interface ExtractInput {
  text?: string;
  city?: string;
  files?: File[];
}


export type OptimizeObjective = "distance" | "time";

export interface OptimizeStopInput {
  id: string;
  name: string;
  longitude: number;
  latitude: number;
  arrivalTime: string | null;
  stayMinutes: number | null;
  orderLocked: boolean;
  timeLocked: boolean;
  required: boolean;
  optional: boolean;
}

export interface OptimizeRequest {
  stops: OptimizeStopInput[];
  mode: TransportMode;
  objective: OptimizeObjective;
  city?: string;
  fixedStart: boolean;
  fixedEnd: boolean;
}

export interface OptimizeOrderStop {
  id: string;
  name: string;
  position: number;
}

export interface OptimizeTotals {
  distanceMeters: number | null;
  durationSeconds: number | null;
}

export interface OptimizeConstraint {
  type: string;
  stopId: string | null;
  satisfied: boolean;
  message: string;
}

export interface OptimizeResult {
  objective: OptimizeObjective;
  mode: TransportMode;
  originalOrder: OptimizeOrderStop[];
  optimizedOrder: OptimizeOrderStop[];
  original: OptimizeTotals;
  optimized: OptimizeTotals;
  savedDistanceMeters: number | null;
  savedDurationSeconds: number | null;
  improved: boolean;
  feasible: boolean;
  reason: string | null;
  constraints: OptimizeConstraint[];
  warnings: string[];
  matrixSource: string;
}
