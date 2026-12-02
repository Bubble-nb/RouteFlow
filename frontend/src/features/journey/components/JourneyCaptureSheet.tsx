import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import { createPortal } from "react-dom";

import { Icon } from "../../../components/Icon";
import type { Moment, MomentLocation } from "../../../database/types";
import { cameraAccept } from "../../../lib/nativeCapture";
import { useFocusTrap } from "../../../lib/useFocusTrap";
import { useHardwareBack } from "../../../lib/useHardwareBack";
import { useSheetDismiss } from "../../../lib/useSheetDismiss";
import { useSheetDrag } from "../../../lib/useSheetDrag";
import { momentService } from "../../moments/services/momentService";
import {
  getCurrentLocationOnce,
  locationFromBrowser,
} from "../../moments/services/momentLocationService";
import { MOMENT_MEDIA_CONFIG } from "../../moments/utils/image";
import "../journey-capture.css";

interface JourneyCaptureSheetProps {
  open: boolean;
  journeyId: string | null;
  tripId?: string | null;
  fallbackLocation?: MomentLocation | null;
  onClose: () => void;
  onSaved: (moment: Moment) => void;
}

interface CaptureFile {
  file: File;
  url: string;
  type: "image" | "video";
}

function preciseTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(
    date.getDate(),
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function JourneyCaptureSheet({
  open,
  journeyId,
  tripId,
  fallbackLocation = null,
  onClose,
  onSaved,
}: JourneyCaptureSheetProps) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const photoRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLInputElement | null>(null);
  const libraryRef = useRef<HTMLInputElement | null>(null);
  const [capturedAt, setCapturedAt] = useState(() => new Date().toISOString());
  const [files, setFiles] = useState<CaptureFile[]>([]);
  const [text, setText] = useState("");
  const [location, setLocation] = useState<ReturnType<typeof locationFromBrowser> | null>(null);
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const photoAccept = cameraAccept("image");
  const videoAccept = cameraAccept("video");
  const { closing, dismiss } = useSheetDismiss(open, onClose, 340);
  useFocusTrap(open, sheetRef, { onEscape: dismiss });
  useHardwareBack(open, dismiss, 120);
  useSheetDrag({ open, sheetRef, onDismiss: dismiss, disabled: closing || saving });

  const filesRef = useRef(files);
  filesRef.current = files;

  const locate = async () => {
    setLocating(true);
    setLocationError(null);
    try {
      const result = await getCurrentLocationOnce();
      setLocation(locationFromBrowser(result));
    } catch (caught) {
      setLocationError(
        caught instanceof Error ? caught.message : "暂时拿不到当前位置。",
      );
    } finally {
      setLocating(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    setCapturedAt(new Date().toISOString());
    setText("");
    setFiles((current) => {
      current.forEach((item) => URL.revokeObjectURL(item.url));
      return [];
    });
    setError(null);
    setLocation(fallbackLocation);
    setLocationError(null);
    setSaving(false);
    setLocating(false);
    if (photoRef.current) photoRef.current.value = "";
    if (videoRef.current) videoRef.current.value = "";
    if (libraryRef.current) libraryRef.current.value = "";
    void locate();
    // Location is intentionally refreshed for every recording moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    return () => {
      filesRef.current.forEach((item) => URL.revokeObjectURL(item.url));
    };
  }, []);

  const addFiles = (list: FileList | null) => {
    if (!list || !open) return;
    setError(null);
    const next = [...files];
    for (const file of Array.from(list)) {
      const type = file.type.startsWith("video/") ? "video" : "image";
      if (
        (type === "image" && !file.type.startsWith("image/")) ||
        (type === "video" && file.size > MOMENT_MEDIA_CONFIG.maxSingleVideoMB * 1024 * 1024)
      ) {
        setError(
          type === "video"
            ? `单个视频不能超过 ${MOMENT_MEDIA_CONFIG.maxSingleVideoMB}MB。`
            : "请选择图片或视频文件。",
        );
        continue;
      }
      if (next.length >= MOMENT_MEDIA_CONFIG.maxImagesPerMoment) {
        setError(`最多添加 ${MOMENT_MEDIA_CONFIG.maxImagesPerMoment} 个照片或视频。`);
        break;
      }
      next.push({ file, url: URL.createObjectURL(file), type });
    }
    setFiles(next);
  };

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    addFiles(event.target.files);
    event.target.value = "";
  };

  const removeFile = (index: number) => {
    setFiles((current) => {
      const target = current[index];
      if (target) URL.revokeObjectURL(target.url);
      return current.filter((_, itemIndex) => itemIndex !== index);
    });
  };

  const save = async () => {
    if (!journeyId || saving) return;
    if (!location) {
      setError("正在获取当前位置；拿到位置后才能保存这次记录。");
      return;
    }
    if (!text.trim() && files.length === 0) {
      setError("写一句话，或添加一张照片/一段视频。");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const moment = await momentService.createAndSave({
        tripId: tripId ?? null,
        text: text.trim() || null,
        files: files.map((item) => item.file),
        occurredAt: capturedAt,
        location,
      });
      onSaved(moment);
      dismiss();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "保存失败，请稍后再试。");
      setSaving(false);
    }
  };

  if (!open) return null;

  return createPortal(
    <div className={`rf-capture ${closing ? "is-closing" : ""}`}>
      <button
        type="button"
        className="rf-capture__scrim"
        onClick={dismiss}
        aria-label="关闭"
      />
      <div className="rf-capture__sheet" ref={sheetRef} role="dialog" aria-modal="true" aria-label="记录此刻">
        <div className="rf-sheet__grab" data-sheet-handle>
          <span />
        </div>
        <header className="rf-capture__head" data-sheet-drag-zone>
          <div>
            <span className="rf-capture__eyebrow">循游 · 记录此刻</span>
            <h2>{preciseTime(capturedAt)}</h2>
          </div>
          <button type="button" className="rf-capture__close" onClick={dismiss} aria-label="关闭">
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="rf-capture__location">
          <span className="rf-capture__location-icon">
            <Icon name="location" size={17} />
          </span>
          <div>
            <strong>{locating ? "正在获取当前位置…" : location ? "当前位置" : "需要当前位置"}</strong>
            <span>
              {location
                ? `${location.accuracyMeters !== null ? `精度约 ${Math.round(location.accuracyMeters)} 米 · ` : ""}保存后会在这段轨迹上留下金色长剑标记`
                : locationError || "记录此刻只使用你此刻的真实位置"}
            </span>
          </div>
          {!locating && !location && (
            <button type="button" onClick={() => void locate()}>
              重试
            </button>
          )}
        </div>

        <div className="rf-capture__media-actions">
          <button type="button" onClick={() => photoRef.current?.click()} disabled={saving}>
            <Icon name="camera" size={21} />
            <span>拍照</span>
          </button>
          <button type="button" onClick={() => videoRef.current?.click()} disabled={saving}>
            <Icon name="video" size={21} />
            <span>录像</span>
          </button>
          <button type="button" onClick={() => libraryRef.current?.click()} disabled={saving}>
            <Icon name="photo" size={21} />
            <span>相册</span>
          </button>
        </div>
        <input ref={photoRef} type="file" accept={photoAccept} capture="environment" hidden onChange={onPick} />
        <input ref={videoRef} type="file" accept={videoAccept} capture="environment" hidden onChange={onPick} />
        <input ref={libraryRef} type="file" accept="image/*,video/*" multiple hidden onChange={onPick} />

        {files.length > 0 && (
          <div className="rf-capture__files">
            {files.map((item, index) => (
              <figure key={`${item.file.name}-${item.file.size}-${index}`} className="rf-capture__file">
                {item.type === "video" ? (
                  <video src={item.url} muted playsInline preload="metadata" />
                ) : (
                  <img src={item.url} alt="" />
                )}
                {item.type === "video" && <span className="rf-capture__video-badge">视频</span>}
                <button type="button" onClick={() => removeFile(index)} aria-label="移除">
                  <Icon name="close" size={12} />
                </button>
              </figure>
            ))}
          </div>
        )}

        <textarea
          className="rf-capture__text"
          value={text}
          onChange={(event) => setText(event.target.value)}
          maxLength={1000}
          rows={4}
          placeholder="此刻想留下什么？（可以不写）"
        />

        {error && <p className="rf-capture__error">{error}</p>}

        <button
          type="button"
          className="rf-capture__save"
          onClick={() => void save()}
          disabled={saving || !location}
        >
          {saving ? "保存中…" : "保存记录"}
        </button>
        <p className="rf-capture__hint">时间会精确到秒；照片和视频只保存在本机。</p>
      </div>
    </div>,
    document.body,
  );
}
