import type { Moment, MomentLocation } from "../../../database/types";
import { MomentError } from "../errors";

export function validateMomentLocation(location: MomentLocation | null): void {
  if (!location) return;
  if (
    !Number.isFinite(location.longitude) ||
    location.longitude < -180 ||
    location.longitude > 180 ||
    !Number.isFinite(location.latitude) ||
    location.latitude < -90 ||
    location.latitude > 90
  ) {
    throw new MomentError("MOMENT_COORDINATE_INVALID", "地点坐标无效。");
  }
  if (location.coordinateSystem !== "WGS84" && location.coordinateSystem !== "GCJ-02") {
    throw new MomentError("MOMENT_COORDINATE_INVALID", "地点坐标体系无效。");
  }
  if (
    location.accuracyMeters !== null &&
    (!Number.isFinite(location.accuracyMeters) || location.accuracyMeters < 0)
  ) {
    throw new MomentError("MOMENT_COORDINATE_INVALID", "定位精度无效。");
  }
}

export function validateMomentForSave(moment: Moment): void {
  if (!moment.id || !moment.createdAt || !moment.updatedAt) {
    throw new MomentError("MOMENT_SAVE_FAILED", "记录缺少必要字段。");
  }
  if (Number.isNaN(Date.parse(moment.occurredAt))) {
    throw new MomentError("MOMENT_SAVE_FAILED", "记录时间无效。");
  }
  if (!moment.text?.trim() && moment.mediaIds.length === 0) {
    throw new MomentError("MOMENT_TEXT_EMPTY", "写一句话或添加一张照片后再保存。");
  }
  validateMomentLocation(moment.location);
  if (moment.stopId && (!moment.tripId || !moment.dayId)) {
    throw new MomentError("MOMENT_RELATION_INVALID", "地点关联缺少所属旅行或日期。");
  }
}
