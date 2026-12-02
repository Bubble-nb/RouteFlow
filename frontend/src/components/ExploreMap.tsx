import { useEffect, useRef, useState } from "react";

import { CHINA_CENTER, CHINA_ZOOM } from "../lib/mapDefaults";
import { amapStyleFor, useResolvedTheme } from "../lib/theme";
import { loadAmap } from "../services/amap";
import { useSettings } from "../stores/settingsStore";
import type { AMapMap, AMapNamespace } from "../types/amap";

export interface ExplorePlace {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  category: string | null;
  longitude: number;
  latitude: number;
  kind: "saved" | "visited" | "result";
  tripId?: string;
}

interface ExploreMapProps {
  places: ExplorePlace[];
  selectedId: string | null;
  userLocation: { longitude: number; latitude: number } | null;
  locateToken: number;
  onSelect: (id: string) => void;
}

export function ExploreMap({
  places,
  selectedId,
  userLocation,
  locateToken,
  onSelect,
}: ExploreMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<AMapMap | null>(null);
  const amapRef = useRef<AMapNamespace | null>(null);
  const overlaysRef = useRef<unknown[]>([]);
  const selectRef = useRef(onSelect);
  const [ready, setReady] = useState(false);
  const [settled, setSettled] = useState(false);
  const [error, setError] = useState<string | null>(null);

  selectRef.current = onSelect;
  const resolvedTheme = useResolvedTheme();
  const mapStyle = useSettings((state) => state.mapStyle);
  const amapStyle = amapStyleFor(resolvedTheme, mapStyle);
  const styleRef = useRef(amapStyle);
  styleRef.current = amapStyle;

  useEffect(() => {
    let cancelled = false;
    let settleTimer = 0;
    setSettled(false);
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
        // AMap paints a light canvas before the dark style/tiles settle. Keep
        // the page-coloured cover until the first complete frame.
        map.on?.("complete", () => {
          if (!cancelled) setSettled(true);
        });
        settleTimer = window.setTimeout(() => setSettled(true), 8000);
        setReady(true);
      })
      .catch((caught: unknown) => {
        if (!cancelled) {
          setSettled(true);
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      });
    return () => {
      cancelled = true;
      window.clearTimeout(settleTimer);
      mapRef.current?.destroy();
      mapRef.current = null;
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
    const AMap = amapRef.current;
    if (!map || !AMap) return;

    overlaysRef.current.forEach((overlay) => map.remove(overlay));
    overlaysRef.current = [];
    const add = (overlay: unknown) => {
      map.add(overlay);
      overlaysRef.current.push(overlay);
    };

    places.forEach((place) => {
      const selected = place.id === selectedId;
      const marker = new AMap.Marker({
        position: [place.longitude, place.latitude],
        anchor: "center",
        zIndex: selected ? 150 : place.kind === "result" ? 140 : 120,
        content:
          `<span class="rf-explore-pin rf-explore-pin--${place.kind} ${
            selected ? "is-selected" : ""
          }">` +
          `<span class="rf-explore-pin__body">${
            place.kind === "visited" ? "✓" : ""
          }</span>` +
          `</span>`,
      });
      marker.on("click", () => selectRef.current(place.id));
      add(marker);
    });

    if (userLocation) {
      add(
        new AMap.Marker({
          position: [userLocation.longitude, userLocation.latitude],
          anchor: "center",
          zIndex: 160,
          content:
            '<span class="rf-explore-location"><span></span></span>',
        }),
      );
    }

    // The country view is deliberate: saved places from any city remain pins
    // on the map, but opening Explore never locks the camera to one trip.
    const selected = places.find((place) => place.id === selectedId);
    if (selected) {
      map.setZoomAndCenter(15, [selected.longitude, selected.latitude]);
    }
  }, [ready, places, selectedId, userLocation]);

  useEffect(() => {
    if (!ready || !userLocation || locateToken === 0) return;
    mapRef.current?.setZoomAndCenter(16, [
      userLocation.longitude,
      userLocation.latitude,
    ]);
  }, [ready, userLocation, locateToken]);

  return (
    <div className="rf-explore-map">
      <div ref={containerRef} className="rf-explore-map__canvas" />
      <div
        className={`rf-explore-map__cover ${settled ? "is-hidden" : ""}`}
        aria-hidden="true"
      >
        <span className="rf-explore-map__spinner" />
      </div>
      {error && <div className="rf-explore-map__error">{error}</div>}
    </div>
  );
}
