import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";

import { AddStopSheet } from "../components/AddStopSheet";
import { BottomSheet } from "../components/BottomSheet";
import { Icon } from "../components/Icon";
import { TripMap } from "../components/TripMap";
import { MomentComposer } from "../features/moments/components/MomentComposer";
import { useDayRoutes } from "../features/trips/useDayRoutes";
import { useFluidMorph } from "../lib/fluidMorph";
import {
  addDays,
  formatDayTitle,
  formatDistance,
  formatDuration,
  isoDate,
  MODE_ICON,
  MODE_LABEL,
  stopUnit,
} from "../lib/format";
import { useT } from "../lib/i18n";
import { createId } from "../lib/id";
import { TRAVEL_MODES, tripTravelMode, type TripTravelMode } from "../lib/travelModes";
import { storage } from "../services/storage";
import { useSettings } from "../stores/settingsStore";
import type { PoiCandidate } from "../types/api";
import type { RouteSegment, Stop, Trip, TripDay } from "../types/trip";

export default function TripPage() {
  const { tripId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedDay = Number(searchParams.get("day"));
  const t = useT();
  const showStats = useSettings((state) => state.showStats);
  const reduceMotionSetting = useSettings((state) => state.reduceMotion);
  const [trip, setTrip] = useState<Trip | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [dayIndex, setDayIndex] = useState(
    Number.isInteger(requestedDay) && requestedDay > 0 ? requestedDay - 1 : 0,
  );
  const [focusStopId, setFocusStopId] = useState<string | null>(null);
  const [addStopOpen, setAddStopOpen] = useState(false);
  const [momentOpen, setMomentOpen] = useState(false);
  const [momentComposerKey, setMomentComposerKey] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const daySwitchRef = useRef<HTMLDivElement | null>(null);
  const dayInnerRef = useRef<HTMLDivElement | null>(null);
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [dayIndicator, setDayIndicator] = useState({ left: 0, width: 0 });

  useFluidMorph(menuOpen, menuRef, { radius: 22, duration: 520 });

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
        if (found) {
          setTrip(found);
          setDayIndex((current) => (current >= found.days.length ? 0 : current));
        } else {
          setNotFound(true);
        }
      })
      .catch(() => {
        if (active) setNotFound(true);
      });
    return () => {
      active = false;
    };
  }, [tripId]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useLayoutEffect(() => {
    const inner = dayInnerRef.current;
    const active = inner?.querySelector<HTMLElement>("button.is-active");
    if (!inner || !active) return;
    setDayIndicator({ left: active.offsetLeft, width: active.offsetWidth });
  }, [dayIndex, trip?.days.length]);

  useEffect(() => {
    const container = daySwitchRef.current;
    const active = container?.querySelector<HTMLElement>("button.is-active");
    if (!container || !active) return;
    active.scrollIntoView({
      block: "nearest",
      inline: "center",
      behavior:
        reduceMotionSetting ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
    });
  }, [dayIndex, trip?.days.length, reduceMotionSetting]);

  useEffect(() => {
    if (!focusStopId) return;
    const row = sheetScrollRef.current?.querySelector<HTMLElement>(
      `[data-stop-id="${CSS.escape(focusStopId)}"]`,
    );
    row?.scrollIntoView({
      block: "nearest",
      behavior:
        reduceMotionSetting ||
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
    });
  }, [focusStopId, reduceMotionSetting]);

  const tripRef = useRef<Trip | null>(trip);
  useEffect(() => {
    tripRef.current = trip;
  }, [trip]);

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
  const tripMode: TripTravelMode = trip ? tripTravelMode(trip) : "walking";

  const stats = useMemo(() => {
    const ready = segments.filter((segment) => segment.status === "ready");
    const expectedLegs = Math.max(stops.length - 1, 0);
    return {
      distance: ready.reduce((sum, segment) => sum + (segment.distanceMeters ?? 0), 0),
      duration: ready.reduce((sum, segment) => sum + (segment.durationSeconds ?? 0), 0),
      confirmed: stops.filter((stop) => stop.matchStatus === "confirmed").length,
      readyLegs: ready.length,
      expectedLegs,
      incomplete: ready.length < expectedLegs,
      stayMinutes: stops.reduce(
        (sum, stop) => sum + (stop.stayMinutes ?? 0),
        0,
      ),
    };
  }, [segments, stops]);

  const firstPending = stops.findIndex((stop) => stop.status === "pending");
  const currentStopId =
    stops.find((stop) => stop.status === "en_route")?.id ??
    stops.find((stop) => stop.status === "pending")?.id ??
    null;

  const addStop = async (candidate: PoiCandidate) => {
    if (!trip || !day || candidate.longitude === null || candidate.latitude === null) return;
    const stop: Stop = {
      id: `stop-${createId()}`,
      order: day.stops.length + 1,
      originalName: candidate.name,
      name: candidate.name,
      category: candidate.category,
      city: candidate.city ?? trip.cities[0] ?? null,
      address: candidate.address,
      poiId: candidate.poiId || null,
      coordinates: {
        longitude: candidate.longitude,
        latitude: candidate.latitude,
        coordinateSystem: "GCJ-02",
      },
      arrivalTime: null,
      departureTime: null,
      stayMinutes: null,
      transportToNext: tripMode,
      required: false,
      optional: false,
      orderLocked: false,
      timeLocked: false,
      status: "pending",
      matchStatus: "confirmed",
      sourceText: null,
      sourceDocumentId: null,
      informationSource: "user_confirmed",
      notes: "",
    };
    const updated: Trip = {
      ...trip,
      days: trip.days.map((item, index) =>
        index === dayIndex ? { ...item, stops: [...item.stops, stop] } : item,
      ),
      updatedAt: new Date().toISOString(),
    };
    await storage.saveTrip(updated);
    setTrip(updated);
    setAddStopOpen(false);
    setToast(`${t("已添加")} ${candidate.name}`);
  };

  const addDay = async () => {
    if (!trip) return;
    const last = trip.days[trip.days.length - 1];
    const dayNumber = trip.days.length + 1;
    const baseDate = last?.date ?? trip.startDate ?? isoDate(new Date());
    const next: TripDay = {
      id: `day-${createId()}`,
      dayNumber,
      date: addDays(baseDate, 1),
      title: formatDayTitle(dayNumber),
      city: trip.cities[0] ?? null,
      defaultTransport: tripMode,
      stops: [],
      segments: [],
      notes: "",
    };
    const updated: Trip = {
      ...trip,
      days: [...trip.days, next],
      updatedAt: new Date().toISOString(),
    };
    await storage.saveTrip(updated);
    setTrip(updated);
    setDayIndex(trip.days.length);
  };

  const changeTravelMode = async (mode: TripTravelMode) => {
    if (!trip) return;
    setMenuOpen(false);
    if (tripMode === mode) return;
    const updated: Trip = {
      ...trip,
      travelMode: mode,
      days: trip.days.map((item) => ({
        ...item,
        defaultTransport: mode,
        stops: item.stops.map((stop) => ({ ...stop, transportToNext: mode })),
        segments: [],
      })),
      updatedAt: new Date().toISOString(),
    };
    await storage.saveTrip(updated);
    setTrip(updated);
    setToast(t("出行方式已更新"));
  };

  if (notFound) {
    return (
      <div className="rf-app rf-center">
        <p className="rf-note">{t("行程不存在。")}</p>
        <button
          type="button"
          className="rf-btn rf-btn--primary"
          onClick={() => navigate("/", { viewTransition: true, flushSync: true })}
        >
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
    <div className="rf-app rf-trip">
      <TripMap
        stops={stops}
        segments={segments}
        currentStopId={currentStopId}
        focusStopId={focusStopId}
        onStopClick={(id) => setFocusStopId(id)}
      />

      <header className="rf-top rf-glass">
        <button
          type="button"
          className="rf-icon-btn"
          onClick={() => navigate(-1)}
          aria-label={t("返回")}
        >
          <Icon name="chevronLeft" size={20} />
        </button>
        <span className="rf-top__spacer" aria-hidden="true" />
        <div className="rf-top__title">
          {trip.cities[0] ?? ""} · {day.title}
        </div>
        <button
          type="button"
          className="rf-icon-btn"
          onClick={() => {
            setMomentComposerKey((value) => value + 1);
            setMomentOpen(true);
          }}
          aria-label={t("记录 Moment")}
        >
          <Icon name="camera" size={20} />
        </button>
        <button
          type="button"
          className="rf-icon-btn"
          onClick={() => setMenuOpen(true)}
          aria-label={t("设置与更多")}
        >
          <Icon name="sliders" size={20} />
        </button>
      </header>

      <div className="rf-trip-mode rf-glass" role="group" aria-label={t("出行方式")}>
        {TRAVEL_MODES.map((mode) => (
          <button
            key={mode.value}
            type="button"
            className={tripMode === mode.value ? "is-active" : ""}
            aria-pressed={tripMode === mode.value}
            onClick={() => void changeTravelMode(mode.value)}
          >
            <Icon name={mode.icon} size={16} />
            <span>{t(mode.shortKey)}</span>
          </button>
        ))}
      </div>

      {menuOpen && (
        <>
          <button
            type="button"
            className="rf-menu__scrim"
            onClick={() => setMenuOpen(false)}
            aria-label={t("关闭")}
          />
          <div
            ref={menuRef}
            className="rf-menu rf-glass"
            role="dialog"
            aria-modal="true"
            aria-label={t("行程菜单")}
          >
            <p className="rf-menu__label">{t("出行方式")}</p>
            <div className="rf-menu__modes" role="group" aria-label={t("出行方式")}>
              {TRAVEL_MODES.map((mode) => (
                <button
                  key={mode.value}
                  type="button"
                  className={`rf-menu__mode ${tripMode === mode.value ? "is-active" : ""}`}
                  aria-pressed={tripMode === mode.value}
                  onClick={() => void changeTravelMode(mode.value)}
                >
                  <Icon name={mode.icon} size={20} />
                  <span>{t(mode.key)}</span>
                  {tripMode === mode.value && (
                    <Icon name="check" size={13} className="rf-menu__check" />
                  )}
                </button>
              ))}
            </div>
            <div className="rf-menu__actions">
              <button
                type="button"
                className="rf-menu__action"
                onClick={() => {
                  setMenuOpen(false);
                  navigate(`/records?tripId=${trip.id}`, {
                    viewTransition: true,
                    flushSync: true,
                  });
                }}
              >
                <Icon name="camera" size={17} />
                <span>{t("查看旅行 Moment")}</span>
                <Icon name="chevronRight" size={16} className="rf-chev" />
              </button>
              <button
                type="button"
                className="rf-menu__action"
                onClick={() =>
                  navigate(`/trip/${trip.id}/optimize?day=${dayIndex + 1}`, {
                    viewTransition: true, flushSync: true,
                  })
                }
              >
                <Icon name="activity" size={17} />
                <span>{t("优化路线")}</span>
                <Icon name="chevronRight" size={16} className="rf-chev" />
              </button>
              <button
                type="button"
                className="rf-menu__action"
                onClick={() => navigate(`/trip/${trip.id}/edit?day=${dayIndex + 1}`, { viewTransition: true, flushSync: true })}
              >
                <Icon name="pen" size={17} />
                <span>{t("编辑行程")}</span>
                <Icon name="chevronRight" size={16} className="rf-chev" />
              </button>
              <button
                type="button"
                className="rf-menu__action"
                onClick={() => navigate("/settings", { state: { from: window.location.pathname + window.location.search }, viewTransition: true, flushSync: true })}
              >
                <Icon name="sliders" size={17} />
                <span>{t("设置")}</span>
                <Icon name="chevronRight" size={16} className="rf-chev" />
              </button>
            </div>
          </div>
        </>
      )}

      <div className="rf-day-switch rf-glass" ref={daySwitchRef}>
        <div className="rf-day-switch__inner" ref={dayInnerRef}>
          <span
            className="rf-day-switch__goo"
            style={{ left: dayIndicator.left, width: dayIndicator.width }}
            aria-hidden="true"
          />
          <span
            className="rf-day-switch__liquid"
            style={{ left: dayIndicator.left, width: dayIndicator.width }}
            aria-hidden="true"
          />
          {trip.days.map((item, index) => (
            <button
              key={item.id}
              type="button"
              className={index === dayIndex ? "is-active" : ""}
              onClick={() => {
                setDayIndex(index);
                setFocusStopId(null);
                const next = new URLSearchParams(searchParams);
                next.set("day", String(index + 1));
                setSearchParams(next, { replace: true });
              }}
            >
              Day {item.dayNumber}
            </button>
          ))}
          <button
            type="button"
            className="rf-day-add"
            onClick={() => void addDay()}
            aria-label={t("添加日期")}
          >
            ＋
          </button>
        </div>
      </div>

      <BottomSheet>
        <div className="rf-sheet__header">
          <h2 className="rf-display rf-sheet__title">
            {stops.length} {stopUnit(stops.length)}
          </h2>
          <div className={`rf-sheet__stats ${stats.incomplete ? "is-incomplete" : ""}`}>
            {!showStats
              ? ""
              : loading
                ? t("规划中…")
                : `${formatDistance(stats.distance)} · ${formatDuration(stats.duration)}${
                    stats.incomplete ? ` · ${t("路线不完整")}` : ""
                  }`}
          </div>
        </div>
        {showStats && !loading && stops.length > 0 && (
          <p className="rf-sheet__stats-detail">
            {t("已确认 {confirmed}/{total} 个地点").replace(
              "{confirmed}",
              String(stats.confirmed),
            ).replace("{total}", String(stops.length))}
            {" · "}
            {t("已规划 {ready}/{expected} 段").replace(
              "{ready}",
              String(stats.readyLegs),
            ).replace("{expected}", String(stats.expectedLegs))}
            {stats.stayMinutes > 0
              ? ` · ${t("已知停留")} ${formatDuration(stats.stayMinutes * 60)}`
              : ""}
          </p>
        )}

        {error && (
          <p className="rf-sheet__route-note">
            <span>{t(error)}</span>
            <button type="button" className="rf-sheet__retry" onClick={reload}>
              {t("重新规划")}
            </button>
          </p>
        )}

        {stops.length === 0 ? (
          <div className="rf-sheet__empty">
            <p>{t("这一天还没有地点。")}</p>
            <button
              type="button"
              className="rf-empty__action"
              onClick={() => setAddStopOpen(true)}
            >
              {t("添加地点")}
            </button>
          </div>
        ) : (
          <div className="rf-sheet__scroll" ref={sheetScrollRef}>
            <ol className="rf-timeline">
            {stops.map((stop, index) => {
              const status =
                stop.status === "en_route" || stop.id === currentStopId
                  ? "current"
                  : stop.status === "visited"
                    ? "visited"
                    : index === firstPending
                      ? "next"
                      : "pending";
              const segment = segments[index];
              return (
                <li
                  key={stop.id}
                  data-stop-id={stop.id}
                  className={focusStopId === stop.id ? "is-focused" : ""}
                >
                  <button
                    type="button"
                    className="rf-stop"
                    onClick={() => setFocusStopId(stop.id)}
                  >
                    <span className="rf-stop__time">{stop.arrivalTime ?? ""}</span>
                    <span className="rf-stop__rail">
                      <span className={`rf-stop__dot rf-stop__dot--${status} rf-glass-num rf-glass-num--${status}`}>{index + 1}</span>
                    </span>
                    <span className="rf-stop__body">
                      <span className="rf-display rf-stop__name">{stop.name}</span>
                      {index < stops.length - 1 && (
                        <span className="rf-stop__transfer">
                          <Icon name={MODE_ICON[stop.transportToNext]} size={14} />
                          <span>
                            {t(MODE_LABEL[stop.transportToNext])}
                            {segment?.status === "ready"
                              ? showStats
                                ? ` ${formatDuration(segment.durationSeconds)}`
                                : ""
                              : segment?.status === "failed"
                                ? ` ${t("暂无路线")}`
                                : ` ${t("规划中")}`}
                          </span>
                          {stop.transportToNext === "transit" &&
                            segment?.status === "ready" &&
                            (segment.transitSegments?.length ?? 0) > 0 && (
                              <span className="rf-stop__transit-steps">
                                {segment.transitSegments
                                  ?.map(
                                    (part) =>
                                      part.lineName ||
                                      (part.type === "walk"
                                        ? t("步行")
                                        : part.type === "railway"
                                          ? t("铁路")
                                          : t("公交")),
                                  )
                                  .filter(Boolean)
                                  .join(" → ")}
                              </span>
                            )}
                        </span>
                      )}
                    </span>
                  </button>
                </li>
              );
            })}
            </ol>
          </div>
        )}

        <div className="rf-sheet__actions">
          <button
            type="button"
            className="rf-btn rf-btn--secondary"
            onClick={() => navigate(`/trip/${trip.id}/edit?day=${dayIndex + 1}`, { viewTransition: true, flushSync: true })}
          >
            {t("编辑")}
          </button>
          <button
            type="button"
            className="rf-btn rf-btn--primary rf-breathe"
            onClick={() =>
              navigate(`/trip/${trip.id}/execute?day=${dayIndex + 1}`, {
                viewTransition: true,
                flushSync: true,
              })
            }
          >
            {t("开始旅行")}
          </button>
        </div>
      </BottomSheet>

      <AddStopSheet
        open={addStopOpen}
        city={trip.cities[0] ?? day.city ?? ""}
        onClose={() => setAddStopOpen(false)}
        onAdd={(candidate) => void addStop(candidate)}
      />

      <MomentComposer
        key={momentComposerKey}
        open={momentOpen}
        trips={[trip]}
        context={{ tripId: trip.id, dayId: day.id, stopId: null }}
        onClose={() => setMomentOpen(false)}
        onSaved={() => setToast(t("已保存到本机"))}
      />

      {toast && <div className="rf-toast">{toast}</div>}
    </div>
  );
}
