import { useEffect, useRef, useState } from "react";

import { MapAttribution } from "../../../components/MapAttribution";
import type { TrackPoint } from "../../../database/types";
import { loadAmap } from "../../../services/amap";
import { CHINA_CENTER, CHINA_ZOOM } from "../../../lib/mapDefaults";
import { amapStyleFor, useResolvedTheme } from "../../../lib/theme";
import { useSettings } from "../../../stores/settingsStore";
import type { AMapMap, AMapNamespace } from "../../../types/amap";

export const JOURNAL_TRACK_COLORS = [
  "#3478F6",
  "#8E6BE8",
  "#19A7A0",
  "#E18A35",
  "#D75D8C",
  "#5A9E4B",
];

export interface JournalTrackSeries {
  journeyId: string;
  title: string;
  points: TrackPoint[];
}

interface JournalMapProps {
  series: JournalTrackSeries[];
  className?: string;
}

function segmentsOf(points: TrackPoint[]): TrackPoint[][] {
  const grouped = new Map<string, TrackPoint[]>();
  for (const point of points) {
    if (point.quality !== "accepted" || !point.display) continue;
    const list = grouped.get(point.segmentId) ?? [];
    list.push(point);
    grouped.set(point.segmentId, list);
  }
  return [...grouped.values()]
    .map((list) => list.sort((a, b) => a.seq - b.seq))
    .filter((list) => list.length > 0);
}

export function JournalMap({ series, className }: JournalMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<AMapMap | null>(null);
  const AMapRef = useRef<AMapNamespace | null>(null);
  const overlaysRef = useRef<unknown[]>([]);
  const [ready, setReady] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const resolvedTheme = useResolvedTheme();
  const mapStyle = useSettings((state) => state.mapStyle);
  const amapStyle = amapStyleFor(resolvedTheme, mapStyle);
  const styleRef = useRef(amapStyle);
  styleRef.current = amapStyle;

  useEffect(() => {
    if (!containerRef.current) return;
    let cancelled = false;
    loadAmap()
      .then((AMap) => {
        if (cancelled || !containerRef.current) return;
        AMapRef.current = AMap;
        mapRef.current = new AMap.Map(containerRef.current, {
          zoom: CHINA_ZOOM,
          center: CHINA_CENTER,
          viewMode: "2D",
          mapStyle: styleRef.current,
        });
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setUnavailable(true);
      });
    return () => {
      cancelled = true;
      overlaysRef.current = [];
      mapRef.current?.destroy();
      mapRef.current = null;
      setReady(false);
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    mapRef.current?.setMapStyle(amapStyle);
  }, [amapStyle, ready]);

  useEffect(() => {
    const map = mapRef.current;
    const AMap = AMapRef.current;
    if (!map || !AMap) return;
    overlaysRef.current.forEach((overlay) => map.remove(overlay));
    overlaysRef.current = [];

    series.forEach((item, seriesIndex) => {
      const color = JOURNAL_TRACK_COLORS[seriesIndex % JOURNAL_TRACK_COLORS.length];
      const segments = segmentsOf(item.points);
      const starts: Array<[number, number]> = [];
      for (const segment of segments) {
        const path = segment
          .map((point) => point.display)
          .filter((point): point is NonNullable<typeof point> => Boolean(point))
          .map((point) => [point.longitude, point.latitude] as [number, number]);
        if (path.length === 0) continue;
        starts.push(path[0]);
        if (path.length === 1) {
          const marker = new AMap.Marker({
            position: path[0],
            anchor: "center",
            zIndex: 80,
            content: `<span class="rf-journal-map__dot" style="background:${color}"></span>`,
          });
          map.add(marker);
          overlaysRef.current.push(marker);
          continue;
        }
        const casing = new AMap.Polyline({
          path,
          strokeColor: "#ffffff",
          strokeWeight: 9,
          strokeOpacity: 0.92,
          lineJoin: "round",
          lineCap: "round",
          zIndex: 58 + seriesIndex,
        });
        map.add(casing);
        overlaysRef.current.push(casing);
        const line = new AMap.Polyline({
          path,
          strokeColor: color,
          strokeWeight: 5,
          strokeOpacity: 0.95,
          lineJoin: "round",
          lineCap: "round",
          zIndex: 66 + seriesIndex,
        });
        map.add(line);
        overlaysRef.current.push(line);
      }
      const first = starts[0];
      if (first) {
        const marker = new AMap.Marker({
          position: first,
          anchor: "center",
          zIndex: 100 + seriesIndex,
          content: `<span class="rf-journal-map__marker" style="--track-color:${color}">${seriesIndex + 1}</span>`,
        });
        map.add(marker);
        overlaysRef.current.push(marker);
      }
    });

    if (overlaysRef.current.length > 0) {
      map.setFitView(overlaysRef.current, false, [46, 46, 46, 46]);
    }
  }, [series, ready]);

  return (
    <div className={`rf-journal-map ${className ?? ""}`}>
      <div className="rf-journal-map__canvas" ref={containerRef} />
      {series.length > 0 && (
        <div className="rf-journal-map__legend">
          {series.map((item, index) => (
            <span key={item.journeyId}>
              <i
                style={{
                  background:
                    JOURNAL_TRACK_COLORS[index % JOURNAL_TRACK_COLORS.length],
                }}
              />
              {item.title}
            </span>
          ))}
        </div>
      )}
      {unavailable && (
        <p className="rf-journal-map__fallback">
          地图暂不可用。下方时间轴仍按真实记录展示。
        </p>
      )}
      <MapAttribution />
    </div>
  );
}
