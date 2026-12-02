import type {
  Moment,
  MomentLocation,
  MomentMedia,
  MomentMediaBlobRecord,
} from "../../../database/types";
import { createId } from "../../../lib/id";
import { tripRepository } from "../../../repositories/tripRepository";
import { MomentError, isQuotaError } from "../errors";
import { momentMediaRepository } from "../repositories/momentMediaRepository";
import { momentRepository } from "../repositories/momentRepository";
import { folderRepository } from "../../collections/repositories/folderRepository";
import { validateMomentForSave, validateMomentLocation } from "../schemas/momentSchema";
import {
  MOMENT_MEDIA_CONFIG,
  processMomentImage,
  processMomentVideo,
  type ProcessedMomentMedia,
} from "../utils/image";

export interface MomentAssociation {
  tripId: string | null;
  dayId: string | null;
  stopId: string | null;
}

export interface CreateMomentInput {
  tripId?: string | null;
  dayId?: string | null;
  stopId?: string | null;
  text?: string | null;
  files?: File[];
  occurredAt?: string;
  location?: MomentLocation | null;
  folderId?: string | null;
  context?: {
    tripId?: string | null;
    dayId?: string | null;
    stopId?: string | null;
  };
}

export interface SaveMomentDraftInput extends CreateMomentInput {
  id?: string | null;
}

function now(): string {
  return new Date().toISOString();
}

async function normalizeAssociation(
  input: MomentAssociation,
): Promise<MomentAssociation> {
  if (!input.tripId) {
    return { tripId: null, dayId: null, stopId: null };
  }
  const trip = await tripRepository.getById(input.tripId);
  if (!trip) {
    throw new MomentError("MOMENT_RELATION_INVALID", "关联的旅行不存在。");
  }
  if (!input.dayId) {
    return { tripId: trip.id, dayId: null, stopId: null };
  }
  const day = trip.days.find((item) => item.id === input.dayId);
  if (!day) {
    throw new MomentError("MOMENT_RELATION_INVALID", "关联的日期不存在。");
  }
  if (!input.stopId) {
    return { tripId: trip.id, dayId: day.id, stopId: null };
  }
  const stop = day.stops.find((item) => item.id === input.stopId);
  if (!stop) {
    throw new MomentError("MOMENT_RELATION_INVALID", "关联的地点不存在。");
  }
  return { tripId: trip.id, dayId: day.id, stopId: stop.id };
}

function buildMedia(processed: ProcessedMomentMedia, momentId: string): {
  media: MomentMedia;
  blob: MomentMediaBlobRecord;
} {
  const id = createId();
  const timestamp = now();
  return {
    media: {
      id,
      momentId,
      type: processed.type,
      mimeType: processed.mimeType,
      fileName: processed.fileName,
      sizeBytes: processed.sizeBytes,
      width: processed.width,
      height: processed.height,
      durationSeconds: processed.durationSeconds ?? null,
      createdAt: timestamp,
      capturedAt: null,
      thumbnailAvailable: Boolean(processed.thumbnailBlob),
    },
    blob: {
      id,
      originalBlob: processed.originalBlob,
      thumbnailBlob: processed.thumbnailBlob,
    },
  };
}

async function processFiles(files: File[]): Promise<ProcessedMomentMedia[]> {
  const processed: ProcessedMomentMedia[] = [];
  for (const file of files) {
    try {
      processed.push(
        file.type.startsWith("video/")
          ? await processMomentVideo(file)
          : await processMomentImage(file),
      );
    } catch (error) {
      if (isQuotaError(error) || error instanceof MomentError) throw error;
      throw new MomentError(
        "MOMENT_MEDIA_SAVE_FAILED",
        `${file.name || "这个文件"} 处理失败，请换一个再试。`,
        { cause: error },
      );
    }
  }
  return processed;
}

function validateFileLimits(
  existingMediaCount: number,
  existingBytes: number,
  files: File[],
): void {
  if (existingMediaCount + files.length > MOMENT_MEDIA_CONFIG.maxImagesPerMoment) {
    throw new MomentError(
      "MOMENT_MEDIA_TOO_MANY",
      `每条记录最多 ${MOMENT_MEDIA_CONFIG.maxImagesPerMoment} 个照片或视频。`,
    );
  }
  const total = existingBytes + files.reduce((sum, file) => sum + file.size, 0);
  if (total > MOMENT_MEDIA_CONFIG.maxTotalImagesPerMomentMB * 1024 * 1024) {
    throw new MomentError(
      "MOMENT_MEDIA_TOO_LARGE",
      `每条记录的照片和视频总大小不能超过 ${MOMENT_MEDIA_CONFIG.maxTotalImagesPerMomentMB}MB。`,
    );
  }
}

function mergeDraft(
  existing: Moment,
  input: SaveMomentDraftInput,
  association: MomentAssociation,
): Moment {
  const timestamp = now();
  const occurredAt = input.occurredAt ?? existing.occurredAt;
  if (Number.isNaN(Date.parse(occurredAt))) {
    throw new MomentError("MOMENT_SAVE_FAILED", "记录时间无效。");
  }
  if (input.location !== undefined) validateMomentLocation(input.location);
  return {
    ...existing,
    text: input.text !== undefined ? (input.text ?? "").trim() || null : existing.text,
    occurredAt,
    timeSource: input.occurredAt ? "user_edited" : existing.timeSource,
    updatedAt: timestamp,
    ...association,
    location: input.location !== undefined ? input.location : existing.location,
    folderId: input.folderId !== undefined && input.folderId !== null
      ? input.folderId
      : existing.folderId,
    status: "draft",
  };
}

export const momentService = {
  async getById(id: string): Promise<Moment | null> {
    return momentRepository.getById(id);
  },

  async listRecent(limit = 200): Promise<Moment[]> {
    return momentRepository.listRecent(limit);
  },

  async listByTrip(tripId: string): Promise<Moment[]> {
    return momentRepository.listByTrip(tripId);
  },

  async listByDay(dayId: string): Promise<Moment[]> {
    return momentRepository.listByDay(dayId);
  },

  async listByStop(stopId: string): Promise<Moment[]> {
    return momentRepository.listByStop(stopId);
  },

  async listDrafts(): Promise<Moment[]> {
    return (await momentRepository.listAll()).filter((item) => item.status === "draft");
  },

  /**
   * Save/update a draft. Files are processed before the database transaction;
   * text remains in the caller's form until this succeeds.
   */
  async saveDraft(input: SaveMomentDraftInput): Promise<Moment> {
    const files = input.files ?? [];
    const existing = input.id ? await momentRepository.getById(input.id) : null;
    if (input.id && !existing) {
      throw new MomentError("MOMENT_NOT_FOUND", "这条记录不存在。");
    }
    const text = input.text !== undefined ? (input.text ?? "").trim() || null : existing?.text ?? null;
    if (!existing && !text && files.length === 0) {
      throw new MomentError("MOMENT_TEXT_EMPTY", "写一句话或添加一张照片后再保存。");
    }

    const existingMedia = existing
      ? await momentMediaRepository.listByMoment(existing.id)
      : [];
    validateFileLimits(
      existingMedia.length,
      existingMedia.reduce((sum, item) => sum + item.sizeBytes, 0),
      files,
    );
    const association = await normalizeAssociation({
      tripId: input.tripId ?? existing?.tripId ?? null,
      dayId: input.dayId ?? existing?.dayId ?? null,
      stopId: input.stopId ?? existing?.stopId ?? null,
    });
    const processed = files.length ? await processFiles(files) : [];

    if (!existing) {
      const timestamp = now();
      const occurredAt = input.occurredAt ?? timestamp;
      if (!text && processed.length === 0) {
        throw new MomentError("MOMENT_TEXT_EMPTY", "写一句话或添加一张照片后再保存。");
      }
      if (input.location !== undefined) validateMomentLocation(input.location);
      const placeFolder = await folderRepository.resolveTarget(
        "PLACE_COLLECTION",
        input.folderId,
      );
      const moment: Moment = {
        id: createId(),
        folderId: placeFolder.id,
        schemaVersion: 1,
        text,
        mediaIds: [],
        occurredAt,
        timeSource: input.occurredAt ? "user_edited" : "device_created",
        createdAt: timestamp,
        updatedAt: timestamp,
        ...association,
        location: input.location ?? null,
        status: "draft",
      };
      const media = processed.map((item) => buildMedia(item, moment.id));
      moment.mediaIds = media.map((item) => item.media.id);
      try {
        const saved = await momentRepository.createWithMedia(
          moment,
          media.map((item) => item.media),
          media.map((item) => item.blob),
        );
        await folderRepository.recordRecent("PLACE_COLLECTION", placeFolder.id);
        return saved;
      } catch (error) {
        if (isQuotaError(error)) {
          throw new MomentError(
            "MOMENT_STORAGE_QUOTA_EXCEEDED",
            "设备可用存储空间不足，照片暂时无法保存。文字内容仍在表单中。",
            { cause: error },
          );
        }
        throw new MomentError("MOMENT_SAVE_FAILED", "保存失败，请稍后再试。", {
          cause: error,
        });
      }
    }

    let updated = mergeDraft(existing, input, association);
    const placeFolder = await folderRepository.resolveTarget(
      "PLACE_COLLECTION",
      input.folderId ?? updated.folderId,
    );
    updated = { ...updated, folderId: placeFolder.id };
    try {
      updated = await momentRepository.update(updated);
      for (const item of processed) {
        const built = buildMedia(item, updated.id);
        updated = await momentMediaRepository.addMedia(
          updated,
          built.media,
          built.blob,
        );
      }
      await folderRepository.recordRecent("PLACE_COLLECTION", placeFolder.id);
      return updated;
    } catch (error) {
      if (isQuotaError(error)) {
        throw new MomentError(
          "MOMENT_STORAGE_QUOTA_EXCEEDED",
          "设备可用存储空间不足，照片暂时无法保存。文字内容仍在表单中。",
          { cause: error },
        );
      }
      throw new MomentError("MOMENT_SAVE_FAILED", "保存失败，请稍后再试。", {
        cause: error,
      });
    }
  },

  async finalizeDraft(id: string): Promise<Moment> {
    const moment = await momentRepository.getById(id);
    if (!moment) throw new MomentError("MOMENT_NOT_FOUND", "这条记录不存在。");
    validateMomentForSave(moment);
    const saved: Moment = {
      ...moment,
      status: "saved",
      updatedAt: now(),
    };
    return momentRepository.update(saved);
  },

  async createAndSave(input: CreateMomentInput): Promise<Moment> {
    const draft = await this.saveDraft(input);
    return this.finalizeDraft(draft.id);
  },

  async updateMoment(
    id: string,
    patch: Partial<Moment> & { occurredAtEdited?: boolean },
  ): Promise<Moment> {
    const existing = await momentRepository.getById(id);
    if (!existing) throw new MomentError("MOMENT_NOT_FOUND", "这条记录不存在。");
    const association = await normalizeAssociation({
      tripId: patch.tripId !== undefined ? patch.tripId : existing.tripId,
      dayId: patch.dayId !== undefined ? patch.dayId : existing.dayId,
      stopId: patch.stopId !== undefined ? patch.stopId : existing.stopId,
    });
    const folder = await folderRepository.resolveTarget(
      "PLACE_COLLECTION",
      patch.folderId ?? existing.folderId,
    );
    const next: Moment = {
      ...existing,
      ...patch,
      ...association,
      folderId: folder.id,
      text: patch.text !== undefined ? patch.text?.trim() || null : existing.text,
      occurredAt: patch.occurredAt ?? existing.occurredAt,
      timeSource: patch.occurredAtEdited
        ? "user_edited"
        : patch.occurredAt && patch.occurredAt !== existing.occurredAt
          ? "user_edited"
          : existing.timeSource,
      location: patch.location !== undefined ? patch.location : existing.location,
      updatedAt: now(),
      status: "saved",
    };
    validateMomentForSave(next);
    const saved = await momentRepository.update(next);
    await folderRepository.recordRecent("PLACE_COLLECTION", folder.id);
    return saved;
  },

  async deleteMoment(id: string): Promise<void> {
    await momentRepository.delete(id);
  },

  async removeMedia(moment: Moment, mediaId: string): Promise<Moment> {
    await momentMediaRepository.deleteMedia(mediaId);
    const next = await momentRepository.getById(moment.id);
    return next ?? moment;
  },

  async getMediaList(momentId: string): Promise<MomentMedia[]> {
    return momentMediaRepository.listByMoment(momentId);
  },

  async getMediaBlob(id: string): Promise<MomentMediaBlobRecord | null> {
    return momentMediaRepository.getBlob(id);
  },

  async getMediaMetadata(id: string): Promise<MomentMedia | null> {
    return momentMediaRepository.getMetadata(id);
  },
};
