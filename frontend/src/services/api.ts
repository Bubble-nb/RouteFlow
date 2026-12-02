import type {
  Account,
  AdminCloudAccount,
  AdminContent,
  AdminInvite,
  AdminOverview,
  AdminUser,
  ApiEnvelope,
  AuthSession,
  CityCenter,
  ExtractInput,
  ExtractedPlan,
  Health,
  LeaderboardResult,
  OptimizeRequest,
  OptimizeResult,
  PoiSearchInput,
  PoiSearchResult,
  PublicAccountProfile,
  PublicRecord,
  RouteSegmentInput,
  ReverseGeocodeResult,
  RouteSegmentResult,
  TraceComment,
  TraceItem,
  TraceNode,
} from "../types/api";
import type { GuideRequest, GuideResult } from "../features/creative/types";
import { getAuthToken } from "../features/auth/tokenStorage";
import type { WorkspaceBackup } from "./workspaceBackup";

export interface CloudBackupMeta {
  name: string;
  bytes: number;
  createdAt: string;
}

export interface CloudBackupStatus {
  role: "admin" | "users";
  exists: boolean;
  count: number;
  latest: CloudBackupMeta | null;
  backups: CloudBackupMeta[];
}

export interface CloudBackupUpload {
  role: "admin" | "users";
  backup: CloudBackupMeta;
}

export interface CityOption {
  name: string;
  fullName: string;
  adcode: string;
  province: string;
}

export interface CityList {
  cities: CityOption[];
  source: string;
}

const API_BASE = import.meta.env.VITE_API_BASE_URL || "/api/v1";

export class ApiError extends Error {
  readonly code: string;
  readonly retryable: boolean;
  readonly requestId: string;

  constructor(code: string, message: string, retryable = false, requestId = "") {
    super(message);
    this.name = "ApiError";
    this.code = code;
    this.retryable = retryable;
    this.requestId = requestId;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  const multipart = typeof FormData !== "undefined" && init?.body instanceof FormData;
  const token = getAuthToken();
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        ...(multipart ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(init?.headers as Record<string, string> | undefined),
      },
    });
  } catch {
    throw new ApiError("NETWORK_ERROR", "无法连接后端服务", true);
  }

  let payload: ApiEnvelope<T>;
  try {
    payload = (await response.json()) as ApiEnvelope<T>;
  } catch {
    throw new ApiError(
      "BAD_RESPONSE",
      `服务返回了非 JSON 内容（HTTP ${response.status}）`,
      true,
    );
  }

  if (!payload.success) {
    const error = payload.error;
    throw new ApiError(
      error?.code ?? "UNKNOWN",
      error?.message ?? "请求失败",
      error?.retryable ?? false,
      payload.requestId,
    );
  }

  if (payload.data === undefined) {
    throw new ApiError("BAD_RESPONSE", "服务未返回 data", true, payload.requestId);
  }

  return payload.data;
}

export const api = {
  health: () => request<Health>("/health"),

  registerAccount: (input: {
    username: string;
    password: string;
    displayName: string;
    inviteCode: string;
  }) =>
    request<AuthSession>("/auth/register", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  loginAccount: (input: { username: string; password: string }) =>
    request<AuthSession>("/auth/login", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  me: () => request<{ account: Account }>("/auth/me"),

  updateProfile: (input: {
    username: string;
    displayName: string;
    bio?: string;
    avatar?: string | null;
    removeAvatar?: boolean;
  }) =>
    request<{ account: Account }>("/auth/profile", {
      method: "PUT",
      body: JSON.stringify(input),
    }),

  logoutAccount: () =>
    request<{ loggedOut: boolean }>("/auth/logout", { method: "POST" }),

  deleteAccount: (password: string) =>
    request<{ deleted: boolean }>("/auth/account", {
      method: "DELETE",
      body: JSON.stringify({ password }),
    }),

  accountProfile: (accountId: string) =>
    request<PublicAccountProfile>(
      `/users/${encodeURIComponent(accountId)}/profile`,
    ),

  adminOverview: () => request<AdminOverview>("/admin/overview"),

  adminInvites: () =>
    request<{ invites: AdminInvite[] }>("/admin/invites"),

  adminCreateInvites: (count: number) =>
    request<{ codes: string[] }>("/admin/invites", {
      method: "POST",
      body: JSON.stringify({ count }),
    }),

  adminRevokeInvite: (code: string) =>
    request<{ revoked: string }>(
      `/admin/invites/${encodeURIComponent(code)}`,
      { method: "DELETE" },
    ),

  adminUsers: () =>
    request<{ users: AdminUser[] }>("/admin/users"),

  adminCloudBackups: () =>
    request<{ accounts: AdminCloudAccount[]; root: string }>(
      "/admin/cloud/backups",
    ),

  adminDownloadCloudBackup: async (accountId: string): Promise<Blob> => {
    const token = getAuthToken();
    let response: Response;
    try {
      response = await fetch(
        `${API_BASE}/admin/cloud/backups/${encodeURIComponent(accountId)}/latest`,
        {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
          cache: "no-store",
        },
      );
    } catch {
      throw new ApiError("NETWORK_ERROR", "无法连接云端备份服务", true);
    }
    if (!response.ok) {
      let message = "下载云端备份失败";
      try {
        const payload = (await response.json()) as ApiEnvelope<unknown>;
        message = payload.error?.message ?? message;
      } catch {
        // Keep the generic message for a non-JSON gateway response.
      }
      throw new ApiError("CLOUD_DOWNLOAD_FAILED", message);
    }
    return response.blob();
  },

  adminContent: () => request<AdminContent>("/admin/content"),

  adminDeleteTrace: (id: string) =>
    request<{ deleted: boolean }>(
      `/admin/traces/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    ),

  adminDeleteRecord: (id: string) =>
    request<{ deleted: boolean }>(
      `/admin/public-records/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    ),

  publishRecord: (
    localMomentId: string,
    input: {
      isPublic: boolean;
      text?: string;
      occurredAt?: string;
      placeName?: string | null;
      mediaCount?: number;
      coverDataUrl?: string | null;
    },
  ) =>
    request<{ published: boolean; record: PublicRecord | null }>(
      `/records/${encodeURIComponent(localMomentId)}`,
      { method: "PUT", body: JSON.stringify(input) },
    ),

  searchPoi: (input: PoiSearchInput) =>
    request<PoiSearchResult>("/poi/search", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  reverseGeocode: (input: { longitude: number; latitude: number }) =>
    request<ReverseGeocodeResult>("/poi/geocode", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  nearbyTraces: (input: { lat: number; lng: number; radius?: number; limit?: number }) =>
    request<{ nodes: TraceNode[] }>(
      `/trace/nearby?lat=${input.lat}&lng=${input.lng}&radius=${input.radius ?? 500}&limit=${input.limit ?? 20}`,
    ),

  traceNode: (id: string, lat?: number, lng?: number, authorId?: string) => {
    const params = new URLSearchParams();
    if (lat !== undefined && lng !== undefined) {
      params.set("lat", String(lat));
      params.set("lng", String(lng));
    }
    if (authorId) params.set("author_id", authorId);
    const query = params.toString();
    return request<{ node: TraceNode; traces: TraceItem[] }>(
      `/trace/nodes/${encodeURIComponent(id)}${query ? `?${query}` : ""}`,
    );
  },

  createTrace: (input: {
    authorId: string;
    authorName: string;
    content: string;
    latitude: number;
    longitude: number;
    poiId?: string | null;
    poiName: string;
    nodeType?: string;
    visitSource?: "foreground_geolocation" | "moment" | "journey";
    visitedAt?: string;
  }) =>
    request<{ trace: TraceItem; node: TraceNode }>("/trace", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  reactTrace: (id: string, authorId: string, kind: "like" | "helpful" | "encounter") =>
    request<{ active: boolean; count: number }>(
      `/trace/${encodeURIComponent(id)}/reactions`,
      { method: "POST", body: JSON.stringify({ authorId, kind }) },
    ),

  traceComments: (id: string) =>
    request<{ comments: TraceComment[] }>(
      `/trace/${encodeURIComponent(id)}/comments`,
    ),

  likeTraceComment: (traceId: string, commentId: string) =>
    request<{ active: boolean; count: number }>(
      `/trace/${encodeURIComponent(traceId)}/comments/${encodeURIComponent(commentId)}/like`,
      { method: "POST" },
    ),

  leaderboard: (input: {
    lat: number;
    lng: number;
    radius?: number;
    limit?: number;
  }) => {
    const params = new URLSearchParams({
      lat: String(input.lat),
      lng: String(input.lng),
      radius: String(input.radius ?? 3000),
      limit: String(input.limit ?? 50),
    });
    return request<LeaderboardResult>(`/leaderboard?${params.toString()}`);
  },

  cityCenter: (city: string) =>
    request<CityCenter>(
      `/poi/city-center?city=${encodeURIComponent(city)}`,
    ),

  addTraceComment: (
    id: string,
    input: {
      authorId: string;
      authorName: string;
      content: string;
      parentId?: string | null;
    },
  ) =>
    request<{ comment: TraceComment }>(
      `/trace/${encodeURIComponent(id)}/comments`,
      { method: "POST", body: JSON.stringify(input) },
    ),

  deleteTrace: (id: string) =>
    request<{ deleted: boolean }>(`/trace/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  deleteTraceComment: (traceId: string, commentId: string) =>
    request<{ deleted: boolean }>(
      `/trace/${encodeURIComponent(traceId)}/comments/${encodeURIComponent(commentId)}`,
      { method: "DELETE" },
    ),

  planSegment: (input: RouteSegmentInput) =>
    request<RouteSegmentResult>("/routing/segment", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  generateGuide: (input: GuideRequest, signal?: AbortSignal) =>
    request<GuideResult>("/generation/guide", {
      method: "POST",
      body: JSON.stringify(input),
      signal,
    }),

  optimize: (input: OptimizeRequest) =>
    request<OptimizeResult>("/optimize", {
      method: "POST",
      body: JSON.stringify(input),
    }),

  extract: (input: ExtractInput) => {
    const form = new FormData();
    if (input.text?.trim()) form.append("text", input.text);
    if (input.city?.trim()) form.append("city", input.city.trim());
    for (const file of input.files ?? []) {
      form.append("files", file, file.name);
    }
    return request<ExtractedPlan>("/extract", {
      method: "POST",
      body: form,
    });
  },

  cityList: () => request<CityList>("/poi/cities"),

  cloudStatus: () => request<CloudBackupStatus>("/cloud/backups"),

  uploadCloudBackup: (backup: Blob) => {
    const form = new FormData();
    form.append("backup", backup, "routeflow-workspace.json");
    return request<CloudBackupUpload>("/cloud/backups", {
      method: "POST",
      body: form,
    });
  },

  downloadCloudBackup: async (): Promise<WorkspaceBackup> => {
    const token = getAuthToken();
    let response: Response;
    try {
      response = await fetch(`${API_BASE}/cloud/backups/latest`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: "no-store",
      });
    } catch {
      throw new ApiError("NETWORK_ERROR", "无法连接云端备份服务", true);
    }
    if (!response.ok) {
      let message = "下载云端备份失败";
      try {
        const payload = (await response.json()) as ApiEnvelope<unknown>;
        message = payload.error?.message ?? message;
      } catch {
        // Keep the generic message for a non-JSON gateway response.
      }
      throw new ApiError("CLOUD_DOWNLOAD_FAILED", message);
    }
    return (await response.json()) as WorkspaceBackup;
  },
};
