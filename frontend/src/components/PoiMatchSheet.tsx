import { useEffect, useRef, useState } from "react";

import { MomentLocationPicker } from "../features/moments/components/MomentLocationPicker";
import { useFluidMorph } from "../lib/fluidMorph";
import { useT } from "../lib/i18n";
import { useFocusTrap } from "../lib/useFocusTrap";
import { useSheetDrag } from "../lib/useSheetDrag";
import { ApiError, api } from "../services/api";
import type { PoiCandidate } from "../types/api";
import type { InformationSource, TransportMode } from "../types/trip";
import { Icon } from "./Icon";

export interface MatchStopDetails {
  name: string;
  address: string | null;
  arrivalTime: string | null;
  stayMinutes: number | null;
  transportToNext: TransportMode;
  required: boolean;
  optional: boolean;
  notes: string;
  informationSource: InformationSource;
  dayIndex: number;
  dayCount: number;
  indexInDay: number;
  dayStopCount: number;
}

type MatchStopPatch = Partial<
  Pick<
    MatchStopDetails,
    | "name"
    | "address"
    | "arrivalTime"
    | "stayMinutes"
    | "transportToNext"
    | "required"
    | "optional"
    | "notes"
  >
>;

interface PoiMatchSheetProps {
  open: boolean;
  stopName: string;
  initialCity: string;
  candidates: PoiCandidate[];
  selected: PoiCandidate | null;
  onClose: () => void;
  onSelect: (candidate: PoiCandidate) => void;
  onSkip: () => void;
  onManualLocation?: (coordinates: {
    longitude: number;
    latitude: number;
  }) => void;
  details?: MatchStopDetails | null;
  onDetailsChange?: (patch: MatchStopPatch) => void;
  onMoveToDay?: (dayIndex: number) => void;
  onMoveInDay?: (direction: -1 | 1) => void;
}

function matchError(caught: unknown): string {
  if (caught instanceof ApiError) {
    if (caught.code === "POI_NOT_FOUND") return "没有搜到匹配地点，换个关键词试试。";
    if (
      caught.code === "AMAP_RATE_LIMITED" ||
      caught.code === "AMAP_QUOTA_EXCEEDED"
    ) {
      return "搜索有点忙，稍后再试。";
    }
    return "暂时没搜到地点，稍后再试。";
  }
  return "暂时没搜到地点，稍后再试。";
}

export function PoiMatchSheet({
  open,
  stopName,
  initialCity,
  candidates,
  selected,
  onClose,
  onSelect,
  onSkip,
  onManualLocation,
  details,
  onDetailsChange,
  onMoveToDay,
  onMoveInDay,
}: PoiMatchSheetProps) {
  const t = useT();
  const panelRef = useRef<HTMLDivElement | null>(null);
  useFluidMorph(open, panelRef, { radius: 28, duration: 560 });
  useFocusTrap(open, panelRef, { onEscape: onClose });
  useSheetDrag({ open, sheetRef: panelRef, onDismiss: onClose });

  useEffect(() => {
    if (open || !panelRef.current) return;
    panelRef.current.style.animation = "none";
    panelRef.current.style.transform = "";
    panelRef.current.style.transition = "";
    panelRef.current.style.opacity = "";
    panelRef.current.style.willChange = "";
  }, [open]);
  const [keyword, setKeyword] = useState(stopName);
  const [city, setCity] = useState(initialCity);
  const [results, setResults] = useState<PoiCandidate[]>(candidates);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mapOpen, setMapOpen] = useState(false);

  useEffect(() => {
    if (!open) {
      setMapOpen(false);
      return;
    }
    setKeyword(stopName);
    setCity(initialCity);
    setResults(candidates);
    setError(null);
    setLoading(false);
  }, [open, stopName, initialCity]);

  const search = async () => {
    const value = keyword.trim();
    if (!value) return;
    setLoading(true);
    setError(null);
    try {
      const result = await api.searchPoi({
        keyword: value,
        city: city.trim() || undefined,
        limit: 8,
      });
      setResults(result.candidates);
    } catch (caught) {
      setError(matchError(caught));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={`rf-modal ${open ? "is-open" : ""}`} aria-hidden={!open}>
      <button
        type="button"
        className="rf-modal__backdrop"
        onClick={onClose}
        aria-label={t("关闭")}
      />
      <div
        ref={panelRef}
        className="rf-add rf-match"
        role="dialog"
        aria-modal="true"
        aria-label={t("匹配地点")}
      >
        <div className="rf-sheet__grab" data-sheet-handle>
          <span />
        </div>
        <div className="rf-import__head" data-sheet-drag-zone>
          <h2 className="rf-display">{t("匹配地点")}</h2>
          <button
            type="button"
            className="rf-icon-btn rf-icon-btn--soft"
            onClick={onClose}
            aria-label={t("关闭")}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
        <p className="rf-match__original">{stopName}</p>

        {details && onDetailsChange && (
          <details className="rf-match__edit">
            <summary>
              {t("编辑地点信息")}
              <span>
                {details.informationSource === "explicit"
                  ? t("原文")
                  : details.informationSource === "inferred"
                    ? t("AI 推测")
                    : t("已确认")}
              </span>
            </summary>
            <div className="rf-match__edit-grid">
              <label className="rf-match__edit-wide">
                <span>{t("地点名称")}</span>
                <input
                  value={details.name}
                  onChange={(event) =>
                    onDetailsChange({ name: event.target.value })
                  }
                  maxLength={200}
                />
              </label>
              <label className="rf-match__edit-wide">
                <span>{t("地址")}</span>
                <input
                  value={details.address ?? ""}
                  onChange={(event) =>
                    onDetailsChange({ address: event.target.value || null })
                  }
                  maxLength={300}
                />
              </label>
              <label>
                <span>{t("到达时间")}</span>
                <input
                  type="time"
                  value={details.arrivalTime ?? ""}
                  onChange={(event) =>
                    onDetailsChange({ arrivalTime: event.target.value || null })
                  }
                />
              </label>
              <label>
                <span>{t("停留分钟")}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={1440}
                  value={details.stayMinutes ?? ""}
                  onChange={(event) =>
                    onDetailsChange({
                      stayMinutes:
                        event.target.value === ""
                          ? null
                          : Math.max(0, Math.min(1440, Number(event.target.value))),
                    })
                  }
                />
              </label>
              <label className="rf-match__edit-wide">
                <span>{t("去下一站")}</span>
                <select
                  value={details.transportToNext}
                  onChange={(event) =>
                    onDetailsChange({
                      transportToNext: event.target.value as TransportMode,
                    })
                  }
                >
                  <option value="walking">{t("步行")}</option>
                  <option value="cycling">{t("骑行")}</option>
                  <option value="driving">{t("驾车")}</option>
                  <option value="transit">{t("公共交通")}</option>
                  <option value="unknown">{t("未知")}</option>
                </select>
              </label>
              <label>
                <span>{t("归属日期")}</span>
                <select
                  value={details.dayIndex}
                  onChange={(event) => onMoveToDay?.(Number(event.target.value))}
                >
                  {Array.from({ length: details.dayCount }, (_, index) => (
                    <option key={index} value={index}>
                      Day {index + 1}
                    </option>
                  ))}
                </select>
              </label>
              <div>
                <span>{t("当天顺序")}</span>
                <div className="rf-match__order">
                  <button
                    type="button"
                    disabled={details.indexInDay <= 0}
                    onClick={() => onMoveInDay?.(-1)}
                    aria-label={t("上移")}
                  >
                    <Icon name="chevronUp" size={16} />
                  </button>
                  <button
                    type="button"
                    disabled={details.indexInDay >= details.dayStopCount - 1}
                    onClick={() => onMoveInDay?.(1)}
                    aria-label={t("下移")}
                  >
                    <Icon name="chevronDown" size={16} />
                  </button>
                </div>
              </div>
              <div className="rf-match__flags">
                <button
                  type="button"
                  className={details.required ? "is-active" : ""}
                  onClick={() =>
                    onDetailsChange({
                      required: !details.required,
                      optional: false,
                    })
                  }
                >
                  {t("必去")}
                </button>
                <button
                  type="button"
                  className={details.optional ? "is-active" : ""}
                  onClick={() =>
                    onDetailsChange({
                      optional: !details.optional,
                      required: false,
                    })
                  }
                >
                  {t("备选")}
                </button>
              </div>
              <label className="rf-match__edit-wide">
                <span>{t("备注")}</span>
                <textarea
                  value={details.notes}
                  onChange={(event) =>
                    onDetailsChange({ notes: event.target.value })
                  }
                  rows={2}
                  maxLength={2000}
                />
              </label>
            </div>
          </details>
        )}

        <form
          className="rf-match__form"
          onSubmit={(event) => {
            event.preventDefault();
            void search();
          }}
        >
          <input
            className="rf-add__input"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder={t("搜索地点")}
          />
          <input
            className="rf-add__input rf-match__city-input"
            value={city}
            onChange={(event) => setCity(event.target.value)}
            placeholder={t("城市")}
          />
          <button type="submit" className="rf-add__search" disabled={loading}>
            {loading ? t("搜索中") : t("搜索")}
          </button>
        </form>

        {error && <p className="rf-note rf-note--danger">{error}</p>}

        <div className="rf-add__list">
          {!loading && results.length === 0 && (
            <p className="rf-match__empty">{t("没有候选地点，换个关键词试试。")}</p>
          )}
          {results.map((candidate) => {
            const hasCoordinates =
              candidate.longitude !== null && candidate.latitude !== null;
            const active = selected?.poiId === candidate.poiId;
            return (
              <button
                key={candidate.poiId}
                type="button"
                className={`rf-add__row rf-match__row ${active ? "is-active" : ""}`}
                disabled={!hasCoordinates}
                onClick={() => onSelect(candidate)}
              >
                <span className="rf-add__text">
                  <span className="rf-add__name">{candidate.name}</span>
                  <span className="rf-add__meta">
                    {[candidate.city, candidate.address].filter(Boolean).join(" · ") ||
                      t("无地址")}
                  </span>
                  {!hasCoordinates && (
                    <span className="rf-match__no-coords">{t("无坐标，不能用于路线")}</span>
                  )}
                </span>
                <Icon
                  name={active ? "check" : "plus"}
                  size={18}
                  className={active ? "rf-match__check" : "rf-chev"}
                />
              </button>
            );
          })}
        </div>

        <div className="rf-match__actions">
          {onManualLocation && (
            <button
              type="button"
              className="rf-match__skip rf-match__map-pick"
              onClick={() => setMapOpen(true)}
            >
              <Icon name="location" size={16} />
              {t("在地图上选点")}
            </button>
          )}
          <button type="button" className="rf-match__skip" onClick={onSkip}>
            {t("暂不匹配")}
          </button>
        </div>
      </div>
      {onManualLocation && (
        <MomentLocationPicker
          open={mapOpen}
          title={t("在地图上选择真实位置")}
          onClose={() => setMapOpen(false)}
          onSelect={(location) => {
            setMapOpen(false);
            onManualLocation({
              longitude: location.longitude,
              latitude: location.latitude,
            });
          }}
        />
      )}
    </div>
  );
}
