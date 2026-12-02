import { useEffect, useRef, useState } from "react";

import { MapAttribution } from "../../../components/MapAttribution";
import type { Moment, TrackPoint } from "../../../database/types";
import { wgs84ToGcj02, type LngLat } from "../services/geo";
import { loadAmap } from "../../../services/amap";
import { CHINA_CENTER, CHINA_ZOOM } from "../../../lib/mapDefaults";
import { amapStyleFor, useResolvedTheme } from "../../../lib/theme";
import { useSettings } from "../../../stores/settingsStore";
import type { AMapMap, AMapNamespace } from "../../../types/amap";

interface JourneyMapProps {
  points: TrackPoint[];
  moments?: Moment[];
  active: boolean;
  onMapTap?: (point: LngLat) => void;
  onMomentTap?: (moment: Moment) => void;
}

export function JourneyMap({
  points,
  moments = [],
  active,
  onMapTap,
  onMomentTap,
}: JourneyMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<AMapMap | null>(null);
  const overlaysRef = useRef<unknown[]>([]);
  const AMapRef = useRef<AMapNamespace | null>(null);
  const [ready, setReady] = useState(false);
  const tapRef = useRef(onMapTap);
  tapRef.current = onMapTap;
  const momentTapRef = useRef(onMomentTap);
  momentTapRef.current = onMomentTap;
  const suppressTapRef = useRef(false);
  const lastTapAtRef = useRef(0);
  // Once the user pinches, zooms or drags the map, never steal the camera back
  // when the next GPS point arrives. Until then, active journeys may follow
  // the latest fix.
  const userMovedRef = useRef(false);
  const suppressCameraRef = useRef(0);
  const initialFitRef = useRef(false);
  const resolvedTheme = useResolvedTheme();
  const mapStyle = useSettings((state) => state.mapStyle);
  const amapStyle = amapStyleFor(resolvedTheme, mapStyle);
  const styleRef = useRef(amapStyle);
  styleRef.current = amapStyle;

  useEffect(() => {
    if (!containerRef.current) return;
    const container = containerRef.current;
    const notePointerCamera = () => {
      userMovedRef.current = true;
    };
    container.addEventListener("pointerdown", notePointerCamera, { passive: true });
    container.addEventListener("wheel", notePointerCamera, { passive: true });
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
        const noteUserCamera = () => {
          if (Date.now() >= suppressCameraRef.current) {
            userMovedRef.current = true;
          }
        };
        mapRef.current.on?.("zoomstart", noteUserCamera);
        mapRef.current.on?.("dragstart", noteUserCamera);
        mapRef.current.on?.("click", (rawEvent: unknown) => {
          if (suppressTapRef.current) return;
          const event = rawEvent as {
            lnglat?: { getLng(): number; getLat(): number };
          };
          if (!event.lnglat) return;
          const now = Date.now();
          if (now - lastTapAtRef.current < 120) return;
          lastTapAtRef.current = now;
          tapRef.current?.({
            longitude: event.lnglat.getLng(),
            latitude: event.lnglat.getLat(),
          });
        });
        setReady(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      container.removeEventListener("pointerdown", notePointerCamera);
      container.removeEventListener("wheel", notePointerCamera);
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

  const journeyKey = points[0]?.journeyId ?? null;
  useEffect(() => {
    userMovedRef.current = false;
    initialFitRef.current = false;
  }, [journeyKey]);

  useEffect(() => {
    const map = mapRef.current;
    const AMap = AMapRef.current;
    if (!map || !AMap) return;
    overlaysRef.current.forEach((overlay) => map.remove(overlay));
    overlaysRef.current = [];
    const displayPoints = points
      .map((point) => point.display)
      .filter((point): point is NonNullable<typeof point> => Boolean(point))
      .map((point) => [point.longitude, point.latitude]);
    if (displayPoints.length >= 2) {
      const lineTap = (rawEvent: unknown) => {
        if (suppressTapRef.current) return;
        const event = rawEvent as {
          lnglat?: { getLng(): number; getLat(): number };
        };
        if (!event.lnglat) return;
        const now = Date.now();
        if (now - lastTapAtRef.current < 120) return;
        lastTapAtRef.current = now;
        tapRef.current?.({
          longitude: event.lnglat.getLng(),
          latitude: event.lnglat.getLat(),
        });
      };
      const line = new AMap.Polyline({
        path: displayPoints,
        strokeColor: "#168BBA",
        strokeWeight: 6,
        strokeOpacity: 0.92,
        lineJoin: "round",
        lineCap: "round",
        zIndex: 70,
        clickable: true,
        bubble: true,
      }) as { on?: (event: string, handler: (event: unknown) => void) => void };
      line.on?.("click", lineTap);
      map.add(line);
      overlaysRef.current.push(line);
      const casing = new AMap.Polyline({
        path: displayPoints,
        strokeColor: "#ffffff",
        strokeWeight: 9,
        strokeOpacity: 0.9,
        lineJoin: "round",
        lineCap: "round",
        zIndex: 60,
        clickable: true,
        bubble: true,
      }) as { on?: (event: string, handler: (event: unknown) => void) => void };
      casing.on?.("click", lineTap);
      map.add(casing);
      overlaysRef.current.push(casing);
    }
    moments.forEach((moment) => {
      const location = moment.location;
      if (!location) return;
      const display =
        location.coordinateSystem === "WGS84"
          ? wgs84ToGcj02({
              longitude: location.longitude,
              latitude: location.latitude,
            })
          : {
              longitude: location.longitude,
              latitude: location.latitude,
            };
      const marker = new AMap.Marker({
        position: [display.longitude, display.latitude],
        anchor: "bottom-center",
        zIndex: 130,
        content:
          '<span class="rf-journey-sword" role="button" aria-label="记录此刻">' +
          '<svg viewBox="0 0 24 46" aria-hidden="true">' +
          '<path class="rf-journey-sword__blade" d="M12 44 15 34 13.4 16 10.6 16 9 34Z"/>' +
          '<path class="rf-journey-sword__ridge" d="M12 41V18"/>' +
          '<rect class="rf-journey-sword__guard" x="3.5" y="12" width="17" height="3.6" rx="1.8"/>' +
          '<rect class="rf-journey-sword__grip" x="10.1" y="5.2" width="3.8" height="7.2" rx="1.9"/>' +
          '<circle class="rf-journey-sword__pommel" cx="12" cy="3.4" r="2.2"/>' +
          "</svg></span>",
      });
      marker.on?.("click", () => {
        suppressTapRef.current = true;
        window.setTimeout(() => {
          suppressTapRef.current = false;
        }, 300);
        momentTapRef.current?.(moment);
      });
      map.add(marker);
      overlaysRef.current.push(marker);
    });

    const latest = displayPoints[displayPoints.length - 1];
    if (latest) {
      const marker = new AMap.Marker({
        position: latest,
        anchor: "center",
        zIndex: 120,
        content: `<span class="rf-journey-current${active ? " is-active" : ""}"></span>`,
      });
      map.add(marker);
      overlaysRef.current.push(marker);

      const moveCamera = (move: () => void) => {
        // AMap emits zoomstart for our own recenter too. Suppress only that
        // brief programmatic window so a real pinch is not mistaken for it.
        suppressCameraRef.current = Date.now() + 350;
        move();
      };

      if (active) {
        if (!userMovedRef.current) {
          moveCamera(() =>
            map.setZoomAndCenter(16, latest as [number, number]),
          );
        }
      } else if (!initialFitRef.current) {
        initialFitRef.current = true;
        if (displayPoints.length === 1) {
          moveCamera(() =>
            map.setZoomAndCenter(16, latest as [number, number]),
          );
        } else {
          moveCamera(() =>
            map.setFitView(overlaysRef.current, false, [60, 60, 60, 60]),
          );
        }
      }
    }
  }, [points, moments, active, ready]);

  return (
    <div className="rf-journey-map">
      <div className="rf-journey-map__canvas" ref={containerRef} />
      <MapAttribution />
    </div>
  );
}
