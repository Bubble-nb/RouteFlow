export type MomentErrorCode =
  | "MOMENT_TEXT_EMPTY"
  | "MOMENT_MEDIA_EMPTY"
  | "MOMENT_MEDIA_TYPE_UNSUPPORTED"
  | "MOMENT_MEDIA_TOO_LARGE"
  | "MOMENT_MEDIA_TOO_MANY"
  | "MOMENT_MEDIA_DECODE_FAILED"
  | "MOMENT_MEDIA_SAVE_FAILED"
  | "MOMENT_SAVE_FAILED"
  | "MOMENT_NOT_FOUND"
  | "MOMENT_RELATION_INVALID"
  | "MOMENT_LOCATION_UNAVAILABLE"
  | "MOMENT_LOCATION_PERMISSION_DENIED"
  | "MOMENT_LOCATION_TIMEOUT"
  | "MOMENT_COORDINATE_INVALID"
  | "MOMENT_STORAGE_QUOTA_EXCEEDED"
  | "MOMENT_EXPORT_FAILED"
  | "MOMENT_IMPORT_FAILED"
  | "MOMENT_MEDIA_MISSING";

export class MomentError extends Error {
  readonly code: MomentErrorCode;

  constructor(code: MomentErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "MomentError";
    this.code = code;
  }
}

export function isQuotaError(error: unknown): boolean {
  return (
    error instanceof DOMException &&
    (error.name === "QuotaExceededError" || error.name === "NS_ERROR_DOM_QUOTA_REACHED")
  );
}
