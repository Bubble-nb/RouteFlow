import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Icon } from "../../../components/Icon";
import type {
  Moment,
  MomentMedia,
  MomentMediaBlobRecord,
} from "../../../database/types";
import { useT } from "../../../lib/i18n";
import { useConfirm } from "../../dialogs/ConfirmDialog";
import { useFocusTrap } from "../../../lib/useFocusTrap";
import { useSheetDismiss } from "../../../lib/useSheetDismiss";
import { useSheetDrag } from "../../../lib/useSheetDrag";
import { useHardwareBack } from "../../../lib/useHardwareBack";
import type { Trip } from "../../../types/trip";
import { journalRepository } from "../../journals/repositories/journalRepository";
import { momentService } from "../services/momentService";
import { api } from "../../../services/api";
import { MomentImage } from "./MomentImage";
import { MomentVideo } from "./MomentVideo";

interface MomentDetailSheetProps {
  moment: Moment | null;
  trips: Trip[];
  onClose: () => void;
  onEdit: (moment: Moment) => void;
  onDeleted: (snapshot: {
    moment: Moment;
    media: MomentMedia[];
    blobs: MomentMediaBlobRecord[];
  }) => void;
}

function formatOccurredAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(date);
}

export function MomentDetailSheet({
  moment,
  trips,
  onClose,
  onEdit,
  onDeleted,
}: MomentDetailSheetProps) {
  const t = useT();
  const askConfirm = useConfirm();
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const [media, setMedia] = useState<MomentMedia[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lightboxId, setLightboxId] = useState<string | null>(null);
  const [resolvedPlace, setResolvedPlace] = useState<string | null>(null);
  const { closing, dismiss } = useSheetDismiss(Boolean(moment), onClose);
  useFocusTrap(Boolean(moment), sheetRef, { onEscape: dismiss });
  useSheetDrag({
    open: Boolean(moment),
    sheetRef,
    onDismiss: dismiss,
    disabled: closing,
  });
  useHardwareBack(Boolean(moment), dismiss, 140);

  useEffect(() => {
    if (!moment) return;
    setMedia([]);
    setError(null);
    setLightboxId(null);
    setResolvedPlace(null);
    momentService
      .getMediaList(moment.id)
      .then(setMedia)
      .catch(() => setMedia([]));
    const location = moment.location;
    if (location && !location.placeName && !location.address) {
      let active = true;
      void api
        .reverseGeocode({
          longitude: location.longitude,
          latitude: location.latitude,
        })
        .then((place) => {
          if (active) setResolvedPlace(place.placeName);
        })
        .catch(() => undefined);
      return () => {
        active = false;
      };
    }
  }, [moment]);

  if (!moment) return null;

  const trip = trips.find((item) => item.id === moment.tripId);
  const day = trip?.days.find((item) => item.id === moment.dayId);
  const stop = day?.stops.find((item) => item.id === moment.stopId);

  const remove = async () => {
    const journalIds = await journalRepository
      .listByMoment(moment.id)
      .catch(() => [] as string[]);
    const warning = journalIds.length
      ? `有 ${journalIds.length} 篇旅行日志引用了这条记录；删除后日志会显示为缺失，但不会删除日志里的其他内容。照片也会一起删除。`
      : t("删除这条 Moment？照片也会一起删除。");
    if (
      !(await askConfirm({
        title: "删除这条 Moment？",
        message: warning,
        confirmLabel: "删除",
        destructive: true,
      }))
    ) {
      return;
    }
    setDeleting(true);
    setError(null);
    try {
      const mediaList = await momentService.getMediaList(moment.id);
      const blobs = (
        await Promise.all(
          mediaList.map((item) => momentService.getMediaBlob(item.id)),
        )
      ).filter((item): item is MomentMediaBlobRecord => Boolean(item));
      await momentService.deleteMoment(moment.id);
      onDeleted({ moment, media: mediaList, blobs });
      onClose();
    } catch {
      setError(t("删除失败，请稍后再试。"));
      setDeleting(false);
    }
  };

  return createPortal(
    <div className={`rf-record-modal ${closing ? "is-closing" : ""}`} role="dialog" aria-modal="true" aria-label={t("Moment 详情")}>
      <button
        type="button"
        className="rf-record-modal__scrim"
        onClick={dismiss}
        aria-label={t("关闭")}
      />
      <div className="rf-record-sheet rf-moment-detail" ref={sheetRef}>
        <div className="rf-sheet__grab" data-sheet-handle>
          <span />
        </div>
        <header className="rf-record-sheet__head" data-sheet-drag-zone>
          <button
            type="button"
            className="rf-record-sheet__close"
            onClick={dismiss}
            aria-label={t("关闭")}
          >
            <Icon name="close" size={18} />
          </button>
          <span>{moment.status === "draft" ? t("未完成记录") : t("Moment")}</span>
          <button
            type="button"
            className="rf-record-sheet__save"
            onClick={() => onEdit(moment)}
          >
            {t("编辑")}
          </button>
        </header>
        <div className="rf-record-sheet__body">
          <div className="rf-moment-detail__meta">
            <strong>{formatOccurredAt(moment.occurredAt)}</strong>
          </div>

          {media.length > 0 && (
            <div className="rf-moment-detail__gallery">
              {media.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="rf-moment-detail__photo"
                  onClick={() => setLightboxId(item.id)}
                >
                  {item.type === "video" ? (
                    <MomentVideo mediaId={item.id} variant="thumbnail" />
                  ) : (
                    <MomentImage mediaId={item.id} variant="original" alt="" />
                  )}
                </button>
              ))}
            </div>
          )}

          {moment.text && <p className="rf-moment-detail__text">{moment.text}</p>}

          {(trip || stop) && (
            <div className="rf-moment-detail__links">
              {trip && (
                <span>
                  <Icon name="route" size={14} />
                  {trip.title}
                  {day ? ` · Day ${day.dayNumber}` : ""}
                  {stop ? ` · ${stop.name}` : ""}
                </span>
              )}
            </div>
          )}

          {moment.location && (
            <div className="rf-moment-detail__location">
              <Icon name="location" size={16} />
              <span>
                {moment.location.placeName ||
                  resolvedPlace ||
                  moment.location.address ||
                  "位置已记录"}
                {moment.location.placeName &&
                moment.location.address &&
                moment.location.address !== moment.location.placeName
                  ? ` · ${moment.location.address}`
                  : ""}
              </span>
            </div>
          )}

          {error && <p className="rf-record-sheet__error">{error}</p>}

          <div className="rf-moment-detail__actions">
            <button
              type="button"
              className="rf-moment-detail__delete"
              onClick={() => void remove()}
              disabled={deleting}
            >
              <Icon name="trash" size={16} />
              {deleting ? t("删除中…") : t("删除")}
            </button>
          </div>
        </div>
      </div>
      {lightboxId && (
        <div className="rf-moment-lightbox" role="dialog" aria-modal="true" aria-label={t("照片")}>
          <button
            type="button"
            className="rf-moment-lightbox__scrim"
            onClick={() => setLightboxId(null)}
            aria-label={t("关闭")}
          />
          {media.find((item) => item.id === lightboxId)?.type === "video" ? (
            <MomentVideo mediaId={lightboxId} variant="original" />
          ) : (
            <MomentImage mediaId={lightboxId} variant="original" alt="" />
          )}
          <button
            type="button"
            className="rf-moment-lightbox__close"
            onClick={() => setLightboxId(null)}
            aria-label={t("关闭")}
          >
            <Icon name="close" size={20} />
          </button>
        </div>
      )}
    </div>,
    document.body,
  );
}
