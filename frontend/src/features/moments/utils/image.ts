import { MomentError, isQuotaError } from "../errors";

export const MOMENT_MEDIA_CONFIG = {
  maxImagesPerMoment: 9,
  maxSingleImageMB: 40,
  maxSingleVideoMB: 200,
  maxTotalImagesPerMomentMB: 250,
  thumbnailMaxWidth: 480,
  thumbnailMaxHeight: 480,
  thumbnailQuality: 0.78,
} as const;

export interface ProcessedMomentMedia {
  type: "image" | "video";
  originalBlob: Blob;
  thumbnailBlob: Blob | null;
  mimeType: string;
  fileName: string;
  sizeBytes: number;
  width: number;
  height: number;
  durationSeconds?: number | null;
}

export type ProcessedMomentImage = ProcessedMomentMedia;

const UNSUPPORTED_IMAGE_TYPES = new Set([
  "image/gif",
  "image/svg+xml",
]);

function isImageCandidate(file: File): boolean {
  if (file.type.startsWith("image/")) {
    return !UNSUPPORTED_IMAGE_TYPES.has(file.type.toLowerCase());
  }
  // Some Android pickers return an empty MIME for HEIC/HEIF; try the decode
  // path instead of rejecting a perfectly valid gallery photo.
  const name = file.name.toLowerCase();
  return /\.(jpe?g|png|webp|heic|heif|avif)$/.test(name);
}

async function decodeImage(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {
      // Fall through to the HTMLImageElement decoder, which handles a few
      // platform-specific formats that createImageBitmap refuses.
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error("decode failed"));
      element.src = url;
    });
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      close: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

export async function processMomentImage(file: File): Promise<ProcessedMomentImage> {
  if (!isImageCandidate(file)) {
    throw new MomentError(
      "MOMENT_MEDIA_TYPE_UNSUPPORTED",
      "这张图片格式暂不支持，请换一张 JPG、PNG、WebP 或 HEIC 图片。",
    );
  }
  if (file.size > MOMENT_MEDIA_CONFIG.maxSingleImageMB * 1024 * 1024) {
    throw new MomentError(
      "MOMENT_MEDIA_TOO_LARGE",
      `单张图片不能超过 ${MOMENT_MEDIA_CONFIG.maxSingleImageMB}MB。`,
    );
  }

  let decoded: Awaited<ReturnType<typeof decodeImage>>;
  try {
    decoded = await decodeImage(file);
  } catch {
    throw new MomentError(
      "MOMENT_MEDIA_DECODE_FAILED",
      "图片无法读取，可能是格式不受支持或文件已损坏。",
    );
  }

  try {
    const scale = Math.min(
      1,
      MOMENT_MEDIA_CONFIG.thumbnailMaxWidth / Math.max(1, decoded.width),
      MOMENT_MEDIA_CONFIG.thumbnailMaxHeight / Math.max(1, decoded.height),
    );
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("canvas unavailable");
    context.drawImage(decoded.source, 0, 0, width, height);
    const thumbnailBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(
        (blob) => resolve(blob),
        "image/jpeg",
        MOMENT_MEDIA_CONFIG.thumbnailQuality,
      );
    });
    return {
      type: "image",
      originalBlob: file,
      thumbnailBlob,
      mimeType: file.type || "image/jpeg",
      fileName: file.name || "moment-image",
      sizeBytes: file.size,
      width: decoded.width,
      height: decoded.height,
      durationSeconds: null,
    };
  } catch {
    // A thumbnail is an optimisation; the original is still usable.
    return {
      type: "image",
      originalBlob: file,
      thumbnailBlob: null,
      mimeType: file.type || "image/jpeg",
      fileName: file.name || "moment-image",
      sizeBytes: file.size,
      width: decoded.width,
      height: decoded.height,
      durationSeconds: null,
    };
  } finally {
    decoded.close();
  }
}

async function videoPoster(
  file: File,
): Promise<{
  width: number;
  height: number;
  durationSeconds: number;
  thumbnailBlob: Blob | null;
}> {
  const url = URL.createObjectURL(file);
  const video = document.createElement("video");
  video.preload = "metadata";
  video.muted = true;
  video.playsInline = true;
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new Error("video metadata timeout")),
        12_000,
      );
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error("video decode failed"));
      };
    });

    const width = video.videoWidth || 0;
    const height = video.videoHeight || 0;
    const duration = Number.isFinite(video.duration) ? video.duration : 0;
    let thumbnailBlob: Blob | null = null;

    if (width > 0 && height > 0) {
      await new Promise<void>((resolve) => {
        let timer = 0;
        const finish = () => {
          window.clearTimeout(timer);
          resolve();
        };
        timer = window.setTimeout(finish, 3_000);
        video.onseeked = finish;
        try {
          video.currentTime = Math.min(0.12, duration > 0 ? duration / 2 : 0.1);
        } catch {
          finish();
        }
      });

      try {
        const scale = Math.min(
          1,
          MOMENT_MEDIA_CONFIG.thumbnailMaxWidth / Math.max(1, width),
          MOMENT_MEDIA_CONFIG.thumbnailMaxHeight / Math.max(1, height),
        );
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(width * scale));
        canvas.height = Math.max(1, Math.round(height * scale));
        const context = canvas.getContext("2d");
        if (context) {
          context.drawImage(video, 0, 0, canvas.width, canvas.height);
          thumbnailBlob = await new Promise<Blob | null>((resolve) => {
            canvas.toBlob(
              (blob) => resolve(blob),
              "image/jpeg",
              MOMENT_MEDIA_CONFIG.thumbnailQuality,
            );
          });
        }
      } catch {
        thumbnailBlob = null;
      }
    }

    return {
      width,
      height,
      durationSeconds: duration,
      thumbnailBlob,
    };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

export async function processMomentVideo(file: File): Promise<ProcessedMomentMedia> {
  if (!file.type.startsWith("video/")) {
    throw new MomentError(
      "MOMENT_MEDIA_TYPE_UNSUPPORTED",
      "请选择视频文件。",
    );
  }
  if (file.size > MOMENT_MEDIA_CONFIG.maxSingleVideoMB * 1024 * 1024) {
    throw new MomentError(
      "MOMENT_MEDIA_TOO_LARGE",
      `单个视频不能超过 ${MOMENT_MEDIA_CONFIG.maxSingleVideoMB}MB。`,
    );
  }

  let poster: Awaited<ReturnType<typeof videoPoster>>;
  try {
    poster = await videoPoster(file);
  } catch {
    throw new MomentError(
      "MOMENT_MEDIA_DECODE_FAILED",
      "视频无法读取，可能是格式不受支持或文件已损坏。",
    );
  }

  return {
    type: "video",
    originalBlob: file,
    thumbnailBlob: poster.thumbnailBlob,
    mimeType: file.type || "video/mp4",
    fileName: file.name || "moment-video",
    sizeBytes: file.size,
    width: poster.width,
    height: poster.height,
    durationSeconds: poster.durationSeconds,
  };
}

export function mediaErrorMessage(error: unknown): string {
  if (error instanceof MomentError) return error.message;
  if (isQuotaError(error)) {
    return "设备可用存储空间不足，照片暂时无法保存。";
  }
  return "照片处理失败，请换一张再试。";
}
