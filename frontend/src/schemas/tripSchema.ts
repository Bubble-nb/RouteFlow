import type { Trip } from "../types/trip";

export class TripValidationError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(`旅行数据校验失败：${issues.join("；")}`);
    this.name = "TripValidationError";
    this.issues = issues;
  }
}

function timestamp(value: unknown): boolean {
  return typeof value === "string" && value.length > 0 && !Number.isNaN(Date.parse(value));
}

function dateOrNull(value: unknown): boolean {
  return value === null || (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

function coordinate(value: unknown): boolean {
  if (value === null) return true;
  if (typeof value !== "object") return false;
  const raw = value as Record<string, unknown>;
  return (
    typeof raw.longitude === "number" &&
    Number.isFinite(raw.longitude) &&
    raw.longitude >= -180 &&
    raw.longitude <= 180 &&
    typeof raw.latitude === "number" &&
    Number.isFinite(raw.latitude) &&
    raw.latitude >= -90 &&
    raw.latitude <= 90 &&
    raw.coordinateSystem === "GCJ-02"
  );
}

/**
 * Structural + relationship validation before persistence. This intentionally
 * does not re-normalise data; imported/legacy data is normalised by the backup
 * importer before it reaches the repository.
 */
export function validateTripForSave(trip: Trip): void {
  const issues: string[] = [];
  if (!trip || typeof trip !== "object") {
    throw new TripValidationError(["行程对象为空"]);
  }
  if (typeof trip.id !== "string" || !trip.id.trim()) issues.push("行程 ID 为空");
  if (typeof trip.title !== "string") issues.push("行程标题无效");
  if (!timestamp(trip.createdAt)) issues.push("创建时间无效");
  if (!timestamp(trip.updatedAt)) issues.push("更新时间无效");
  if (!dateOrNull(trip.startDate)) issues.push("开始日期格式无效");
  if (!dateOrNull(trip.endDate)) issues.push("结束日期格式无效");
  if (!Array.isArray(trip.days)) issues.push("行程日期数组缺失");
  if (!Array.isArray(trip.unassignedStops)) issues.push("未分配地点数组缺失");
  if (!Array.isArray(trip.sourceDocuments)) issues.push("来源文档数组缺失");

  const stopIds = new Set<string>();
  const segmentIds = new Set<string>();
  const dayIds = new Set<string>();

  for (const stop of trip.unassignedStops ?? []) {
    if (stopIds.has(stop.id)) issues.push(`地点 ID 重复：${stop.id}`);
    stopIds.add(stop.id);
    if (!coordinate(stop.coordinates)) issues.push(`地点坐标无效：${stop.name || stop.id}`);
  }

  for (const day of trip.days ?? []) {
    if (typeof day.id !== "string" || !day.id) issues.push("日期 ID 为空");
    if (dayIds.has(day.id)) issues.push(`日期 ID 重复：${day.id}`);
    dayIds.add(day.id);
    if (!Number.isInteger(day.dayNumber) || day.dayNumber < 1) {
      issues.push(`日期序号无效：${day.id}`);
    }
    if (!dateOrNull(day.date)) issues.push(`日期格式无效：${day.id}`);
    if (!Array.isArray(day.stops) || !Array.isArray(day.segments)) {
      issues.push(`日期 ${day.id} 缺少地点或路线数组`);
      continue;
    }
    const idsInDay = new Set<string>();
    for (const stop of day.stops) {
      if (stopIds.has(stop.id)) issues.push(`地点 ID 重复：${stop.id}`);
      stopIds.add(stop.id);
      idsInDay.add(stop.id);
      if (!coordinate(stop.coordinates)) {
        issues.push(`地点坐标无效：${stop.name || stop.id}`);
      }
      if (!Number.isInteger(stop.order) || stop.order < 0) {
        issues.push(`地点顺序无效：${stop.name || stop.id}`);
      }
    }
    for (const segment of day.segments) {
      if (segmentIds.has(segment.id)) issues.push(`路线 ID 重复：${segment.id}`);
      segmentIds.add(segment.id);
      if (!idsInDay.has(segment.fromStopId) || !idsInDay.has(segment.toStopId)) {
        issues.push(`路线引用了不存在的地点：${segment.id}`);
      }
    }
  }

  for (const document of trip.sourceDocuments ?? []) {
    if (!document.id || !timestamp(document.createdAt)) {
      issues.push("来源文档结构无效");
      break;
    }
  }

  if (issues.length > 0) {
    throw new TripValidationError(Array.from(new Set(issues)).slice(0, 12));
  }
}
