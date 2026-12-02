import { useEffect, useRef, useState } from "react";

import { MomentLocationPicker } from "../features/moments/components/MomentLocationPicker";
import { useFluidMorph } from "../lib/fluidMorph";
import { useT } from "../lib/i18n";
import { useFocusTrap } from "../lib/useFocusTrap";
import { useSheetDrag } from "../lib/useSheetDrag";
import { ApiError, api } from "../services/api";
import { useSettings } from "../stores/settingsStore";
import type { PoiCandidate } from "../types/api";
import { Icon } from "./Icon";

interface AddStopSheetProps {
  open: boolean;
  city: string;
  title?: string;
  onClose: () => void;
  onAdd: (candidate: PoiCandidate) => void;
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "POI_NOT_FOUND") return "没有搜到匹配地点，换个关键词试试。";
    if (
      error.code === "AMAP_RATE_LIMITED" ||
      error.code === "AMAP_QUOTA_EXCEEDED"
    ) {
      return "搜索有点忙，稍后再试。";
    }
    if (
      error.code === "AMAP_TIMEOUT" ||
      error.code === "AMAP_UNREACHABLE" ||
      error.code === "AMAP_UPSTREAM_ERROR"
    ) {
      return "高德服务暂时连不上，稍后再试。";
    }
    if (error.code === "AMAP_KEY_MISSING" || error.code === "AMAP_KEY_INVALID") {
      return "高德服务还没有配置好。";
    }
    return error.message || "暂时没搜到地点，稍后再试。";
  }
  if (error instanceof Error) return error.message;
  return "暂时没搜到地点，稍后再试。";
}

export function AddStopSheet({ open, city, title, onClose, onAdd }: AddStopSheetProps) {
  const t = useT();
  const language = useSettings((state) => state.language);
  const panelRef = useRef<HTMLDivElement | null>(null);
  useFluidMorph(open, panelRef, { radius: 28, duration: 560 });
  useFocusTrap(open, panelRef);
  useSheetDrag({ open, sheetRef: panelRef, onDismiss: onClose });

  useEffect(() => {
    if (open || !panelRef.current) return;
    panelRef.current.style.animation = "none";
    panelRef.current.style.transform = "";
    panelRef.current.style.transition = "";
    panelRef.current.style.opacity = "";
    panelRef.current.style.willChange = "";
  }, [open]);
  const heading = title ?? t("添加地点");
  const [keyword, setKeyword] = useState("");
  const [results, setResults] = useState<PoiCandidate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mapOpen, setMapOpen] = useState(false);

  useEffect(() => {
    if (!open) {
      setKeyword("");
      setResults([]);
      setError(null);
      setLoading(false);
      setMapOpen(false);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const search = async () => {
    const value = keyword.trim();
    if (!value) return;
    setLoading(true);
    setError(null);
    try {
      const result = await api.searchPoi({
        keyword: value,
        city: city || undefined,
        limit: 8,
      });
      setResults(result.candidates);
    } catch (caught) {
      setError(errorMessage(caught));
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
        className="rf-add"
        role="dialog"
        aria-modal="true"
        aria-label={heading}
      >
        <div className="rf-sheet__grab" data-sheet-handle>
          <span />
        </div>
        <div className="rf-import__head" data-sheet-drag-zone>
          <h2 className="rf-display">{heading}</h2>
          <button
            type="button"
            className="rf-icon-btn rf-icon-btn--soft"
            onClick={onClose}
            aria-label={t("关闭")}
          >
            <Icon name="close" size={16} />
          </button>
        </div>

        <form
          className="rf-add__form"
          onSubmit={(event) => {
            event.preventDefault();
            void search();
          }}
        >
          <input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder={
              city
                ? language === "zh"
                  ? `在${city}搜索地点`
                  : `Search in ${city}`
                : t("搜索地点")
            }
            className="rf-add__input"
          />
          <button type="submit" className="rf-add__search" disabled={loading}>
            {loading ? t("搜索中") : t("搜索")}
          </button>
        </form>

        {error && <p className="rf-note rf-note--danger">{error}</p>}

        <button
          type="button"
          className="rf-add__map-pick"
          onClick={() => setMapOpen(true)}
        >
          <Icon name="location" size={17} />
          {t("在地图上选点")}
        </button>

        <div className="rf-add__list">
          {results.map((candidate) => (
            <button
              key={candidate.poiId}
              type="button"
              className="rf-add__row"
              disabled={candidate.longitude === null || candidate.latitude === null}
              onClick={() => onAdd(candidate)}
            >
              <span className="rf-add__text">
                <span className="rf-add__name">{candidate.name}</span>
                <span className="rf-add__meta">
                  {[candidate.city, candidate.address].filter(Boolean).join(" · ") ||
                    t("无地址")}
                </span>
              </span>
              <Icon name="plus" size={18} className="rf-chev" />
            </button>
          ))}
        </div>
      </div>
      <MomentLocationPicker
        open={mapOpen}
        title={t("在地图上选择真实位置")}
        onClose={() => setMapOpen(false)}
        onSelect={(location) => {
          setMapOpen(false);
          onAdd({
            poiId: "",
            name: keyword.trim() || t("地图选点"),
            address: null,
            city: city || null,
            longitude: location.longitude,
            latitude: location.latitude,
            category: null,
          });
        }}
      />
    </div>
  );
}
