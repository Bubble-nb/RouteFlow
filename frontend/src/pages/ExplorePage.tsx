import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { ExploreMap, type ExplorePlace } from "../components/ExploreMap";
import { MapAttribution } from "../components/MapAttribution";
import { Icon } from "../components/Icon";
import { CityPickerSheet } from "../features/explore/CityPickerSheet";
import { Wordmark } from "../features/launch/Wordmark";
import {
  browserPositionToGcj,
  getBestPosition,
} from "../lib/geolocation";
import { useT } from "../lib/i18n";
import { buildAmapNavigationUrl } from "../services/navigation";
import { ApiError, api } from "../services/api";
import { storage } from "../services/storage";
import { useSettings } from "../stores/settingsStore";
import type { PoiCandidate } from "../types/api";
import type { Trip } from "../types/trip";

function resultPlace(candidate: PoiCandidate): ExplorePlace | null {
  if (candidate.longitude === null || candidate.latitude === null) return null;
  return {
    id: `poi-${candidate.poiId}`,
    name: candidate.name,
    address: candidate.address,
    city: candidate.city,
    category: candidate.category,
    longitude: candidate.longitude,
    latitude: candidate.latitude,
    kind: "result",
  };
}

function savedPlaces(trips: Trip[]): ExplorePlace[] {
  const seen = new Set<string>();
  const places: ExplorePlace[] = [];
  for (const trip of trips) {
    for (const day of trip.days) {
      for (const stop of day.stops) {
        if (!stop.coordinates) continue;
        const key = stop.poiId ?? `${stop.coordinates.longitude},${stop.coordinates.latitude}`;
        if (seen.has(key)) continue;
        seen.add(key);
        places.push({
          id: `saved-${key}`,
          name: stop.name,
          address: stop.address,
          city: stop.city,
          category: stop.category,
          longitude: stop.coordinates.longitude,
          latitude: stop.coordinates.latitude,
          kind: stop.status === "visited" ? "visited" : "saved",
          tripId: trip.id,
        });
      }
    }
  }
  return places;
}

function searchError(caught: unknown): string {
  if (caught instanceof ApiError) {
    if (caught.code === "POI_NOT_FOUND") return "没有搜到地点，换个关键词试试。";
    if (
      caught.code === "AMAP_RATE_LIMITED" ||
      caught.code === "AMAP_QUOTA_EXCEEDED"
    ) {
      return "搜索有点忙，稍后再试。";
    }
    if (caught.code === "NETWORK_ERROR") return "网络不可用，稍后再试。";
    return caught.message;
  }
  return "搜索失败，稍后再试。";
}

const CITY_KEY = "routeflow:explore-city";

export default function ExplorePage() {
  const navigate = useNavigate();
  const t = useT();
  const defaultTransport = useSettings((state) => state.defaultTransport);
  const [searchCity, setSearchCity] = useState(() => {
    try {
      return localStorage.getItem(CITY_KEY) || "北京";
    } catch {
      return "北京";
    }
  });
  const [cityOpen, setCityOpen] = useState(false);
  const [detectedCity, setDetectedCity] = useState<string | null>(null);
  const cityManualRef = useRef(false);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [keyword, setKeyword] = useState("");
  const [results, setResults] = useState<PoiCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedResult, setSelectedResult] = useState<ExplorePlace | null>(null);
  const [userLocation, setUserLocation] = useState<{
    longitude: number;
    latitude: number;
  } | null>(null);
  const [locateToken, setLocateToken] = useState(0);
  const [locating, setLocating] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    try {
      cityManualRef.current = Boolean(localStorage.getItem(CITY_KEY));
    } catch {
      cityManualRef.current = false;
    }
  }, []);

  useEffect(() => {
    let active = true;
    storage
      .listTrips()
      .then((list) => {
        if (!active) return;
        setTrips([...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const saved = useMemo(() => savedPlaces(trips), [trips]);
  const mapPlaces = useMemo(() => {
    if (!selectedResult) return saved;
    return saved.some((place) => place.id === selectedResult.id)
      ? saved
      : [...saved, selectedResult];
  }, [saved, selectedResult]);
  const selected = useMemo(
    () =>
      saved.find((place) => place.id === selectedId) ??
      (selectedResult?.id === selectedId ? selectedResult : null),
    [saved, selectedId, selectedResult],
  );

  const runSearch = async (overrideCity?: string) => {
    const value = keyword.trim();
    const city = (overrideCity ?? searchCity).trim();
    if (!value || searching) return;
    setSearching(true);
    try {
      // Limit the POI query to the selected city; AMap otherwise falls back to
      // Beijing for an unconstrained keyword search.
      const response = await api.searchPoi({
        keyword: value,
        city: city || undefined,
        limit: 8,
      });
      const withCoordinates = response.candidates.filter(
        (candidate) => candidate.longitude !== null && candidate.latitude !== null,
      );
      setResults(response.candidates);
      if (withCoordinates.length > 0) {
        const first = resultPlace(withCoordinates[0]);
        setSelectedResult(first);
        setSelectedId(first?.id ?? null);
      } else {
        setSelectedResult(null);
        setSelectedId(null);
      }
    } catch (caught) {
      setToast(searchError(caught));
    } finally {
      setSearching(false);
    }
  };

  const applyCity = (city: string) => {
    const value = city.trim();
    if (!value) return;
    cityManualRef.current = true;
    setSearchCity(value);
    setDetectedCity((current) => current ?? value);
    try {
      localStorage.setItem(CITY_KEY, value);
    } catch {
      // Private mode may refuse storage; the in-memory choice still works.
    }
    setResults([]);
    setSelectedResult(null);
    setSelectedId(null);
    if (keyword.trim()) {
      void runSearch(value);
    }
  };

  const selectMapPlace = (id: string) => {
    setSelectedId(id);
    if (saved.some((place) => place.id === id)) {
      setSelectedResult(null);
      setResults([]);
      return;
    }
    if (selectedResult?.id === id) {
      setResults([]);
    }
  };

  const selectResult = (candidate: PoiCandidate) => {
    const place = resultPlace(candidate);
    if (!place) {
      setToast("这个地点没有坐标，无法在地图上显示。");
      return;
    }
    setSelectedResult(place);
    setSelectedId(place.id);
    setResults([]);
  };

  const locate = () => {
    if (!window.isSecureContext) {
      setToast("定位需要 HTTPS 或 localhost；局域网 HTTP 下暂不可用。");
      return;
    }
    if (!navigator.geolocation) {
      setToast("当前浏览器不支持定位。");
      return;
    }
    setLocating(true);
    void getBestPosition()
      .then((position) => {
        const display = browserPositionToGcj(position);
        setUserLocation({
          longitude: display.longitude,
          latitude: display.latitude,
        });
        setLocateToken((value) => value + 1);
        setLocating(false);
        void api
          .reverseGeocode({
            longitude: display.longitude,
            latitude: display.latitude,
          })
          .then((place) => {
            const city = place.city?.trim().replace(/市$/u, "");
            if (!city) return;
            setDetectedCity(city);
            if (!cityManualRef.current) setSearchCity(city);
          })
          .catch(() => undefined);
        if (display.accuracyMeters > 80) {
          setToast(
            `已定位（约 ${Math.round(display.accuracyMeters)} 米）；可以搜索地点来精确查看。`,
          );
        }
      })
      .catch(() => {
        setLocating(false);
        setToast("没有拿到当前位置，请检查定位权限，或改用搜索地点。");
      });
  };

  // Opening Explore should offer the user's real position immediately; the
  // locate button remains available for a manual refresh.
  useEffect(() => {
    locate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const navigateToSelected = () => {
    if (!selected) return;
    try {
      const mode = defaultTransport === "unknown" ? "walking" : defaultTransport;
      const url = buildAmapNavigationUrl({
        name: selected.name,
        longitude: selected.longitude,
        latitude: selected.latitude,
        mode,
      });
      const popup = window.open(url, "_blank", "noopener,noreferrer");
      if (!popup) window.location.href = url;
    } catch {
      setToast("无法生成导航链接。");
    }
  };

  return (
    <div className="rf-app rf-travel-app rf-explore-app">
      <div className="rf-explore-map-wrap">
        <ExploreMap
          places={mapPlaces}
          selectedId={selectedId}
          userLocation={userLocation}
          locateToken={locateToken}
          onSelect={selectMapPlace}
        />
        <div className="rf-explore__shade" aria-hidden="true" />
      </div>

      <header className="rf-explore__top">
        <div className="rf-explore__brand">
          <span className="rf-explore__wordmark" aria-label="RouteFlow">
            <Wordmark />
          </span>
          <button
            type="button"
            className="rf-explore__city"
            onClick={() => setCityOpen(true)}
            aria-label={t("选择城市")}
          >
            {searchCity || t("选择城市")}
            <Icon name="chevronDown" size={13} />
          </button>
        </div>
        <form
          className="rf-explore__search liquid-glass-light"
          onSubmit={(event) => {
            event.preventDefault();
            void runSearch();
          }}
        >
          <Icon name="search" size={18} />
          <input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder={
              searchCity ? `${searchCity} · ${t("搜索地点")}` : t("搜索地点")
            }
            aria-label={t("搜索地点")}
            enterKeyHint="search"
          />
          {keyword && (
            <button
              type="button"
              className="rf-explore__clear"
              onClick={() => {
                setKeyword("");
                setResults([]);
              }}
              aria-label={t("清空")}
            >
              <Icon name="close" size={14} />
            </button>
          )}
        </form>
      </header>

      <button
        type="button"
        className="rf-explore__locate liquid-glass-clear"
        onClick={locate}
        disabled={locating}
        aria-label={t("回到当前位置")}
      >
        <Icon name="location" size={20} />
      </button>

      <button
        type="button"
        className="rf-explore__journey liquid-glass-clear"
        onClick={() => navigate("/journey", { state: { from: window.location.pathname + window.location.search } })}
        aria-label={t("开始循游")}
      >
        <Icon name="navigate" size={20} />
      </button>

      {(searching || results.length > 0 || selected) && (
      <section className="rf-explore__panel liquid-glass-light">
        {searching ? (
          <div className="rf-explore__panel-state">
            <span className="rf-explore__spinner" aria-hidden="true" />
            <p>{t("搜索中…")}</p>
          </div>
        ) : results.length > 0 ? (
          <div className="rf-explore__results">
            <div className="rf-explore__panel-head">
              <p>{t("搜索结果")}</p>
              <button
                type="button"
                onClick={() => {
                  setResults([]);
                  setSelectedResult(null);
                  setSelectedId(null);
                }}
              >
                {t("取消")}
              </button>
            </div>
            <div className="rf-explore__result-list">
              {results.slice(0, 6).map((candidate) => (
                <button
                  key={candidate.poiId}
                  type="button"
                  className="rf-explore__result"
                  onClick={() => selectResult(candidate)}
                >
                  <span className="rf-explore__result-dot" />
                  <span>
                    <strong>{candidate.name}</strong>
                    <small>
                      {[candidate.city, candidate.address].filter(Boolean).join(" · ") ||
                        t("暂无地址")}
                    </small>
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : selected ? (
          <div className="rf-explore__place">
            <div className="rf-explore__place-head">
              <span className="rf-explore__place-type">
                {selected.city ?? ""}
                {selected.category ? ` · ${selected.category}` : ""}
              </span>
              <button
                type="button"
                className="rf-explore__close"
                onClick={() => {
                  setSelectedId(null);
                  setSelectedResult(null);
                }}
                aria-label={t("关闭")}
              >
                <Icon name="close" size={15} />
              </button>
            </div>
            <h1>{selected.name}</h1>
            <p>{selected.address || t("暂无地址")}</p>
            <div className="rf-explore__place-actions">
              {selected.tripId && (
                <button
                  type="button"
                  className="rf-explore__action rf-explore__action--primary"
                  onClick={() => navigate(`/trip/${selected.tripId}`)}
                >
                  {t("查看旅程")}
                </button>
              )}
              <button type="button" className="rf-explore__action" onClick={navigateToSelected}>
                <Icon name="navigate" size={16} />
                {t("高德导航")}
              </button>
            </div>
          </div>
        ) : null}
      </section>
      )}

      <MapAttribution className="rf-explore__attribution" />

      {toast && <div className="rf-toast">{toast}</div>}

      <CityPickerSheet
        open={cityOpen}
        selected={searchCity}
        currentCity={detectedCity}
        onClose={() => setCityOpen(false)}
        onSelect={applyCity}
      />
    </div>
  );
}
