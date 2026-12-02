import { useEffect, useRef, useState, type ChangeEvent } from "react";

import { compressImage } from "../features/import/compressImage";
import { useT } from "../lib/i18n";
import { useFocusTrap } from "../lib/useFocusTrap";
import { createId } from "../lib/id";
import { storage } from "../services/storage";
import type { JournalEntry, JournalMood } from "../types/journal";
import type { Trip } from "../types/trip";
import { Icon } from "./Icon";

const MOODS: { value: JournalMood; label: string }[] = [
  { value: "calm", label: "平静" },
  { value: "joy", label: "开心" },
  { value: "tired", label: "疲惫" },
  { value: "wonder", label: "惊喜" },
];

interface RecordComposerProps {
  open: boolean;
  trips: Trip[];
  onClose: () => void;
  onSaved: (entry: JournalEntry) => void;
}

export function RecordComposer({
  open,
  trips,
  onClose,
  onSaved,
}: RecordComposerProps) {
  const t = useT();
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [mood, setMood] = useState<JournalMood>("calm");
  const [tripId, setTripId] = useState("");
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [compressing, setCompressing] = useState(false);
  const [location, setLocation] = useState<JournalEntry["location"]>(null);
  const [locating, setLocating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const photoRef = useRef<HTMLInputElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  useFocusTrap(open, sheetRef, { onEscape: onClose });

  useEffect(() => {
    if (!open) return;
    setTitle("");
    setText("");
    setMood("calm");
    setTripId("");
    setPhoto(null);
    setPreview(null);
    setLocation(null);
    setError(null);
    setSaving(false);
    setCompressing(false);
  }, [open]);

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  if (!open) return null;

  const addPhoto = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("请选择图片文件。");
      return;
    }
    setCompressing(true);
    setError(null);
    try {
      const compressed = await compressImage(file);
      setPhoto(compressed);
      setPreview((current) => {
        if (current) URL.revokeObjectURL(current);
        return URL.createObjectURL(compressed);
      });
    } catch {
      setError("图片读取失败，请换一张。");
    } finally {
      setCompressing(false);
    }
  };

  const locate = () => {
    if (!window.isSecureContext) {
      setError("定位需要 HTTPS 或 localhost；局域网 HTTP 下暂不可用。");
      return;
    }
    if (!navigator.geolocation) {
      setError("当前浏览器不支持定位。");
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocation({
          name: "当前位置",
          longitude: position.coords.longitude,
          latitude: position.coords.latitude,
          coordinateSystem: "GCJ-02",
        });
        setLocating(false);
      },
      () => {
        setLocating(false);
        setError("没有拿到当前位置，请检查定位权限。");
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 },
    );
  };

  const save = async () => {
    if (!title.trim() && !text.trim() && !photo) {
      setError("写一点文字，或放一张照片。");
      return;
    }
    setSaving(true);
    setError(null);
    const entry: JournalEntry = {
      id: `journal-${createId()}`,
      schemaVersion: 1,
      tripId: tripId || null,
      title: title.trim() || "旅行记录",
      text: text.trim(),
      mood,
      createdAt: new Date().toISOString(),
      photo: photo ?? null,
      location,
    };
    try {
      await storage.saveJournalEntry(entry);
      onSaved(entry);
      onClose();
    } catch {
      setError("保存失败，请稍后再试。");
      setSaving(false);
    }
  };

  const tripName = trips.find((trip) => trip.id === tripId)?.title;

  return (
    <div className="rf-record-modal" role="dialog" aria-modal="true" aria-label={t("新建记录")}>
      <button
        type="button"
        className="rf-record-modal__scrim"
        onClick={onClose}
        aria-label={t("关闭")}
      />
      <div className="rf-record-sheet" ref={sheetRef}>
        <header className="rf-record-sheet__head">
          <button
            type="button"
            className="rf-record-sheet__close"
            onClick={onClose}
            aria-label={t("关闭")}
          >
            <Icon name="close" size={18} />
          </button>
          <span>{t("新建记录")}</span>
          <button
            type="button"
            className="rf-record-sheet__save"
            onClick={() => void save()}
            disabled={saving || compressing}
          >
            {saving ? t("保存中…") : t("保存")}
          </button>
        </header>

        <div className="rf-record-sheet__body">
          <button
            type="button"
            className={`rf-record-photo ${preview ? "has-photo" : ""}`}
            onClick={() => photoRef.current?.click()}
          >
            {preview ? (
              <img src={preview} alt="" />
            ) : (
              <>
                <span className="rf-record-photo__icon">
                  <Icon name={compressing ? "photo" : "camera"} size={26} />
                </span>
                <strong>{compressing ? t("压缩中…") : t("添加照片")}</strong>
                <span>{t("从相册选择，或直接拍摄")}</span>
              </>
            )}
          </button>
          <input
            ref={photoRef}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={(event) => void addPhoto(event)}
          />

          <input
            className="rf-record-sheet__title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder={t("给这段旅行起个名字")}
            maxLength={60}
          />
          <textarea
            className="rf-record-sheet__text"
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={t("写下此刻看到、听到或想到的…")}
            rows={5}
            maxLength={4000}
          />

          <div className="rf-record-sheet__moods" role="group" aria-label={t("心情")}>
            {MOODS.map((item) => (
              <button
                key={item.value}
                type="button"
                className={mood === item.value ? "is-active" : ""}
                aria-pressed={mood === item.value}
                onClick={() => setMood(item.value)}
              >
                {t(item.label)}
              </button>
            ))}
          </div>

          <label className="rf-record-field">
            <span>{t("关联旅程")}</span>
            <select value={tripId} onChange={(event) => setTripId(event.target.value)}>
              <option value="">{t("不关联旅程")}</option>
              {trips.map((trip) => (
                <option key={trip.id} value={trip.id}>
                  {trip.title}
                </option>
              ))}
            </select>
          </label>

          <div className="rf-record-location">
            <div>
              <span>{t("位置")}</span>
              <strong>
                {location
                  ? location.name
                  : t("默认不记录位置，需要时再获取")}
              </strong>
              {location && (
                <small>
                  {location.latitude.toFixed(5)}, {location.longitude.toFixed(5)}
                </small>
              )}
            </div>
            <button type="button" onClick={locate} disabled={locating}>
              <Icon name="location" size={16} />
              {locating ? t("定位中…") : location ? t("重新获取") : t("获取位置")}
            </button>
          </div>

          <p className="rf-record-sheet__privacy">
            {t("只保存在这台设备，不会自动上传。")}
          </p>
          {tripName && (
            <p className="rf-record-sheet__trip">
              {t("将归入")} · {tripName}
            </p>
          )}
          {error && <p className="rf-record-sheet__error">{error}</p>}
        </div>
      </div>
    </div>
  );
}
