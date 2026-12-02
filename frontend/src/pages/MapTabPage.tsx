import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { Icon } from "../components/Icon";
import { TripMap } from "../components/TripMap";
import { useDayRoutes } from "../features/trips/useDayRoutes";
import { formatDistance, formatDuration } from "../lib/format";
import { useT } from "../lib/i18n";
import { storage } from "../services/storage";
import { useSettings } from "../stores/settingsStore";
import type { RouteSegment, Trip } from "../types/trip";

export default function MapTabPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const t = useT();
  const showStats = useSettings((state) => state.showStats);
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [trip, setTrip] = useState<Trip | null>(null);
  const [dayIndex, setDayIndex] = useState(0);
  const [focusStopId, setFocusStopId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const tripRef = useRef<Trip | null>(null);
  const requestedTrip = searchParams.get("trip");
  const requestedDay = Number(searchParams.get("day"));

  useEffect(() => {
    let active = true;
    storage
      .listTrips()
      .then((list) => {
        if (!active) return;
        const sorted = [...list].sort((a, b) =>
          b.updatedAt.localeCompare(a.updatedAt),
        );
        setTrips(sorted);
        const target =
          sorted.find((item) => item.id === requestedTrip) ?? sorted[0] ?? null;
        setTrip(target);
        if (target) {
          const requested = Number.isInteger(requestedDay) && requestedDay > 0
            ? requestedDay - 1
            : 0;
          setDayIndex(Math.min(requested, Math.max(0, target.days.length - 1)));
        }
      })
      .catch(() => {
        if (active) setTrips([]);
      });
    return () => {
      active = false;
    };
  }, [requestedTrip, requestedDay]);

  useEffect(() => {
    tripRef.current = trip;
  }, [trip]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const saveSegments = useCallback(
    (nextSegments: RouteSegment[]) => {
      const current = tripRef.current;
      const currentDay = current?.days[dayIndex];
      if (!current || !currentDay) return;
      if (JSON.stringify(currentDay.segments) === JSON.stringify(nextSegments)) {
        return;
      }
      const updated: Trip = {
        ...current,
        days: current.days.map((item, index) =>
          index === dayIndex ? { ...item, segments: nextSegments } : item,
        ),
        updatedAt: new Date().toISOString(),
      };
      tripRef.current = updated;
      setTrip(updated);
      void storage.saveTrip(updated).catch(() => {
        setToast("保存失败，请稍后再试");
      });
    },
    [dayIndex],
  );

  const { segments, loading, error, reload } = useDayRoutes(
    trip,
    dayIndex,
    saveSegments,
  );
  const day = trip?.days[dayIndex];
  const stops = day?.stops ?? [];

  const stats = useMemo(() => {
    const ready = segments.filter((segment) => segment.status === "ready");
    return {
      distance: ready.reduce((sum, item) => sum + (item.distanceMeters ?? 0), 0),
      duration: ready.reduce((sum, item) => sum + (item.durationSeconds ?? 0), 0),
      ready: ready.length,
      total: segments.length,
    };
  }, [segments]);

  const selectTrip = (id: string) => {
    const next = trips?.find((item) => item.id === id) ?? null;
    if (!next) return;
    setTrip(next);
    setDayIndex(0);
    setFocusStopId(null);
    const params = new URLSearchParams();
    params.set("trip", next.id);
    params.set("day", "1");
    setSearchParams(params, { replace: true });
  };

  const selectDay = (index: number) => {
    setDayIndex(index);
    setFocusStopId(null);
    const params = new URLSearchParams(searchParams);
    params.set("trip", trip?.id ?? "");
    params.set("day", String(index + 1));
    setSearchParams(params, { replace: true });
  };

  if (trips === null) {
    return (
      <div className="rf-app rf-app--map rf-center">
        <p className="rf-note">{t("正在读取行程…")}</p>
      </div>
    );
  }

  if (!trip || !day) {
    return (
      <div className="rf-app rf-app--map rf-map-tab">
        <div className="rf-map-tab__empty">
          <h2>{t("还没有可查看的行程")}</h2>
          <p>{t("先导入一份攻略，或手动建立第一条旅行路书。")}</p>
          <button type="button" onClick={() => navigate("/new")}>
            {t("新建行程")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rf-app rf-app--map rf-map-tab">
      <TripMap
        stops={stops}
        segments={segments}
        currentStopId={
          stops.find((stop) => stop.status === "en_route")?.id ??
          stops.find((stop) => stop.status === "pending")?.id ??
          null
        }
        focusStopId={focusStopId}
        onStopClick={setFocusStopId}
      />

      <div className="rf-map-tab__top">
        <div className="rf-map-tab__bar">
          <div className="rf-map-tab__title">
            <strong>{trip.title}</strong>
            <span>
              Day {day.dayNumber}
              {day.title ? ` · ${day.title}` : ""}
            </span>
          </div>
          {trips.length > 1 && (
            <select
              className="rf-map-tab__select"
              value={trip.id}
              onChange={(event) => selectTrip(event.target.value)}
              aria-label={t("选择旅行")}
            >
              {trips.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          )}
        </div>

        {trip.days.length > 1 && (
          <div className="rf-map-tab__days" role="tablist" aria-label={t("选择日期")}>
            {trip.days.map((item, index) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={index === dayIndex}
                className={index === dayIndex ? "is-active" : ""}
                onClick={() => selectDay(index)}
              >
                Day {item.dayNumber}
              </button>
            ))}
          </div>
        )}
      </div>

      <section className="rf-map-tab__panel">
        <div className="rf-map-tab__summary">
          <h2>
            {stops.length} {t("个地点")}
          </h2>
          <span>
            {!showStats
              ? ""
              : loading
                ? t("规划中…")
                : stats.total === 0
                  ? t("未规划")
                  : `${formatDistance(stats.distance)} · ${formatDuration(stats.duration)}`}
          </span>
        </div>
        {(error || (!loading && stats.ready < stats.total)) && (
          <p className="rf-map-tab__warning">
            <Icon name="info" size={13} />
            {error
              ? t(error)
              : t("部分路段待规划，距离和时间不完整。")}
            <button type="button" onClick={reload}>
              {t("重新规划")}
            </button>
          </p>
        )}
        <div className="rf-map-tab__actions">
          <button
            type="button"
            onClick={() =>
              navigate(`/trip/${trip.id}?day=${dayIndex + 1}`, {
                viewTransition: true,
                flushSync: true,
              })
            }
          >
            {t("打开路书")}
          </button>
          <button
            type="button"
            onClick={() =>
              navigate(`/trip/${trip.id}/edit?day=${dayIndex + 1}`, {
                viewTransition: true,
                flushSync: true,
              })
            }
          >
            {t("编辑行程")}
          </button>
        </div>
      </section>

      {toast && <div className="rf-toast">{toast}</div>}
    </div>
  );
}
