import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { Icon } from "../components/Icon";
import { formatDistance, formatDuration } from "../lib/format";
import { useT } from "../lib/i18n";
import { TRAVEL_MODES, tripTravelMode, type TripTravelMode } from "../lib/travelModes";
import { ApiError, api } from "../services/api";
import { storage } from "../services/storage";
import type { OptimizeObjective, OptimizeRequest, OptimizeResult } from "../types/api";
import type { Trip } from "../types/trip";

function errorMessage(caught: unknown): string {
  if (caught instanceof ApiError) return caught.message;
  if (caught instanceof Error) return caught.message;
  return "优化失败，请稍后再试";
}

function savedLabel(value: number | null, formatter: (seconds: number) => string, t: (text: string) => string) {
  if (value === null || value === 0) return "—";
  return `${value > 0 ? t("节省") : t("增加")} ${formatter(Math.abs(value))}`;
}

export default function OptimizePage() {
  const { tripId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const t = useT();
  const requestedDay = Number(searchParams.get("day"));
  const [trip, setTrip] = useState<Trip | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [dayIndex, setDayIndex] = useState(
    Number.isInteger(requestedDay) && requestedDay > 0 ? requestedDay - 1 : 0,
  );
  const [selectedMode, setSelectedMode] = useState<TripTravelMode | null>(null);
  const [objective, setObjective] = useState<OptimizeObjective>("distance");
  const [fixedStart, setFixedStart] = useState(true);
  const [fixedEnd, setFixedEnd] = useState(true);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<OptimizeResult | null>(null);

  useEffect(() => {
    if (!tripId) {
      setNotFound(true);
      return;
    }
    let active = true;
    storage
      .getTrip(tripId)
      .then((found) => {
        if (!active) return;
        if (!found) {
          setNotFound(true);
          return;
        }
        setTrip(found);
        setDayIndex((current) =>
          current >= found.days.length ? 0 : current,
        );
      })
      .catch(() => {
        if (active) setNotFound(true);
      });
    return () => {
      active = false;
    };
  }, [tripId]);

  const day = trip?.days[dayIndex];
  const stops = day?.stops ?? [];
  const tripMode = trip ? tripTravelMode(trip) : "walking";
  const mode = selectedMode ?? tripMode;
  const allCoordinates = stops.every((stop) => Boolean(stop.coordinates));
  const canOptimize = stops.length >= 2 && stops.length <= 15 && allCoordinates;

  const lockedStops = useMemo(
    () => stops.filter((stop) => stop.orderLocked || stop.timeLocked),
    [stops],
  );

  const resetResult = () => {
    setResult(null);
    setError(null);
  };

  const run = async () => {
    if (!trip || !day || !canOptimize || loading) return;
    setLoading(true);
    setError(null);
    setResult(null);
    const payload: OptimizeRequest = {
      stops: stops.map((stop) => ({
        id: stop.id,
        name: stop.name,
        longitude: stop.coordinates?.longitude ?? 0,
        latitude: stop.coordinates?.latitude ?? 0,
        arrivalTime: stop.arrivalTime,
        stayMinutes: stop.stayMinutes,
        orderLocked: stop.orderLocked,
        timeLocked: stop.timeLocked,
        required: stop.required,
        optional: stop.optional,
      })),
      mode,
      objective,
      city: day.city ?? trip.cities[0] ?? undefined,
      fixedStart,
      fixedEnd,
    };
    try {
      const optimized = await api.optimize(payload);
      setResult(optimized);
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setLoading(false);
    }
  };

  const apply = async () => {
    if (!trip || !day || !result || !result.feasible || !result.improved || saving) return;
    setSaving(true);
    setError(null);
    try {
      const fresh = await storage.getTrip(trip.id);
      if (!fresh) throw new Error(t("行程不存在。"));
      const freshDay = fresh.days[dayIndex];
      if (!freshDay) throw new Error(t("这一天不存在。"));
      const byId = new Map(freshDay.stops.map((stop) => [stop.id, stop]));
      const ordered = result.optimizedOrder
        .map((item) => byId.get(item.id))
        .filter((stop): stop is NonNullable<typeof stop> => Boolean(stop));
      if (ordered.length !== freshDay.stops.length) {
        throw new Error(t("行程已发生变化，请重新优化。"));
      }
      const modeChanged = mode !== tripTravelMode(fresh);
      const updatedTrip: Trip = {
        ...fresh,
        travelMode: mode,
        days: fresh.days.map((item, index) => {
          const baseStops = modeChanged
            ? item.stops.map((stop) => ({ ...stop, transportToNext: mode }))
            : item.stops;
          return {
            ...item,
            defaultTransport: modeChanged ? mode : item.defaultTransport,
            stops:
              index === dayIndex
                ? ordered.map((stop, order) => ({
                    ...stop,
                    transportToNext: modeChanged ? mode : stop.transportToNext,
                    order: order + 1,
                  }))
                : baseStops,
            segments: index === dayIndex || modeChanged ? [] : item.segments,
          };
        }),
        updatedAt: new Date().toISOString(),
      };
      await storage.saveTrip(updatedTrip);
      navigate(`/trip/${fresh.id}?day=${dayIndex + 1}`, { viewTransition: true, flushSync: true });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("应用优化失败。"));
    } finally {
      setSaving(false);
    }
  };

  const back = () => {
    if (!trip) {
      navigate("/", { viewTransition: true, flushSync: true });
      return;
    }
    navigate(`/trip/${trip.id}?day=${dayIndex + 1}`, { viewTransition: true, flushSync: true });
  };

  if (notFound) {
    return (
      <div className="rf-app rf-center">
        <p className="rf-note">{t("行程不存在。")}</p>
        <button type="button" className="rf-btn rf-btn--primary" onClick={() => navigate("/")}>
          {t("返回首页")}
        </button>
      </div>
    );
  }

  if (!trip || !day) {
    return (
      <div className="rf-app rf-center">
        <p className="rf-note">{t("正在读取行程…")}</p>
      </div>
    );
  }

  return (
    <div className="rf-app">
      <div className="rf-optimize">
        <header className="rf-optimize__head">
          <button
            type="button"
            className="rf-icon-btn rf-glass"
            onClick={back}
            aria-label={t("返回")}
          >
            <Icon name="chevronLeft" size={20} />
          </button>
          <span className="rf-optimize__brand">RouteFlow</span>
          <span style={{ width: 40 }} />
        </header>

        <h1 className="rf-display rf-optimize__title">{t("优化路线")}</h1>
        <p className="rf-optimize__day">
          Day {dayIndex + 1} · {day.title}
        </p>

        <section className="rf-optimize__card">
          <div className="rf-optimize__field">
            <span className="rf-optimize__label">{t("优化目标")}</span>
            <div className="rf-seg" role="group" aria-label={t("优化目标")}>
              <button
                type="button"
                className={objective === "distance" ? "is-active" : ""}
                onClick={() => {
                  setObjective("distance");
                  resetResult();
                }}
              >
                {t("距离优先")}
              </button>
              <button
                type="button"
                className={objective === "time" ? "is-active" : ""}
                onClick={() => {
                  setObjective("time");
                  resetResult();
                }}
              >
                {t("时间优先")}
              </button>
            </div>
          </div>
          <div className="rf-optimize__field rf-optimize__field--mode">
            <span className="rf-optimize__label">{t("出行方式")}</span>
            <div className="rf-seg" role="group" aria-label={t("出行方式")}>
              {TRAVEL_MODES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={mode === option.value ? "is-active" : ""}
                  aria-pressed={mode === option.value}
                  onClick={() => {
                    setSelectedMode(option.value);
                    resetResult();
                  }}
                >
                  {t(option.shortKey)}
                </button>
              ))}
            </div>
          </div>
          <div className="rf-optimize__row">
            <span>{t("固定起点")}</span>
            <button
              type="button"
              role="switch"
              aria-checked={fixedStart}
              className={`rf-switch ${fixedStart ? "is-on" : ""}`}
              onClick={() => {
                setFixedStart((value) => !value);
                resetResult();
              }}
            >
              <span />
            </button>
          </div>
          <div className="rf-optimize__row">
            <span>{t("固定终点")}</span>
            <button
              type="button"
              role="switch"
              aria-checked={fixedEnd}
              className={`rf-switch ${fixedEnd ? "is-on" : ""}`}
              onClick={() => {
                setFixedEnd((value) => !value);
                resetResult();
              }}
            >
              <span />
            </button>
          </div>
          {lockedStops.length > 0 && (
            <div className="rf-optimize__locks">
              <span className="rf-optimize__label">{t("锁定与预约")}</span>
              {lockedStops.map((stop) => (
                <span key={stop.id} className="rf-optimize__lock">
                  {stop.name}
                  {stop.orderLocked ? ` · ${t("顺序锁定")}` : ""}
                  {stop.timeLocked ? ` · ${t("时间锁定")}` : ""}
                </span>
              ))}
            </div>
          )}
          <p className="rf-optimize__note">
            {t("应用优化时会同步更新整个行程的出行方式。")}
            <br />
            {t("锁定点和预约点的位置不会被移动；未校验景点开放时间。")}
          </p>
        </section>

        {!allCoordinates && (
          <p className="rf-optimize__blocked">{t("有地点还没有匹配坐标，暂时无法优化。")}</p>
        )}
        {stops.length < 2 && (
          <p className="rf-optimize__blocked">{t("至少需要两个地点才能优化。")}</p>
        )}
        {stops.length > 15 && (
          <p className="rf-optimize__blocked">{t("单日最多优化 15 个地点。")}</p>
        )}
        {error && <p className="rf-note rf-note--danger">{error}</p>}

        <button
          type="button"
          className="rf-btn rf-btn--primary rf-optimize__run"
          disabled={!canOptimize || loading}
          onClick={() => void run()}
        >
          {loading ? t("正在比较高德真实路线…") : t("开始优化")}
        </button>

        {result && (
          <section className="rf-optimize__result">
            <div className="rf-optimize__result-head">
              <h2 className="rf-display">{t("优化结果")}</h2>
              <span className={`rf-optimize__badge ${result.improved && result.feasible ? "is-good" : ""}`}>
                {result.improved && result.feasible ? t("有更优顺序") : t("保留原路线")}
              </span>
            </div>
            {result.reason && <p className="rf-optimize__reason">{result.reason}</p>}
            <div className="rf-optimize__orders">
              <div>
                <p className="rf-optimize__order-label">{t("原始顺序")}</p>
                <ol>
                  {result.originalOrder.map((item) => (
                    <li key={item.id}>{item.name}</li>
                  ))}
                </ol>
              </div>
              <div>
                <p className="rf-optimize__order-label">{t("优化后顺序")}</p>
                <ol>
                  {result.optimizedOrder.map((item) => (
                    <li key={item.id}>{item.name}</li>
                  ))}
                </ol>
              </div>
            </div>
            <div className="rf-optimize__metrics">
              <div>
                <span>{t("距离")}</span>
                <strong>
                  {result.original.distanceMeters === null
                    ? "—"
                    : formatDistance(result.original.distanceMeters)}
                </strong>
                <small>
                  {result.optimized.distanceMeters === null
                    ? "—"
                    : formatDistance(result.optimized.distanceMeters)}
                </small>
                <em>{savedLabel(result.savedDistanceMeters, (value) => formatDistance(value), t)}</em>
              </div>
              <div>
                <span>{t("交通时间")}</span>
                <strong>
                  {result.original.durationSeconds === null
                    ? "—"
                    : formatDuration(result.original.durationSeconds)}
                </strong>
                <small>
                  {result.optimized.durationSeconds === null
                    ? "—"
                    : formatDuration(result.optimized.durationSeconds)}
                </small>
                <em>{savedLabel(result.savedDurationSeconds, (value) => formatDuration(value), t)}</em>
              </div>
            </div>
            {result.constraints.length > 0 && (
              <div className="rf-optimize__constraints">
                {result.constraints.map((constraint) => (
                  <p key={`${constraint.type}-${constraint.stopId}`} className={constraint.satisfied ? "" : "is-bad"}>
                    <Icon name={constraint.satisfied ? "check" : "close"} size={13} />
                    {constraint.message}
                  </p>
                ))}
              </div>
            )}
            {result.warnings.length > 0 && (
              <div className="rf-optimize__warnings">
                {result.warnings.map((warning) => (
                  <p key={warning}>{warning}</p>
                ))}
              </div>
            )}
            <div className="rf-optimize__actions">
              <button type="button" className="rf-btn rf-btn--secondary" onClick={back}>
                {t("保留原路线")}
              </button>
              {result.feasible && result.improved && (
                <button
                  type="button"
                  className="rf-btn rf-btn--primary"
                  disabled={saving}
                  onClick={() => void apply()}
                >
                  {saving ? t("应用中…") : t("应用优化")}
                </button>
              )}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
