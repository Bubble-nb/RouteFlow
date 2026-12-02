import { useEffect, useRef, useState } from "react";

import { MapAttribution } from "./MapAttribution";

import { CHINA_CENTER, CHINA_ZOOM } from "../lib/mapDefaults";
import { amapStyleFor, useResolvedTheme } from "../lib/theme";
import { loadAmap } from "../services/amap";
import { useSettings } from "../stores/settingsStore";
import type { AMapMap, AMapNamespace } from "../types/amap";
import type { RouteSegment, Stop } from "../types/trip";

type LngLat = [number, number];

function haversineMeters(a: LngLat, b: LngLat): number {
  const radius = 6371000;
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return radius * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function bearingDegrees(a: LngLat, b: LngLat): number {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const toDeg = (value: number) => (value * 180) / Math.PI;
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function routeArrowPoints(
  path: LngLat[],
  distanceMeters: number | null,
  zoom: number,
): Array<{ position: LngLat; angle: number }> {
  if (path.length < 2) return [];
  const legLengths: number[] = [];
  let total = 0;
  for (let index = 1; index < path.length; index += 1) {
    const length = haversineMeters(path[index - 1], path[index]);
    legLengths.push(length);
    total += length;
  }
  // More arrows as the user zooms in, like the native AMap navigation view.
  const routeLength = distanceMeters && distanceMeters > 0 ? distanceMeters : total;
  const spacing = Math.max(110, 900 * 2 ** (13 - zoom));
  const count = Math.max(1, Math.min(18, Math.round(routeLength / spacing)));
  const wanted = Array.from({ length: count }, (_, index) =>
    ((index + 0.5) / count) * total,
  );

  const arrows: Array<{ position: LngLat; angle: number }> = [];
  let travelled = 0;
  let cursor = 0;
  for (const target of wanted) {
    while (cursor < legLengths.length - 1 && travelled + legLengths[cursor] < target) {
      travelled += legLengths[cursor];
      cursor += 1;
    }
    const a = path[cursor];
    const b = path[cursor + 1] ?? path[cursor];
    const leg = legLengths[cursor] || 1;
    const t = Math.max(0, Math.min(1, (target - travelled) / leg));
    const position: LngLat = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    arrows.push({ position, angle: bearingDegrees(a, b) });
  }
  return arrows;
}

interface TripMapProps {
  stops: Stop[];
  segments: RouteSegment[];
  currentStopId?: string | null;
  focusStopId?: string | null;
  muted?: boolean;
  onStopClick?: (stopId: string) => void;
}

export function TripMap({
  stops,
  segments,
  currentStopId,
  focusStopId,
  muted = false,
  onStopClick,
}: TripMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<AMapMap | null>(null);
  const amapRef = useRef<AMapNamespace | null>(null);
  const overlaysRef = useRef<unknown[]>([]);
  const arrowsRef = useRef<unknown[]>([]);
  const clickRef = useRef(onStopClick);
  const [ready, setReady] = useState(false);
  const [mapZoom, setMapZoom] = useState(13);
  const [error, setError] = useState<string | null>(null);

  const resolvedTheme = useResolvedTheme();
  const mapStyle = useSettings((state) => state.mapStyle);
  const amapStyle = amapStyleFor(resolvedTheme, mapStyle);
  const styleRef = useRef(amapStyle);
  styleRef.current = amapStyle;

  clickRef.current = onStopClick;

  const fitMap = () => {
    const map = mapRef.current;
    if (!map) return;
    const points = stops
      .map((stop) => stop.coordinates)
      .filter((point): point is NonNullable<typeof point> => Boolean(point));
    if (points.length === 0) return;

    const longitudes = points.map((point) => point.longitude);
    const latitudes = points.map((point) => point.latitude);
    const minLng = Math.min(...longitudes);
    const maxLng = Math.max(...longitudes);
    const minLat = Math.min(...latitudes);
    const maxLat = Math.max(...latitudes);
    const span = Math.max(maxLng - minLng, maxLat - minLat, 0.004);
    const zoom = Math.min(15, Math.max(10, Math.floor(Math.log2(360 / span)) - 1));

    map.setZoomAndCenter(zoom, [(minLng + maxLng) / 2, (minLat + maxLat) / 2]);
  };

  useEffect(() => {
    let cancelled = false;

    loadAmap()
      .then((AMap) => {
        if (cancelled || !containerRef.current) return;
        amapRef.current = AMap;
        const map = new AMap.Map(containerRef.current, {
          zoom: CHINA_ZOOM,
          center: CHINA_CENTER,
          viewMode: "2D",
          mapStyle: styleRef.current,
        });
        mapRef.current = map;
        const syncZoom = () => {
          if (!cancelled) setMapZoom(map.getZoom?.() ?? 13);
        };
        syncZoom();
        map.on?.("zoomend", syncZoom);
        setReady(true);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (!cancelled) setError(caught instanceof Error ? caught.message : String(caught));
      });

    return () => {
      cancelled = true;
      mapRef.current?.destroy();
      mapRef.current = null;
      amapRef.current = null;
      overlaysRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    mapRef.current?.setMapStyle(amapStyle);
  }, [amapStyle, ready]);

  useEffect(() => {
    if (!ready) return;
    const map = mapRef.current;
    const container = containerRef.current;
    if (!map || !container) return;

    const resize = () => {
      map.resize?.();
      fitMap();
    };
    const frame = window.requestAnimationFrame(resize);
    const timer = window.setTimeout(resize, 300);
    const observer = new ResizeObserver(resize);
    observer.observe(container);

    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [ready]);

  useEffect(() => {
    if (!ready) return;
    const map = mapRef.current;
    const AMap = amapRef.current;
    if (!map || !AMap) return;

    overlaysRef.current.forEach((overlay) => map.remove(overlay));
    overlaysRef.current = [];

    const addOverlay = (overlay: unknown) => {
      map.add(overlay);
      overlaysRef.current.push(overlay);
    };

    const firstPending = stops.findIndex((stop) => stop.status === "pending");

    stops.forEach((stop, index) => {
      if (!stop.coordinates) return;
      const status =
        stop.id === currentStopId || stop.status === "en_route"
          ? "current"
          : stop.status === "visited"
            ? "visited"
            : index === firstPending
              ? "next"
              : "pending";

      const marker = new AMap.Marker({
        position: [stop.coordinates.longitude, stop.coordinates.latitude],
        content:
          `<div class="rf-map-pin rf-map-pin--${status}">` +
          `<div class="rf-marker rf-marker--${status} rf-glass-num rf-glass-num--${status}">` +
          `<span>${index + 1}</span>` +
          `</div>` +
          `<span class="rf-map-pin__stem" aria-hidden="true"></span>` +
          `<span class="rf-map-pin__tip" aria-hidden="true"></span>` +
          `</div>`,
        anchor: "bottom-center",
        zIndex: status === "current" ? 150 : status === "next" ? 140 : 120,
      });
      marker.on("click", () => clickRef.current?.(stop.id));
      addOverlay(marker);
    });

    const dark = resolvedTheme === "dark";
    const casingColor = dark ? "#12100D" : "#FFFFFF";
    const doneColor = dark ? "#6FD3A1" : "#2EAD72";
    const todoColor = dark ? "#8FB8FF" : "#3478F6";
    const failedColor = dark ? "#7D828B" : "#A1A1AA";

    segments.forEach((segment) => {
      const from = stops.find((stop) => stop.id === segment.fromStopId);
      const to = stops.find((stop) => stop.id === segment.toStopId);
      if (
        segment.status === "failed" &&
        from?.coordinates &&
        to?.coordinates
      ) {
        addOverlay(
          new AMap.Polyline({
            path: [
              [from.coordinates.longitude, from.coordinates.latitude],
              [to.coordinates.longitude, to.coordinates.latitude],
            ],
            strokeColor: failedColor,
            strokeWeight: 3,
            strokeOpacity: 0.62,
            strokeStyle: "dashed",
            strokeDasharray: [8, 8],
            lineJoin: "round",
            zIndex: 50,
          }),
        );
        return;
      }
      if (segment.polyline.length < 2) return;
      const path: LngLat[] = segment.polyline.map((point) => [
        point.longitude,
        point.latitude,
      ]);
      const done = from?.status === "visited" && to?.status === "visited";
      addOverlay(
        new AMap.Polyline({
          path,
          strokeColor: casingColor,
          strokeWeight: 8,
          strokeOpacity: 0.95,
          lineJoin: "round",
          zIndex: 60,
        }),
      );
      addOverlay(
        new AMap.Polyline({
          path,
          strokeColor: done ? doneColor : todoColor,
          strokeWeight: 6,
          strokeOpacity: 0.95,
          lineJoin: "round",
          zIndex: 70,
        }),
      );
    });

    const fit = () => fitMap();
    const frame = window.requestAnimationFrame(fit);
    const timer = window.setTimeout(fit, 400);

    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [ready, stops, segments, currentStopId, resolvedTheme]);

  useEffect(() => {
    if (!ready) return;
    const map = mapRef.current;
    const AMap = amapRef.current;
    if (!map || !AMap) return;

    arrowsRef.current.forEach((overlay) => map.remove(overlay));
    arrowsRef.current = [];

    segments.forEach((segment) => {
      if (segment.polyline.length < 2) return;
      const path: LngLat[] = segment.polyline.map((point) => [
        point.longitude,
        point.latitude,
      ]);
      routeArrowPoints(path, segment.distanceMeters, mapZoom).forEach((arrow) => {
        const marker = new AMap.Marker({
          position: arrow.position,
          angle: arrow.angle,
          anchor: "center",
          clickable: false,
          zIndex: 85,
          content:
            '<span class="rf-route-arrow">' +
            '<svg viewBox="0 0 12 12" aria-hidden="true">' +
            '<path d="M6 1.6 10.2 9.2 6 7.5 1.8 9.2Z" fill="#fff" stroke="rgba(20,24,29,.45)" stroke-width=".8" stroke-linejoin="round"/>' +
            '</svg></span>',
        });
        map.add(marker);
        arrowsRef.current.push(marker);
      });
    });
    const frame = window.requestAnimationFrame(() => undefined);
    return () => {
      window.cancelAnimationFrame(frame);
      arrowsRef.current.forEach((overlay) => map.remove(overlay));
      arrowsRef.current = [];
    };
  }, [ready, segments, mapZoom]);

  useEffect(() => {
    if (!ready || !focusStopId) return;
    const map = mapRef.current;
    const stop = stops.find((item) => item.id === focusStopId);
    if (!map || !stop?.coordinates) return;
    map.setZoomAndCenter(15, [stop.coordinates.longitude, stop.coordinates.latitude]);
  }, [ready, focusStopId, stops]);

  return (
    <div className={`rf-map ${muted ? "rf-map--muted" : ""}`}>
      <div ref={containerRef} style={{ width: "100%", height: "100%" }} />
      <MapAttribution />
      {error && <div className="rf-map__error">{error}</div>}
    </div>
  );
}
