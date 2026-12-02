import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { Icon } from "../components/Icon";
import { MomentComposer } from "../features/moments/components/MomentComposer";
import {
  executionProgress,
  isActionable,
  nextActionStop,
  resolveActionStop,
  withStopStatus,
} from "../features/execution/state";
import { formatShortDate, MODE_ICON, MODE_LABEL, stopUnit } from "../lib/format";
import { useT } from "../lib/i18n";
import { tripTravelMode } from "../lib/travelModes";
import { buildAmapNavigationUrl } from "../services/navigation";
import { storage } from "../services/storage";
import type { Stop, StopStatus, TransportMode, Trip } from "../types/trip";

function executionKey(tripId: string, dayIndex: number): string {
  return `routeflow:execution:${tripId}:${dayIndex}`;
}

function executionScrollKey(tripId: string, dayIndex: number): string {
  return `routeflow:execution-scroll:${tripId}:${dayIndex}`;
}

function clampDay(value: number, count: number): number {
  if (!Number.isInteger(value) || value < 0) return 0;
  return Math.min(value, Math.max(0, count - 1));
}

export default function ExecutionPage() {
  const { tripId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const t = useT();
  const requestedDay = Number(searchParams.get("day"));

  const [trip, setTrip] = useState<Trip | null>(null);
  const [dayIndex, setDayIndex] = useState(0);
  const [activeStopId, setActiveStopId] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [restoredScroll, setRestoredScroll] = useState<number | null>(null);
  const [momentOpen, setMomentOpen] = useState(false);
  const [momentStopId, setMomentStopId] = useState<string | null>(null);
  const [momentComposerKey, setMomentComposerKey] = useState(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const sessionTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!tripId) {
      setNotFound(true);
      setLoading(false);
      return;
    }
    let active = true;
    storage
      .getTrip(tripId)
      .then(async (found) => {
        if (!active) return;
        if (!found) {
          setNotFound(true);
          return;
        }
        const index = clampDay(
          Number.isInteger(requestedDay) && requestedDay > 0
            ? requestedDay - 1
            : 0,
          found.days.length,
        );
        const targetDay = found.days[index];
        const targetStops = targetDay?.stops ?? [];
        const localStored = sessionStorage.getItem(executionKey(found.id, index));
        const session = await storage.getSession().catch(() => null);
        if (!active) return;
        const sessionMatches =
          session?.activeTripId === found.id &&
          session.activeDayId === targetDay?.id;
        const stored =
          localStored ?? (sessionMatches ? session?.selectedStopId ?? null : null);
        const next = resolveActionStop(targetStops, stored);
        setTrip(found);
        setDayIndex(index);
        setActiveStopId(next?.id ?? null);
        setRestoredScroll(sessionMatches ? session?.listScrollOffset ?? null : null);
      })
      .catch(() => {
        if (active) setNotFound(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [tripId, requestedDay]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!trip || !activeStopId) return;
    sessionStorage.setItem(executionKey(trip.id, dayIndex), activeStopId);
  }, [trip, dayIndex, activeStopId]);

  useEffect(() => {
    if (!trip) return;
    const activeDay = trip.days[dayIndex];
    void storage
      .saveSession({
        activeTripId: trip.id,
        activeDayId: activeDay?.id ?? null,
        selectedStopId: activeStopId,
        activePage: "execution",
        listScrollOffset: scrollRef.current?.scrollTop ?? 0,
      })
      .catch(() => undefined);
  }, [trip, dayIndex, activeStopId]);

  useEffect(() => {
    if (loading || !trip) return;
    const container = scrollRef.current;
    if (!container) return;
    const key = executionScrollKey(trip.id, dayIndex);
    const localSaved = Number(sessionStorage.getItem(key));
    const saved =
      Number.isFinite(localSaved) && localSaved > 0
        ? localSaved
        : restoredScroll ?? 0;
    let frame = 0;
    if (saved > 0) {
      frame = window.requestAnimationFrame(() => {
        container.scrollTo({ top: saved, behavior: "auto" });
      });
    }
    const saveScroll = () => {
      sessionStorage.setItem(key, String(container.scrollTop));
      if (sessionTimerRef.current !== null) {
        window.clearTimeout(sessionTimerRef.current);
      }
      sessionTimerRef.current = window.setTimeout(() => {
        sessionTimerRef.current = null;
        void storage
          .saveSession({ listScrollOffset: container.scrollTop })
          .catch(() => undefined);
      }, 240);
    };
    container.addEventListener("scroll", saveScroll, { passive: true });
    return () => {
      window.cancelAnimationFrame(frame);
      container.removeEventListener("scroll", saveScroll);
      if (sessionTimerRef.current !== null) {
        window.clearTimeout(sessionTimerRef.current);
        sessionTimerRef.current = null;
      }
    };
  }, [loading, trip?.id, dayIndex, restoredScroll]);

  const day = trip?.days[dayIndex];
  const stops = day?.stops ?? [];
  const progress = executionProgress(stops);
  const activeStop =
    stops.find((stop) => stop.id === activeStopId && isActionable(stop)) ?? null;
  const activeIndex = activeStop
    ? stops.findIndex((stop) => stop.id === activeStop.id)
    : -1;
  const incomingMode: TransportMode =
    activeIndex > 0
      ? stops[activeIndex - 1]?.transportToNext ?? day?.defaultTransport ?? "walking"
      : day?.defaultTransport ?? "walking";
  const mode =
    incomingMode === "unknown" && trip ? tripTravelMode(trip) : incomingMode;
  const progressPercent =
    progress.total > 0 ? Math.round((progress.visited / progress.total) * 100) : 0;
  const doneTitle = t("今天的路线走完了");
  const doneTitleUnits = Array.from(doneTitle).some((unit) => (unit.codePointAt(0) ?? 0) > 0xff) && !/\s/.test(doneTitle)
    ? Array.from(doneTitle)
    : doneTitle.split(/(\s+)/).filter(Boolean);

  const navigationUrl = useMemo(() => {
    if (!activeStop?.coordinates) return null;
    try {
      return buildAmapNavigationUrl({
        name: activeStop.name,
        longitude: activeStop.coordinates.longitude,
        latitude: activeStop.coordinates.latitude,
        poiId: activeStop.poiId ?? undefined,
        mode: mode === "unknown" ? "walking" : mode,
      });
    } catch {
      return null;
    }
  }, [activeStop, mode]);

  const selectDay = (index: number) => {
    if (!trip) return;
    const targetStops = trip.days[index]?.stops ?? [];
    const stored = sessionStorage.getItem(executionKey(trip.id, index));
    const next = resolveActionStop(targetStops, stored);
    setRestoredScroll(null);
    setDayIndex(index);
    setActiveStopId(next?.id ?? null);
    const params = new URLSearchParams(searchParams);
    params.set("day", String(index + 1));
    setSearchParams(params, { replace: true });
  };

  const commitStops = async (nextStops: Stop[], nextActiveId?: string | null) => {
    if (!trip || !day) return;
    const updated: Trip = {
      ...trip,
      days: trip.days.map((item, index) =>
        index === dayIndex ? { ...item, stops: nextStops } : item,
      ),
      updatedAt: new Date().toISOString(),
    };
    setTrip(updated);
    if (nextActiveId !== undefined) setActiveStopId(nextActiveId);
    try {
      await storage.saveTrip(updated);
    } catch {
      setToast(t("保存失败，请稍后再试"));
    }
  };

  const setStatus = async (stopId: string, status: StopStatus) => {
    if (!trip || !day) return;
    const nextStops = withStopStatus(day.stops, stopId, status);
    let nextActiveId: string | null | undefined;
    if (status === "visited" || status === "skipped") {
      nextActiveId = nextActionStop(nextStops, stopId)?.id ?? null;
    } else {
      nextActiveId = stopId;
    }
    await commitStops(nextStops, nextActiveId);
    if (status === "visited") setToast(t("已标记到达"));
    else if (status === "skipped") setToast(t("已跳过这个地点"));
    else if (status === "en_route") setToast(t("已标记正在前往"));
    else setToast(t("已恢复这个地点"));
  };

  const openNavigation = () => {
    if (!activeStop) return;
    if (!navigationUrl) {
      setToast(t("这个地点还没有可用坐标"));
      return;
    }
    if (trip) {
      void storage
        .saveSession({
          activeTripId: trip.id,
          activeDayId: day?.id ?? null,
          selectedStopId: activeStop.id,
          activePage: "execution",
          listScrollOffset: scrollRef.current?.scrollTop ?? 0,
        })
        .catch(() => undefined);
    }
    void setStatus(activeStop.id, "en_route");
    const popup = window.open(navigationUrl, "_blank", "noopener,noreferrer");
    if (!popup) {
      window.location.href = navigationUrl;
    }
    setToast(t("已交给高德，返回后请确认到达"));
  };

  const copyActive = async () => {
    if (!activeStop) return;
    const text = [
      activeStop.name,
      activeStop.address,
      activeStop.coordinates
        ? `${activeStop.coordinates.longitude},${activeStop.coordinates.latitude}`
        : "",
    ]
      .filter(Boolean)
      .join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setToast(t("已复制地点信息"));
    } catch {
      setToast(t("复制失败，请手动记录地点"));
    }
  };


  const statusIcon = (status: StopStatus) => {
    if (status === "visited") return <Icon name="check" size={13} />;
    if (status === "skipped") return <Icon name="close" size={13} />;
    if (status === "en_route") return <Icon name="navigate" size={13} />;
    return <span className="rf-exec-stop__dot" />;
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

  if (loading || !trip || !day) {
    return (
      <div className="rf-app rf-center">
        <p className="rf-note">{t("正在进入执行模式…")}</p>
      </div>
    );
  }

  return (
    <div className="rf-app rf-exec-app">
      <div className="rf-exec" ref={scrollRef}>
        <header className="rf-exec__head">
          <button
            type="button"
            className="rf-icon-btn rf-glass"
            onClick={() =>
              navigate(`/trip/${trip.id}?day=${dayIndex + 1}`, {
                viewTransition: true,
                flushSync: true,
              })
            }
            aria-label={t("返回路书")}
          >
            <Icon name="chevronLeft" size={20} />
          </button>
          <span className="rf-exec__brand">RouteFlow</span>
          <button
            type="button"
            className="rf-icon-btn rf-glass rf-exec__head-action"
            onClick={() => {
              setMomentStopId(null);
              setMomentComposerKey((value) => value + 1);
              setMomentOpen(true);
            }}
            aria-label={t("记录 Moment")}
          >
            <Icon name="camera" size={19} />
          </button>
        </header>

        <section className="rf-exec__hero">
          <p className="rf-exec__eyebrow">
            Day {day.dayNumber} · {formatShortDate(day.date)}
          </p>
          <h1 className="rf-display rf-exec__title">{day.title}</h1>
          <div className="rf-exec__progress">
            <div className="rf-exec__progress-copy">
              <span>
                {t("已完成")} <strong>{progress.visited}</strong> / {progress.total}
              </span>
              <span>
                {t("跳过")} {progress.skipped}
              </span>
            </div>
            <div className="rf-exec__bar" aria-hidden="true">
              <span style={{ width: `${progressPercent}%` }} />
            </div>
          </div>
        </section>

        {trip.days.length > 1 && (
          <div className="rf-exec__days" role="tablist" aria-label={t("选择日期")}>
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

        {activeStop ? (
          <section className="rf-exec__next">
            <div className="rf-exec__next-head">
              <span className="rf-exec__label">
                {activeStop.status === "en_route" ? t("正在前往") : t("下一站")}
              </span>
              <span className={`rf-exec__status rf-exec__status--${activeStop.status}`}>
                {t("第 {n} 站").replace("{n}", String(activeIndex + 1))}
              </span>
            </div>
            <h2 className="rf-display rf-exec__stop-name">{activeStop.name}</h2>
            <p className="rf-exec__address">{activeStop.address || t("暂无地址")}</p>
            <div className="rf-exec__meta">
              <span>
                <Icon name={MODE_ICON[mode]} size={15} />
                {t(MODE_LABEL[mode])}
              </span>
              {activeStop.stayMinutes !== null && (
                <span>
                  {t("停留")} {activeStop.stayMinutes} {t("分钟")}
                </span>
              )}
              {activeStop.arrivalTime && <span>{activeStop.arrivalTime}</span>}
            </div>
            {activeStop.notes && <p className="rf-exec__note">{activeStop.notes}</p>}

            <button
              type="button"
              className="rf-btn rf-btn--primary rf-exec__navigate"
              onClick={openNavigation}
              disabled={!navigationUrl}
            >
              <Icon name="navigate" size={18} />
              {activeStop.status === "en_route"
                ? t("再次打开高德导航")
                : t("打开高德地图导航")}
            </button>
            <div className="rf-exec__actions">
              <button
                type="button"
                className="rf-btn rf-btn--secondary"
                onClick={() => void setStatus(activeStop.id, "visited")}
              >
                <Icon name="check" size={16} />
                {t("标记已到达")}
              </button>
              <button
                type="button"
                className="rf-exec__skip"
                onClick={() => void setStatus(activeStop.id, "skipped")}
              >
                {t("跳过此地点")}
              </button>
            </div>
            <button type="button" className="rf-exec__fallback" onClick={() => void copyActive()}>
              {navigationUrl ? t("无法打开高德？复制地点信息") : t("复制地点信息")}
            </button>
            <button
              type="button"
              className="rf-exec__moment"
              onClick={() => {
                setMomentStopId(activeStop.id);
                setMomentComposerKey((value) => value + 1);
                setMomentOpen(true);
              }}
            >
              <Icon name="camera" size={15} />
              {t("记录此处 Moment")}
            </button>
          </section>
        ) : (
          <section className="rf-exec__done">
            <span className="rf-exec__done-icon">
              <Icon name="check" size={22} />
            </span>
            <p className="rf-exec__label">{t("今日完成")}</p>
            <h2 className="rf-display rf-exec__done-title" aria-label={doneTitle}>
              {doneTitleUnits.map((unit, index) =>
                /^\s+$/.test(unit) ? (
                  <span key={`space-${index}`} className="rf-exec__done-space">
                    {unit}
                  </span>
                ) : (
                  <span
                    key={`${unit}-${index}`}
                    className="rf-exec__done-word"
                    style={{ animationDelay: `${80 + index * 45}ms` }}
                  >
                    {unit}
                  </span>
                ),
              )}
            </h2>
            <button
              type="button"
              className="rf-btn rf-exec__done-back"
              onClick={() =>
                navigate(`/trip/${trip.id}?day=${dayIndex + 1}`, {
                  viewTransition: true,
                  flushSync: true,
                })
              }
            >
              <Icon name="chevronLeft" size={14} />
              {t("返回路书")}
            </button>
          </section>
        )}

        <section className="rf-exec__list-section">
          <div className="rf-exec__list-head">
            <h2 className="rf-display">{t("今日全部行程")}</h2>
            <span>
              {stops.length} {stopUnit(stops.length)}
            </span>
          </div>
          <ul className="rf-exec__list">
            {stops.map((stop, index) => (
              <li
                key={stop.id}
                className={`rf-exec-stop rf-exec-stop--${stop.status} ${
                  activeStop?.id === stop.id ? "is-active" : ""
                }`}
              >
                <button
                  type="button"
                  className="rf-exec-stop__main"
                  onClick={() => {
                    if (isActionable(stop)) setActiveStopId(stop.id);
                  }}
                  disabled={!isActionable(stop)}
                >
                  <span className="rf-exec-stop__status">{statusIcon(stop.status)}</span>
                  <span className="rf-exec-stop__text">
                    <span className="rf-exec-stop__name">{stop.name}</span>
                    <span className="rf-exec-stop__meta">
                      {stop.arrivalTime ?? "--:--"} · {t(MODE_LABEL[stop.transportToNext])}
                    </span>
                  </span>
                  <span className="rf-exec-stop__index">{index + 1}</span>
                </button>
                {(stop.status === "visited" || stop.status === "skipped") && (
                  <button
                    type="button"
                    className="rf-exec-stop__restore"
                    onClick={() => void setStatus(stop.id, "pending")}
                  >
                    {t("恢复")}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>

      <MomentComposer
        key={momentComposerKey}
        open={momentOpen}
        trips={[trip]}
        context={{
          tripId: trip.id,
          dayId: day.id,
          stopId: momentStopId,
        }}
        onClose={() => setMomentOpen(false)}
        onSaved={() => setToast(t("已保存到本机"))}
      />

      {toast && <div className="rf-toast">{toast}</div>}
    </div>
  );
}
