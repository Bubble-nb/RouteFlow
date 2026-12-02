import { useEffect, useRef, useState } from "react";

import { MapAttribution } from "../../../components/MapAttribution";
import type { Moment } from "../../../database/types";
import { wgs84ToGcj02 } from "../../journey/services/geo";
import { loadAmap } from "../../../services/amap";
import { CHINA_CENTER, CHINA_ZOOM } from "../../../lib/mapDefaults";
import { amapStyleFor, useResolvedTheme } from "../../../lib/theme";
import { useSettings } from "../../../stores/settingsStore";
import type { AMapMap, AMapNamespace } from "../../../types/amap";

interface MemoryMapProps {
  moments: Moment[];
  onSelect: (moment: Moment) => void;
}

/** Raw WGS84 browser locations are converted for rendering only; the stored
 * Moment location keeps its original coordinate system. */
export function MemoryMap({ moments, onSelect }: MemoryMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<AMapMap | null>(null);
  const selectRef = useRef(onSelect);
  const [ready, setReady] = useState(false);
  const resolvedTheme = useResolvedTheme();
  const mapStyle = useSettings((state) => state.mapStyle);
  const amapStyle = amapStyleFor(resolvedTheme, mapStyle);
  const styleRef = useRef(amapStyle);
  styleRef.current = amapStyle;
  selectRef.current = onSelect;
  const points = moments.filter((moment) => Boolean(moment.location));

  useEffect(() => {
    if (!containerRef.current) return;
    let cancelled = false;
    let AMapRef: AMapNamespace | null = null;
    const markers: unknown[] = [];
    loadAmap()
      .then((AMap) => {
        if (cancelled || !containerRef.current) return;
        AMapRef = AMap;
        const map = new AMap.Map(containerRef.current, {
          zoom: CHINA_ZOOM,
          center: CHINA_CENTER,
          viewMode: "2D",
          mapStyle: styleRef.current,
        });
        mapRef.current = map;
        setReady(true);
        for (const moment of points) {
          if (!moment.location) continue;
          const display =
            moment.location.coordinateSystem === "GCJ-02"
              ? {
                  longitude: moment.location.longitude,
                  latitude: moment.location.latitude,
                }
              : wgs84ToGcj02({
                  longitude: moment.location.longitude,
                  latitude: moment.location.latitude,
                });
          const marker = new AMap.Marker({
            position: [display.longitude, display.latitude],
            anchor: "center",
            title: moment.text ?? "Moment",
            content: `<span class="rf-memory-anchor">${moment.mediaIds.length > 0 ? "•" : ""}</span>`,
          });
          marker.on("click", () => selectRef.current(moment));
          map.add(marker);
          markers.push(marker);
        }
        if (points.length > 0) {
          map.setFitView(markers, false, [40, 40, 40, 40]);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      markers.splice(0);
      mapRef.current?.clearMap();
      mapRef.current?.destroy();
      mapRef.current = null;
      void AMapRef;
    };
  }, [moments, ready]);

  return (
    <div className="rf-memory-map">
      <div className="rf-memory-map__canvas" ref={containerRef} />
      <MapAttribution />
      {points.length === 0 && (
        <div className="rf-memory-map__empty">有位置的记录会出现在这里</div>
      )}
    </div>
  );
}
