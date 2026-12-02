import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { createPortal } from "react-dom";

import { Icon } from "../../../components/Icon";
import type { Folder, Moment, MomentLocation } from "../../../database/types";
import { wgs84PointToGcj } from "../../../lib/geolocation";
import { useT } from "../../../lib/i18n";
import { cameraAccept } from "../../../lib/nativeCapture";
import { useFocusTrap } from "../../../lib/useFocusTrap";
import { useSheetDrag } from "../../../lib/useSheetDrag";
import { useHardwareBack } from "../../../lib/useHardwareBack";
import type { Trip } from "../../../types/trip";
import { api } from "../../../services/api";
import { FolderPickerSheet } from "../../collections/components/FolderPickerSheet";
import { folderRepository } from "../../collections/repositories/folderRepository";
import { MomentError } from "../errors";
import { momentService } from "../services/momentService";
import { setMomentVisibility } from "../services/publicRecordService";
import {
  getCurrentLocationOnce,
  locationFromBrowser,
} from "../services/momentLocationService";
import { mediaErrorMessage } from "../utils/image";
import { MomentMediaTile } from "./MomentMediaTile";
import { MomentLocationPicker } from "./MomentLocationPicker";

export interface MomentComposerContext {
  tripId?: string | null;
  dayId?: string | null;
  stopId?: string | null;
}

interface MomentComposerProps {
  open: boolean;
  trips: Trip[];
  context?: MomentComposerContext;
  initialMoment?: Moment | null;
  onClose: () => void;
  onSaved: (moment: Moment) => void;
}

function toTimeInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function inputToIso(value: string): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function MomentComposer({
  open,
  trips,
  context,
  initialMoment,
  onClose,
  onSaved,
}: MomentComposerProps) {
  const t = useT();
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLInputElement | null>(null);
  const libraryRef = useRef<HTMLInputElement | null>(null);
  const draftIdRef = useRef<string | null>(null);
  const currentMomentRef = useRef<Moment | null>(null);
  const skipAutosaveRef = useRef(false);
  const [text, setText] = useState("");
  const [occurredAt, setOccurredAt] = useState(new Date().toISOString());
  const [timeEdited, setTimeEdited] = useState(false);
  const [location, setLocation] = useState<MomentLocation | null>(null);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [folderName, setFolderName] = useState("");
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [tripId, setTripId] = useState("");
  const [dayId, setDayId] = useState("");
  const [stopId, setStopId] = useState("");
  const [mediaIds, setMediaIds] = useState<string[]>([]);
  const [isPublic, setIsPublic] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [locating, setLocating] = useState(false);
  const [mapPickerOpen, setMapPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draftState, setDraftState] = useState<"idle" | "draft" | "saved">("idle");
  const [closing, setClosing] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const mode = initialMoment?.status === "saved" ? "edit" : "capture";
  const photoAccept = cameraAccept("image");
  const videoAccept = cameraAccept("video");

  const selectedTrip = useMemo(
    () => trips.find((trip) => trip.id === tripId) ?? null,
    [trips, tripId],
  );
  const selectedDay = selectedTrip?.days.find((day) => day.id === dayId) ?? null;
  const selectedStop = selectedDay?.stops.find((stop) => stop.id === stopId) ?? null;
  const hasContent = Boolean(text.trim() || mediaIds.length > 0);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setSaving(false);
    setProcessing(false);
    setLocating(false);
    setMapPickerOpen(false);
    setFolderPickerOpen(false);
    setFolderName("");
    setClosing(false);
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    setDraftState(initialMoment?.status === "draft" ? "draft" : "idle");
    draftIdRef.current = initialMoment?.id ?? null;
    currentMomentRef.current = initialMoment ?? null;
    skipAutosaveRef.current = true;
    if (initialMoment) {
      setText(initialMoment.text ?? "");
      setOccurredAt(initialMoment.occurredAt);
      setTimeEdited(initialMoment.timeSource === "user_edited");
      setLocation(initialMoment.location);
      setFolderId(initialMoment.folderId ?? null);
      setTripId(initialMoment.tripId ?? "");
      setDayId(initialMoment.dayId ?? "");
      setStopId(initialMoment.stopId ?? "");
      setMediaIds(initialMoment.mediaIds);
      setIsPublic(initialMoment.visibility === "public");
      setDraftState(initialMoment.status === "saved" ? "saved" : "draft");
      momentService
        .getMediaList(initialMoment.id)
        .then((media) => {
          if (open) setMediaIds(media.map((item) => item.id));
        })
        .catch(() => undefined);
    } else {
      const timestamp = new Date().toISOString();
      setText("");
      setOccurredAt(timestamp);
      setTimeEdited(false);
      setLocation(null);
      setFolderId(null);
      setTripId(context?.tripId ?? "");
      setDayId(context?.dayId ?? "");
      setStopId(context?.stopId ?? "");
      setMediaIds([]);
      setIsPublic(false);
      draftIdRef.current = null;
      currentMomentRef.current = null;
      setDraftState("idle");
    }
    const timer = window.setTimeout(() => {
      skipAutosaveRef.current = false;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open, initialMoment, context?.tripId, context?.dayId, context?.stopId]);

  useEffect(() => {
    return () => {
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const destination = initialMoment
      ? folderRepository.resolveTarget(
          "PLACE_COLLECTION",
          initialMoment.folderId ?? null,
        )
      : folderRepository.resolveDefault("PLACE_COLLECTION");
    void destination
      .then((folder) => {
        if (!alive) return;
        setFolderId((current) => current ?? folder.id);
        setFolderName((current) => current || folder.name);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [open, initialMoment?.folderId]);

  const finishClose = () => {
    if (closing) return;
    setClosing(true);
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      onClose();
    }, 300);
  };

  const buildInput = (files?: File[]) => ({
    id: draftIdRef.current,
    text,
    occurredAt: timeEdited ? occurredAt : undefined,
    tripId: tripId || null,
    dayId: dayId || null,
    stopId: stopId || null,
    location,
    folderId,
    files,
  });

  const flushDraft = async (): Promise<Moment | null> => {
    if (!hasContent && !draftIdRef.current) return null;
    if (mode === "edit") return currentMomentRef.current;
    const moment = await momentService.saveDraft(buildInput());
    draftIdRef.current = moment.id;
    currentMomentRef.current = moment;
    setMediaIds(moment.mediaIds);
    setDraftState("draft");
    return moment;
  };

  // Text/context/time changes are autosaved as a draft after a short pause.
  useEffect(() => {
    if (!open || mode === "edit" || skipAutosaveRef.current) return;
    if (!text.trim() && mediaIds.length === 0) return;
    const timer = window.setTimeout(() => {
      if (!open || skipAutosaveRef.current) return;
      void (async () => {
        try {
          const moment = await momentService.saveDraft({
            id: draftIdRef.current,
            text,
            occurredAt: timeEdited ? occurredAt : undefined,
            tripId: tripId || null,
            dayId: dayId || null,
            stopId: stopId || null,
            location,
            folderId,
          });
          draftIdRef.current = moment.id;
          currentMomentRef.current = moment;
          setDraftState("draft");
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : t("草稿保存失败"));
        }
      })();
    }, 520);
    return () => window.clearTimeout(timer);
  }, [
    open,
    mode,
    text,
    occurredAt,
    timeEdited,
    location,
    tripId,
    dayId,
    stopId,
    folderId,
    mediaIds.length,
  ]);

  // Pause the composer trap while a nested picker owns focus; otherwise both
  // dialogs receive Escape/Tab and the picker can appear non-interactive.
  useFocusTrap(open && !folderPickerOpen && !mapPickerOpen, sheetRef, {
    initialFocus: textareaRef,
    onEscape: () => {
      void closeComposer();
    },
  });
  useSheetDrag({
    open,
    sheetRef,
    onDismiss: () => {
      void closeComposer();
    },
    disabled: closing || saving || processing,
  });
  useHardwareBack(open, () => void closeComposer(), 140);

  if (!open) return null;

  const addPhotos = async (files: File[]) => {
    if (files.length === 0 || processing) return;
    setProcessing(true);
    setError(null);
    try {
      const moment = await momentService.saveDraft(buildInput(files));
      draftIdRef.current = moment.id;
      currentMomentRef.current = moment;
      setMediaIds(moment.mediaIds);
      setDraftState(mode === "edit" ? "saved" : "draft");
      if (mode === "edit") {
        await momentService.finalizeDraft(moment.id);
      }
    } catch (caught) {
      setError(
        caught instanceof MomentError ? caught.message : mediaErrorMessage(caught),
      );
    } finally {
      setProcessing(false);
    }
  };

  const onPickFiles = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    void addPhotos(files);
  };

  const removeMedia = async (mediaId: string) => {
    if (!draftIdRef.current || !currentMomentRef.current) return;
    setProcessing(true);
    try {
      const next = await momentService.removeMedia(currentMomentRef.current, mediaId);
      currentMomentRef.current = next;
      setMediaIds(next.mediaIds);
    } catch {
      setError(t("图片删除失败，请稍后再试。"));
    } finally {
      setProcessing(false);
    }
  };

  const applyLocation = async (base: MomentLocation) => {
    setLocation(base);
    try {
      // AMap reverse geocoding expects GCJ-02; stored Moment locations keep
      // the browser's original WGS84 coordinates.
      const geocodePoint =
        base.coordinateSystem === "WGS84" ? wgs84PointToGcj(base) : base;
      const place = await api.reverseGeocode({
        longitude: geocodePoint.longitude,
        latitude: geocodePoint.latitude,
      });
      setLocation((current) => {
        if (
          !current ||
          current.longitude !== base.longitude ||
          current.latitude !== base.latitude
        ) {
          return current;
        }
        return {
          ...current,
          placeName: place.placeName,
          address: place.address,
        };
      });
    } catch {
      // Coordinates remain private; if reverse geocoding is unavailable the UI
      // still says "已添加位置" instead of exposing raw coordinates.
    }
  };

  const addCurrentLocation = async () => {
    setLocating(true);
    setError(null);
    try {
      const result = await getCurrentLocationOnce();
      await applyLocation(locationFromBrowser(result));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("位置未添加"));
    } finally {
      setLocating(false);
    }
  };

  async function save() {
    if (!text.trim() && mediaIds.length === 0) {
      setError(t("写一句话或添加一张照片后再保存。"));
      return;
    }
    setSaving(true);
    setError(null);
    try {
      let saved: Moment;
      if (mode === "edit" && draftIdRef.current) {
        saved = await momentService.updateMoment(draftIdRef.current, {
          text,
          occurredAt: timeEdited ? occurredAt : undefined,
          occurredAtEdited: timeEdited,
          location,
          tripId: tripId || null,
          dayId: dayId || null,
          stopId: stopId || null,
          folderId: folderId ?? undefined,
        });
      } else {
        const draft = await flushDraft();
        if (draft) {
          saved = await momentService.finalizeDraft(draft.id);
        } else {
          saved = await momentService.createAndSave({
            text,
            occurredAt: timeEdited ? occurredAt : undefined,
            tripId: tripId || null,
            dayId: dayId || null,
            stopId: stopId || null,
            location,
            folderId,
          });
        }
      }
      if (isPublic !== (saved.visibility === "public")) {
        saved = await setMomentVisibility(saved, isPublic);
      }
      draftIdRef.current = saved.id;
      currentMomentRef.current = saved;
      setDraftState("saved");
      onSaved(saved);
      finishClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("保存失败，请稍后再试。"));
      setSaving(false);
    }
  }

  async function closeComposer() {
    if (saving || processing) return;
    setSaving(true);
    try {
      if (mode === "edit" && draftIdRef.current) {
        await momentService.updateMoment(draftIdRef.current, {
          text,
          occurredAt: timeEdited ? occurredAt : undefined,
          occurredAtEdited: timeEdited,
          location,
          tripId: tripId || null,
          dayId: dayId || null,
          stopId: stopId || null,
          folderId: folderId ?? undefined,
        });
      } else if (hasContent || draftIdRef.current) {
        await flushDraft();
      }
      finishClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("草稿保存失败"));
      setSaving(false);
    }
  }

  return createPortal(
    <div
      className={`rf-record-modal ${closing ? "is-closing" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label={t("记录 Moment")}
    >
      <button
        type="button"
        className="rf-record-modal__scrim"
        onClick={() => void closeComposer()}
        aria-label={t("关闭")}
      />
      <div className="rf-record-sheet rf-moment-composer" ref={sheetRef}>
        <div className="rf-sheet__grab" data-sheet-handle>
          <span />
        </div>
        <header className="rf-record-sheet__head" data-sheet-drag-zone>
          <button
            type="button"
            className="rf-record-sheet__close"
            onClick={() => void closeComposer()}
            aria-label={t("关闭")}
          >
            <Icon name="close" size={18} />
          </button>
          <span>{mode === "edit" ? t("编辑 Moment") : t("记录 Moment")}</span>
          <button
            type="button"
            className="rf-record-sheet__save"
            onClick={() => void save()}
            disabled={saving || processing || locating}
          >
            {saving ? t("保存中…") : t("保存")}
          </button>
        </header>

        <div className="rf-record-sheet__body">
          <div
            className={`rf-moment-media-grid ${
              mediaIds.length === 0
                ? "is-empty"
                : mediaIds.length === 1
                  ? "is-single"
                  : ""
            }`}
          >
            {mediaIds.map((id) => (
              <figure key={id} className="rf-moment-media-item">
                <MomentMediaTile mediaId={id} variant="thumbnail" alt="" />
                <button
                  type="button"
                  onClick={() => void removeMedia(id)}
                  aria-label={t("移除照片")}
                  disabled={processing}
                >
                  <Icon name="close" size={13} />
                </button>
              </figure>
            ))}
            <div className="rf-moment-media-actions">
              <button type="button" onClick={() => cameraRef.current?.click()} disabled={processing}>
                <Icon name="camera" size={20} />
                <span>{processing ? t("处理中…") : t("拍照")}</span>
              </button>
              <button type="button" onClick={() => videoRef.current?.click()} disabled={processing}>
                <Icon name="video" size={20} />
                <span>{processing ? t("处理中…") : t("录像")}</span>
              </button>
              <button type="button" onClick={() => libraryRef.current?.click()} disabled={processing}>
                <Icon name="photo" size={20} />
                <span>{t("相册")}</span>
              </button>
            </div>
          </div>
          <input
            ref={cameraRef}
            type="file"
            accept={photoAccept}
            capture="environment"
            hidden
            onChange={onPickFiles}
          />
          <input
            ref={videoRef}
            type="file"
            accept={videoAccept}
            capture="environment"
            hidden
            onChange={onPickFiles}
          />
          <input
            ref={libraryRef}
            type="file"
            accept="image/*,video/*"
            multiple
            hidden
            onChange={onPickFiles}
          />

          <textarea
            ref={textareaRef}
            className="rf-moment-composer__text"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={t("写下此刻……")}
            rows={5}
            maxLength={4000}
          />

          <div className="rf-record-field">
            <span>{t("收藏到")}</span>
            <button
              type="button"
              className="rf-moment-folder-field"
              onClick={() => setFolderPickerOpen(true)}
            >
              <Icon name="folder" size={17} />
              <span>{folderName || t("选择文件夹")}</span>
              <Icon name="chevronRight" size={16} />
            </button>
          </div>

          <label className="rf-record-field">
            <span>{t("发生时间")}</span>
            <input
              type="datetime-local"
              value={toTimeInput(occurredAt)}
              onChange={(event) => {
                const iso = inputToIso(event.target.value);
                if (iso) {
                  setOccurredAt(iso);
                  setTimeEdited(true);
                }
              }}
            />
          </label>

          <div className="rf-record-field">
            <span>{t("关联旅行")}</span>
            <div className="rf-record-chips" role="group" aria-label={t("关联旅行")}>
              <button
                type="button"
                className={!tripId ? "is-active" : ""}
                aria-pressed={!tripId}
                onClick={() => {
                  setTripId("");
                  setDayId("");
                  setStopId("");
                }}
              >
                {t("不关联旅行")}
              </button>
              {trips.map((trip) => (
                <button
                  key={trip.id}
                  type="button"
                  className={tripId === trip.id ? "is-active" : ""}
                  aria-pressed={tripId === trip.id}
                  onClick={() => {
                    setTripId(trip.id);
                    setDayId("");
                    setStopId("");
                  }}
                >
                  {trip.title}
                </button>
              ))}
            </div>
            {trips.length === 0 && (
              <small className="rf-record-chips__empty">
                {t("还没有旅程；先在首页新建或导入一段行程，再回来关联。")}
              </small>
            )}
          </div>

          {selectedTrip && selectedTrip.days.length > 0 && (
            <div className="rf-record-field">
              <span>{t("关联日期")}</span>
              <div className="rf-record-chips" role="group" aria-label={t("关联日期")}>
                <button
                  type="button"
                  className={!dayId ? "is-active" : ""}
                  aria-pressed={!dayId}
                  onClick={() => {
                    setDayId("");
                    setStopId("");
                  }}
                >
                  {t("不关联日期")}
                </button>
                {selectedTrip.days.map((day) => (
                  <button
                    key={day.id}
                    type="button"
                    className={dayId === day.id ? "is-active" : ""}
                    aria-pressed={dayId === day.id}
                    onClick={() => {
                      setDayId(day.id);
                      setStopId("");
                    }}
                  >
                    Day {day.dayNumber}
                    {day.title ? ` · ${day.title}` : ""}
                  </button>
                ))}
              </div>
            </div>
          )}

          {selectedDay && selectedDay.stops.length > 0 && (
            <div className="rf-record-field">
              <span>{t("关联地点")}</span>
              <div className="rf-record-chips" role="group" aria-label={t("关联地点")}>
                <button
                  type="button"
                  className={!stopId ? "is-active" : ""}
                  aria-pressed={!stopId}
                  onClick={() => setStopId("")}
                >
                  {t("不关联地点")}
                </button>
                {selectedDay.stops.map((stop) => (
                  <button
                    key={stop.id}
                    type="button"
                    className={stopId === stop.id ? "is-active" : ""}
                    aria-pressed={stopId === stop.id}
                    onClick={() => setStopId(stop.id)}
                  >
                    {stop.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="rf-record-location">
            <div>
              <span>{t("位置")}</span>
              <strong>
                {location
                  ? location.placeName || t("已添加位置")
                  : t("可选，默认不记录位置")}
              </strong>
              {location && (
                <small>
                  {location.address ||
                    location.placeName ||
                    t("位置已保存在本机")}
                </small>
              )}
              {location && location.accuracyMeters != null && (
                <small>
                  {t("定位精度约 {n} 米").replace(
                    "{n}",
                    String(Math.round(location.accuracyMeters)),
                  )}
                  {location.accuracyMeters > 50 ? t("，可在地图选点校准") : ""}
                </small>
              )}
            </div>
            <div className="rf-moment-location-actions">
              <button
                type="button"
                className="liquid-glass-light"
                onClick={() => void addCurrentLocation()}
                disabled={locating}
              >
                <Icon name="location" size={16} />
                {locating ? t("定位中…") : location ? t("重新获取") : t("当前位置")}
              </button>
              <button
                type="button"
                className="liquid-glass-light"
                onClick={() => setMapPickerOpen(true)}
              >
                <Icon name="map" size={16} />
                {t("地图选点")}
              </button>
              {location && (
                <button
                  type="button"
                  className="liquid-glass-light"
                  onClick={() => setLocation(null)}
                >
                  <Icon name="close" size={16} />
                  {t("移除")}
                </button>
              )}
            </div>
          </div>

          <div className="rf-moment-visibility">
            <div className="rf-moment-visibility__copy">
              <span
                className={`rf-moment-visibility__icon ${
                  isPublic ? "is-public" : ""
                }`}
              >
                <Icon name={isPublic ? "globe" : "eyeOff"} size={17} />
              </span>
              <div>
                <strong>
                  {isPublic ? t("公开到主页") : t("仅自己可见")}
                </strong>
                <small>
                  {isPublic
                    ? t("会显示在你的公开主页")
                    : t("只保存在这台设备")}
                </small>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={isPublic}
              aria-label={t("公开到主页")}
              className={`rf-switch ${isPublic ? "is-on" : ""}`}
              onClick={() => setIsPublic((value) => !value)}
              disabled={saving || processing}
            >
              <span />
            </button>
          </div>
          {selectedStop && (
            <p className="rf-record-sheet__trip">
              {t("关联地点")} · {selectedStop.name}
            </p>
          )}
          {draftState === "draft" && hasContent && (
            <p className="rf-moment-draft-state">{t("已自动保存草稿")}</p>
          )}
          {error && <p className="rf-record-sheet__error">{error}</p>}
        </div>
      </div>
      <MomentLocationPicker
        open={mapPickerOpen}
        onClose={() => setMapPickerOpen(false)}
        onSelect={(selected) => void applyLocation(selected)}
      />
      <FolderPickerSheet
        open={folderPickerOpen}
        type="PLACE_COLLECTION"
        selectedId={folderId}
        title={t("收藏到")}
        onClose={() => setFolderPickerOpen(false)}
        onSelect={(folder: Folder) => {
          setFolderId(folder.id);
          setFolderName(folder.name);
        }}
      />
    </div>,
    document.body,
  );
}
