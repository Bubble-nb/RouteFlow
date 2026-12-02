import { useEffect, useRef, useState } from "react";

import { Icon } from "../../../components/Icon";
import type { MomentLocation } from "../../../database/types";
import { browserPositionToGcj, getBestPosition } from "../../../lib/geolocation";
import { useT } from "../../../lib/i18n";
import { loadAmap } from "../../../services/amap";
import { api } from "../../../services/api";
import { CHINA_CENTER, CHINA_ZOOM } from "../../../lib/mapDefaults";
import { amapStyleFor, useResolvedTheme } from "../../../lib/theme";
import { useSettings } from "../../../stores/settingsStore";
import type { AMapMap, AMapMarker, AMapNamespace } from "../../../types/amap";
import type { PoiCandidate } from "../../../types/api";

interface MomentLocationPickerProps {
  open: boolean;
  onClose: () => void;
  onSelect: (location: MomentLocation) => void;
  center?: { longitude: number; latitude: number } | null;
  title?: string;
}

export function MomentLocationPicker({
  open,
  onClose,
  onSelect,
  center,
  title,
}: MomentLocationPickerProps) {
  const t = useT();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<AMapMap | null>(null);
  const amapRef = useRef<AMapNamespace | null>(null);
  const markerRef = useRef<AMapMarker | null>(null);
  const [selected, setSelected] = useState<{ longitude: number; latitude: number } | null>(
    null,
  );
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PoiCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resolvedTheme = useResolvedTheme();
  const mapStyle = useSettings((state) => state.mapStyle);
  const amapStyle = amapStyleFor(resolvedTheme, mapStyle);
  const styleRef = useRef(amapStyle);
  styleRef.current = amapStyle;

  useEffect(() => {
    if (!open || !containerRef.current) return;
    let cancelled = false;
    setSelected(null);
    setQuery("");
    setResults([]);
    setError(null);
    loadAmap()
      .then((AMap) => {
        if (cancelled || !containerRef.current) return;
        amapRef.current = AMap;
        const map = new AMap.Map(containerRef.current, {
          zoom: center ? 12 : CHINA_ZOOM,
          center: center
            ? [center.longitude, center.latitude]
            : CHINA_CENTER,
          viewMode: "2D",
          mapStyle: styleRef.current,
        });
        mapRef.current = map;
        map.on?.("click", (rawEvent: unknown) => {
          const event = rawEvent as {
            lnglat?: { getLng(): number; getLat(): number };
          };
          if (!event.lnglat) return;
          const longitude = event.lnglat.getLng();
          const latitude = event.lnglat.getLat();
          setSelected({ longitude, latitude });
          if (markerRef.current?.setPosition) {
            markerRef.current.setPosition([longitude, latitude]);
          } else {
            markerRef.current = new AMap.Marker({
              position: [longitude, latitude],
              anchor: "center",
            });
            map.add(markerRef.current);
          }
        });
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setError(caught instanceof Error ? caught.message : "地图加载失败");
        }
      });
    return () => {
      cancelled = true;
      markerRef.current = null;
      mapRef.current?.destroy();
      mapRef.current = null;
      amapRef.current = null;
    };
  }, [open]);

  const placeMarker = (longitude: number, latitude: number) => {
    setSelected({ longitude, latitude });
    if (markerRef.current?.setPosition) {
      markerRef.current.setPosition([longitude, latitude]);
      return;
    }
    const map = mapRef.current;
    const AMap = amapRef.current;
    if (!map || !AMap) return;
    markerRef.current = new AMap.Marker({
      position: [longitude, latitude],
      anchor: "center",
    });
    map.add(markerRef.current);
  };

  const search = async () => {
    const keyword = query.trim();
    if (!keyword || searching) return;
    setSearching(true);
    try {
      const response = await api.searchPoi({ keyword, limit: 6 });
      setResults(
        response.candidates.filter(
          (candidate) =>
            candidate.longitude !== null && candidate.latitude !== null,
        ),
      );
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const selectCandidate = (candidate: PoiCandidate) => {
    if (candidate.longitude === null || candidate.latitude === null) return;
    placeMarker(candidate.longitude, candidate.latitude);
    mapRef.current?.setZoomAndCenter(16, [
      candidate.longitude,
      candidate.latitude,
    ]);
    setResults([]);
  };

  const locate = () => {
    if (locating) return;
    if (!window.isSecureContext || !navigator.geolocation) {
      setError(t("定位需要 HTTPS 或 localhost"));
      return;
    }
    setLocating(true);
    void getBestPosition()
      .then((position) => {
        const display = browserPositionToGcj(position);
        setLocating(false);
        mapRef.current?.setZoomAndCenter(15, [
          display.longitude,
          display.latitude,
        ]);
      })
      .catch(() => {
        setLocating(false);
        setError(t("没有拿到当前位置"));
      });
  };

  if (!open) return null;

  return (
    <div className="rf-moment-map" role="dialog" aria-modal="true" aria-label={title ?? t("地图选点")}>
      <div className="rf-moment-map__canvas" ref={containerRef} />
      <header className="rf-moment-map__head liquid-glass-light">
        <button type="button" onClick={onClose} aria-label={t("取消")}>
          {t("取消")}
        </button>
        <strong>{title ?? t("点地图添加位置")}</strong>
        <button
          type="button"
          className="is-primary"
          disabled={!selected}
          onClick={() => {
            if (!selected) return;
            onSelect({
              longitude: selected.longitude,
              latitude: selected.latitude,
              coordinateSystem: "GCJ-02",
              source: "user_map_selection",
              accuracyMeters: null,
              capturedAt: new Date().toISOString(),
              placeName: null,
              address: null,
            });
            onClose();
          }}
        >
          {t("完成")}
        </button>
      </header>
      <div className="rf-moment-map__tools">
        <form
          className="rf-moment-map__search liquid-glass-light"
          onSubmit={(event) => {
            event.preventDefault();
            void search();
          }}
        >
          <Icon name="search" size={16} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("搜索全国地点")}
            aria-label={t("搜索全国地点")}
            enterKeyHint="search"
          />
          {searching && <span className="rf-moment-map__spinner" aria-hidden="true" />}
        </form>
        <button
          type="button"
          className="rf-moment-map__locate liquid-glass-light"
          onClick={locate}
          disabled={locating}
          aria-label={t("回到当前位置")}
        >
          <Icon name="location" size={18} />
        </button>
      </div>
      {results.length > 0 && (
        <div className="rf-moment-map__results liquid-glass-light">
          {results.map((candidate) => (
            <button
              key={candidate.poiId}
              type="button"
              onClick={() => selectCandidate(candidate)}
            >
              <strong>{candidate.name}</strong>
              <small>
                {[candidate.city, candidate.address].filter(Boolean).join(" · ") ||
                  t("暂无地址")}
              </small>
            </button>
          ))}
        </div>
      )}
      {error && <div className="rf-moment-map__error">{error}</div>}
      {!error && !selected && (
        <div className="rf-moment-map__hint">
          <Icon name="location" size={16} />
          {t("轻点地图选择一个真实位置")}
        </div>
      )}
    </div>
  );
}
