import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { Icon } from "../components/Icon";
import type { Folder, Journey, Moment, MomentLocation, TrackPoint } from "../database/types";
import { FolderPickerSheet } from "../features/collections/components/FolderPickerSheet";
import { folderRepository } from "../features/collections/repositories/folderRepository";
import { JourneyCaptureSheet } from "../features/journey/components/JourneyCaptureSheet";
import { JourneyMap } from "../features/journey/components/JourneyMap";
import { JourneyTimeSheet } from "../features/journey/components/JourneyTimeSheet";
import { journeyRepository } from "../features/journey/repositories/journeyRepository";
import { journalRepository } from "../features/journals/repositories/journalRepository";
import {
  haversineMeters,
  trackDistance,
  wgs84ToGcj02,
  type LngLat,
} from "../features/journey/services/geo";
import {
  nearestMomentsToTap,
  queryTrackTimes,
  type TrackTimeMatch,
} from "../features/journey/services/trackTimeQuery";
import { MomentDetailSheet } from "../features/moments/components/MomentDetailSheet";
import { momentService } from "../features/moments/services/momentService";
import { useConfirm } from "../features/dialogs/ConfirmDialog";
import { createId } from "../lib/id";
import { useT } from "../lib/i18n";
import { storage } from "../services/storage";
import type { Trip } from "../types/trip";

function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
    : `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function rawOf(position: GeolocationPosition): LngLat {
  return {
    longitude: position.coords.longitude,
    latitude: position.coords.latitude,
  };
}

function formatDistance(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(2)} km` : `${Math.round(meters)} m`;
}

function makePoint(input: {
  journeyId: string;
  segmentId: string;
  seq: number;
  sessionId: string;
  position: GeolocationPosition;
}): TrackPoint {
  const raw = {
    longitude: input.position.coords.longitude,
    latitude: input.position.coords.latitude,
    crs: "WGS84" as const,
  };
  const display = wgs84ToGcj02(raw);
  const observed = new Date(
    input.position.timestamp || Date.now(),
  ).toISOString();
  return {
    id: createId(),
    journeyId: input.journeyId,
    segmentId: input.segmentId,
    seq: input.seq,
    observedAt: observed,
    receivedAt: new Date().toISOString(),
    monotonicMs:
      typeof performance !== "undefined" ? Math.round(performance.now()) : null,
    sessionId: input.sessionId,
    raw,
    display: { ...display, crs: "GCJ-02" },
    accuracyMeters: Number.isFinite(input.position.coords.accuracy)
      ? input.position.coords.accuracy
      : null,
    speedMps: Number.isFinite(input.position.coords.speed)
      ? input.position.coords.speed
      : null,
    headingDegrees: Number.isFinite(input.position.coords.heading)
      ? input.position.coords.heading
      : null,
    altitudeMeters: Number.isFinite(input.position.coords.altitude)
      ? input.position.coords.altitude
      : null,
    provider: "browser",
    quality: "accepted",
  };
}

export default function JourneyPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo =
    (location.state as { from?: string } | null)?.from ?? "/";
  const t = useT();
  const askConfirm = useConfirm();
  const [active, setActive] = useState<Journey | null>(null);
  const [points, setPoints] = useState<TrackPoint[]>([]);
  const [past, setPast] = useState<Journey[]>([]);
  const [selectedPast, setSelectedPast] = useState<Journey | null>(null);
  const [selectedPastPoints, setSelectedPastPoints] = useState<TrackPoint[]>([]);
  const [folderPickerOpen, setFolderPickerOpen] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoClosing, setInfoClosing] = useState(false);
  const infoWrapRef = useRef<HTMLDivElement | null>(null);
  const infoTimerRef = useRef<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [journeyMoments, setJourneyMoments] = useState<Moment[]>([]);
  const [captureOpen, setCaptureOpen] = useState(false);
  const [tapQuery, setTapQuery] = useState<{
    times: TrackTimeMatch[];
    moments: Moment[];
  } | null>(null);
  const [detailMoment, setDetailMoment] = useState<Moment | null>(null);
  const [stationaryReminder, setStationaryReminder] = useState(false);
  const stillAnchorRef = useRef<LngLat | null>(null);
  const stillSinceRef = useRef<number | null>(null);
  const remindedAtRef = useRef<number | null>(null);
  const finishingRef = useRef(false);
  const [, forceTick] = useState(0);
  const watchRef = useRef<number | null>(null);
  const seqRef = useRef(0);
  const segmentRef = useRef<string | null>(null);
  const sessionIdRef = useRef(createId());
  const lastFixAtRef = useRef(0);
  const activeRef = useRef<Journey | null>(null);
  const writeChainRef = useRef<Promise<void>>(Promise.resolve());
  activeRef.current = active;

  const stopWatch = () => {
    if (watchRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchRef.current);
    }
    watchRef.current = null;
  };

  const load = async () => {
    const [current, list, tripList] = await Promise.all([
      journeyRepository.getActive(),
      journeyRepository.list(),
      storage.listTrips(),
    ]);
    setTrips(tripList);
    setPast(list.filter((journey) => journey.status === "ended"));
    if (current) {
      const currentPoints = await journeyRepository.listPoints(current.id);
      let next = current;
      if (current.status === "recording") {
        next = await journeyRepository.updateStatus(current, "interrupted");
      }
      setActive(next);
      setPoints(currentPoints);
      seqRef.current = currentPoints[currentPoints.length - 1]?.seq ?? 0;
      segmentRef.current =
        currentPoints[currentPoints.length - 1]?.segmentId ?? null;
    }
    setLoading(false);
  };

  useEffect(() => {
    void load().catch((caught) => {
      setError(caught instanceof Error ? caught.message : "读取循游失败");
      setLoading(false);
    });
    return () => stopWatch();
  }, []);

  useEffect(() => {
    const journey = selectedPast ?? active;
    if (!journey) {
      setJourneyMoments([]);
      return;
    }
    let cancelled = false;
    void journeyRepository
      .listMomentIds(journey.id)
      .then((ids) => Promise.all(ids.map((id) => momentService.getById(id))))
      .then((list) => {
        if (!cancelled) {
          setJourneyMoments(list.filter((item): item is Moment => Boolean(item)));
        }
      })
      .catch(() => {
        if (!cancelled) setJourneyMoments([]);
      });
    return () => {
      cancelled = true;
    };
  }, [active?.id, selectedPast?.id]);

  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => forceTick((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [active]);

  useEffect(
    () => () => {
      if (infoTimerRef.current !== null) {
        window.clearTimeout(infoTimerRef.current);
      }
    },
    [],
  );

  const openInfo = () => {
    if (infoTimerRef.current !== null) {
      window.clearTimeout(infoTimerRef.current);
      infoTimerRef.current = null;
    }
    setInfoClosing(false);
    setInfoOpen(true);
  };

  const closeInfo = () => {
    if (!infoOpen || infoClosing) return;
    setInfoClosing(true);
    infoTimerRef.current = window.setTimeout(() => {
      infoTimerRef.current = null;
      setInfoOpen(false);
      setInfoClosing(false);
    }, 300);
  };

  useEffect(() => {
    if (!infoOpen) return;
    const close = (event: PointerEvent) => {
      if (!infoWrapRef.current?.contains(event.target as Node)) {
        closeInfo();
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeInfo();
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [infoOpen]);

  useEffect(() => {
    if (!active || active.status !== "recording") return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      if (!stillSinceRef.current) return;
      if (now - lastFixAtRef.current > 60000) return;
      if (now - stillSinceRef.current >= 30 * 60 * 1000 && !remindedAtRef.current) {
        remindedAtRef.current = now;
        setStationaryReminder(true);
      } else if (
        remindedAtRef.current &&
        now - remindedAtRef.current >= 60 * 60 * 1000
      ) {
        void finish(true);
      }
    }, 15000);
    return () => window.clearInterval(timer);
  }, [active]);

  useEffect(() => {
    const onVisibility = () => {
      const journey = activeRef.current;
      if (document.visibilityState === "hidden" && journey?.status === "recording") {
        stopWatch();
        void journeyRepository
          .updateStatus(journey, "interrupted")
          .then((next) => setActive(next))
          .catch(() => undefined);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const requestPosition = (): Promise<GeolocationPosition> => {
    if (!window.isSecureContext) {
      return Promise.reject(new Error("循游需要 HTTPS 或 localhost 才能访问定位。"));
    }
    if (!navigator.geolocation) {
      return Promise.reject(new Error("当前浏览器不支持定位。"));
    }
    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        resolve,
        (positionError) => {
          reject(
            new Error(
              positionError.code === positionError.PERMISSION_DENIED
                ? "没有获得定位权限，无法开始循游。"
                : positionError.code === positionError.TIMEOUT
                  ? "定位超时，请到开阔处重试。"
                  : "暂时拿不到有效位置，请稍后重试。",
            ),
          );
        },
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
      );
    });
  };

  const appendFix = (
    journey: Journey,
    position: GeolocationPosition,
  ): TrackPoint | null => {
    const age = Date.now() - (position.timestamp || Date.now());
    const accuracy = Number.isFinite(position.coords.accuracy)
      ? position.coords.accuracy
      : null;
    if (age > 15000 || (accuracy !== null && accuracy > 80)) return null;
    if (Date.now() - lastFixAtRef.current < 1800) return null;
    const segmentId = segmentRef.current;
    if (!segmentId) return null;
    lastFixAtRef.current = Date.now();
    const raw = rawOf(position);
    if (!stillAnchorRef.current) {
      stillAnchorRef.current = raw;
      stillSinceRef.current = Date.now();
    } else if (haversineMeters(stillAnchorRef.current, raw) > 30) {
      stillAnchorRef.current = raw;
      stillSinceRef.current = Date.now();
      remindedAtRef.current = null;
      setStationaryReminder(false);
    }
    seqRef.current += 1;
    const point = makePoint({
      journeyId: journey.id,
      segmentId,
      seq: seqRef.current,
      sessionId: sessionIdRef.current,
      position,
    });
    writeChainRef.current = writeChainRef.current
      .then(() => journeyRepository.appendPoint(journey, point))
      .catch(() => {
        setError("轨迹写入失败，已保留之前成功保存的记录。");
      });
    setPoints((current) => [...current, point]);
    return point;
  };

  const startWatch = () => {
    stopWatch();
    if (!navigator.geolocation) {
      setError("当前浏览器不支持连续定位。");
      return;
    }
    watchRef.current = navigator.geolocation.watchPosition(
      (position) => {
        const current = activeRef.current;
        if (!current || current.status !== "recording") return;
        appendFix(current, position);
      },
      (positionError) => {
        setError(
          positionError.code === positionError.PERMISSION_DENIED
            ? "定位权限被拒绝，本次轨迹已中断。"
            : "定位信号中断，已保留此前记录。",
        );
        stopWatch();
        const current = activeRef.current;
        if (current) {
          void journeyRepository
            .updateStatus(current, "interrupted")
            .then(setActive)
            .catch(() => undefined);
        }
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };

  const start = async () => {
    if (starting) return;
    setStarting(true);
    setError(null);
    try {
      const position = await requestPosition();
      const provisionalJourneyId = createId();
      const segmentId = createId();
      const sessionId = createId();
      sessionIdRef.current = sessionId;
      seqRef.current = 1;
      segmentRef.current = segmentId;
      lastFixAtRef.current = Date.now();
      const point = makePoint({
        journeyId: provisionalJourneyId,
        segmentId,
        seq: 1,
        sessionId,
        position,
      });
      const journey = await journeyRepository.start({ initialPoint: point });
      stillAnchorRef.current = point.raw;
      stillSinceRef.current = Date.now();
      remindedAtRef.current = null;
      const withJourneyPoint = { ...point, journeyId: journey.id };
      setActive(journey);
      setPoints([withJourneyPoint]);
      startWatch();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "无法开始循游");
    } finally {
      setStarting(false);
    }
  };

  const pause = async () => {
    const journey = activeRef.current;
    if (!journey) return;
    stopWatch();
    stillAnchorRef.current = null;
    stillSinceRef.current = null;
    remindedAtRef.current = null;
    setStationaryReminder(false);
    try {
      const next = await journeyRepository.updateStatus(journey, "paused");
      setActive(next);
    } catch {
      setError("暂停状态保存失败，请重试。");
    }
  };

  const resume = async () => {
    const journey = activeRef.current;
    if (!journey) return;
    setStarting(true);
    setError(null);
    try {
      const position = await requestPosition();
      const segment = await journeyRepository.startSegment(journey, "resume");
      segmentRef.current = segment.id;
      const next = await journeyRepository.updateStatus(journey, "recording");
      setActive(next);
      stillAnchorRef.current = rawOf(position);
      stillSinceRef.current = Date.now();
      remindedAtRef.current = null;
      setStationaryReminder(false);
      lastFixAtRef.current = Date.now();
      seqRef.current += 1;
      const point = makePoint({
        journeyId: next.id,
        segmentId: segment.id,
        seq: seqRef.current,
        sessionId: sessionIdRef.current,
        position,
      });
      await journeyRepository.appendPoint(next, point);
      setPoints((current) => [...current, point]);
      startWatch();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "无法继续循游");
    } finally {
      setStarting(false);
    }
  };

  const finish = async (auto = false) => {
    const journey = activeRef.current;
    if (!journey || finishingRef.current) return;
    if (
      !auto &&
      !(await askConfirm({
        title: "结束并保存本次行程？",
        message:
          "当前行程即将结束，保存后可以在旅行记录中查看本次循游。",
        confirmLabel: "结束并保存",
        cancelLabel: "取消",
      }))
    ) {
      return;
    }
    finishingRef.current = true;
    stopWatch();
    stillAnchorRef.current = null;
    stillSinceRef.current = null;
    remindedAtRef.current = null;
    setStationaryReminder(false);
    try {
      await writeChainRef.current.catch(() => undefined);
      const ended = await journeyRepository.end(journey, "manual");
      setActive(null);
      setPoints([]);
      setSelectedPast(null);
      await load();
      await openPast(ended);
    } catch {
      setError("结束保存失败，请重试。");
    } finally {
      finishingRef.current = false;
    }
  };

  const openPast = async (journey: Journey) => {
    setSelectedPast(journey);
    setSelectedPastPoints(await journeyRepository.listPoints(journey.id));
    const folder = journey.folderId
      ? await folderRepository.get(journey.folderId)
      : null;
    const resolved = folder ?? (await folderRepository.resolveDefault("JOURNEY_COLLECTION"));
    setFolderName(resolved.name);
  };

  const movePastJourney = async (folder: Folder) => {
    if (!selectedPast) return;
    await folderRepository.moveJourneys([selectedPast.id], folder.id);
    await folderRepository.recordRecent("JOURNEY_COLLECTION", folder.id);
    setSelectedPast({ ...selectedPast, folderId: folder.id });
    setFolderName(folder.name);
  };

  const handleMapTap = async (tap: LngLat) => {
    if (displayPoints.length < 2) return;
    const times = queryTrackTimes(displayPoints, tap, 120);
    const all = await momentService.listRecent(2000);
    const normalized = all.map((moment) =>
      moment.location
        ? {
            ...moment,
            location: {
              ...moment.location,
              ...(moment.location.coordinateSystem === "WGS84"
                ? wgs84ToGcj02({
                    longitude: moment.location.longitude,
                    latitude: moment.location.latitude,
                  })
                : {
                    longitude: moment.location.longitude,
                    latitude: moment.location.latitude,
                  }),
              coordinateSystem: "GCJ-02" as const,
            },
          }
        : moment,
    );
    setTapQuery({ times, moments: nearestMomentsToTap(normalized, tap, 120) });
  };

  const displayPoints = selectedPast ? selectedPastPoints : points;
  const latestTrackPoint = [...points]
    .reverse()
    .find((point) => point.raw && point.quality === "accepted");
  const captureFallbackLocation: MomentLocation | null = latestTrackPoint
    ? {
        longitude: latestTrackPoint.raw.longitude,
        latitude: latestTrackPoint.raw.latitude,
        coordinateSystem: latestTrackPoint.raw.crs,
        source: "journey_track",
        accuracyMeters: latestTrackPoint.accuracyMeters,
        capturedAt: latestTrackPoint.observedAt,
        placeName: null,
        address: null,
      }
    : null;
  const distance = useMemo(() => trackDistance(displayPoints), [displayPoints]);
  const started = active?.startedAt ? Date.parse(active.startedAt) : 0;
  const ended = active?.endedAt ? Date.parse(active.endedAt) : Date.now();
  const elapsed = started ? Math.max(0, ended - started) : 0;

  if (loading) {
    return (
      <div className="rf-app rf-journey rf-center">
        <p className="rf-note">正在读取循游…</p>
      </div>
    );
  }

  return (
    <div className="rf-journey">
      <JourneyMap
        points={displayPoints}
        moments={journeyMoments}
        active={Boolean(active && active.status === "recording")}
        onMapTap={(tap) => void handleMapTap(tap)}
        onMomentTap={(moment) => setDetailMoment(moment)}
      />
      <header className="rf-journey__top rf-glass">
        <button
          type="button"
          className="rf-icon-btn"
          onClick={() => navigate(returnTo, { viewTransition: true, flushSync: true })}
          aria-label={t("返回")}
        >
          <Icon name="chevronLeft" size={20} />
        </button>
        <div>
          <strong>
            {active
              ? active.status === "recording"
                ? "循游中"
                : active.status === "paused"
                  ? "已暂停"
                  : "记录中断"
              : selectedPast
                ? selectedPast.title
                : "循游"}
          </strong>
          {active && <span>{formatDuration(elapsed)}</span>}
        </div>
        <button
          type="button"
          className="rf-icon-btn rf-glass"
          onClick={() => navigate("/journals")}
          aria-label="旅行日志"
        >
          <Icon name="book" size={19} />
        </button>
      </header>

      {active ? (
        <section className="rf-journey__panel liquid-glass-light">
          <div className="rf-journey__stats">
            <div>
              <strong>{formatDistance(distance)}</strong>
              <span>有效轨迹距离</span>
            </div>
            <div>
              <strong>{points.length}</strong>
              <span>记录点</span>
            </div>
            <div>
              <strong>{formatDuration(elapsed)}</strong>
              <span>总历时</span>
            </div>
          </div>
          <p className="rf-journey__privacy">
            仅在前台记录真实设备位置；不会将规划路线当作实际轨迹，也不会上传。
          </p>
          {error && <p className="rf-journey__error">{error}</p>}
          <button
            type="button"
            className="rf-journey__moment liquid-glass-clear"
            onClick={() => setCaptureOpen(true)}
          >
            <Icon name="camera" size={16} />
            {t("记录此刻")}
            {journeyMoments.length > 0 ? ` · ${journeyMoments.length}` : ""}
          </button>
          <div className="rf-journey__actions">
            {active.status === "recording" ? (
              <button type="button" onClick={() => void pause()}>
                <Icon name="clock" size={17} />
                暂停
              </button>
            ) : (
              <button type="button" onClick={() => void resume()} disabled={starting}>
                <Icon name="navigate" size={17} />
                {starting ? "正在定位…" : "继续循游"}
              </button>
            )}
            <button type="button" className="is-primary" onClick={() => void finish()}>
              结束并保存
            </button>
          </div>
        </section>
      ) : selectedPast ? (
        <section className="rf-journey__panel liquid-glass-light">
          <div className="rf-journey__stats">
            <div>
              <strong>{formatDistance(distance)}</strong>
              <span>有效距离</span>
            </div>
            <div>
              <strong>{selectedPastPoints.length}</strong>
              <span>记录点</span>
            </div>
            <div>
              <strong>
                {selectedPast.endedAt
                  ? formatDuration(
                      Date.parse(selectedPast.endedAt) -
                        Date.parse(selectedPast.startedAt),
                    )
                  : "—"}
              </strong>
              <span>总历时</span>
            </div>
          </div>
          <button
            type="button"
            className="rf-journey__folder"
            onClick={() => setFolderPickerOpen(true)}
          >
            <Icon name="book" size={17} />
            <span>收藏到</span>
            <strong>{folderName || "旅程收藏录"}</strong>
            <Icon name="chevronRight" size={15} />
          </button>
          <div className="rf-journey__detail-actions">
            <button type="button" className="rf-journey__back liquid-glass-clear" onClick={() => setSelectedPast(null)}>
              返回循游
            </button>
            <button
              type="button"
              className="rf-journey__delete liquid-glass-clear"
              onClick={async () => {
                const journalIds = await journalRepository
                  .listByJourney(selectedPast.id)
                  .catch(() => [] as string[]);
                if (
                  !(await askConfirm({
                    title: "删除这次循游？",
                    message: journalIds.length
                      ? `有 ${journalIds.length} 篇旅行日志引用了这次旅程。删除后日志会显示来源缺失，关联的 Moment 仍会保留。`
                      : "轨迹和关联的行程数据会标记为已删除，关联的 Moment 仍会保留。",
                    confirmLabel: "删除",
                    destructive: true,
                  }))
                ) {
                  return;
                }
                await journeyRepository.deleteJourney(selectedPast.id);
                setSelectedPast(null);
                setSelectedPastPoints([]);
                await load();
              }}
            >
              删除循游
            </button>
          </div>
        </section>
      ) : (
        <section className="rf-journey__start liquid-glass-light">
          <div className="rf-journey__info-wrap" ref={infoWrapRef}>
            <h1>循游</h1>
            <button
              type="button"
              className="rf-journey__info"
              aria-label="循游说明"
              aria-expanded={infoOpen && !infoClosing}
              onClick={() => (infoOpen ? closeInfo() : openInfo())}
            >
              ?
            </button>
            {infoOpen && (
              <aside
                className={`rf-journey__info-note ${
                  infoClosing ? "is-closing" : ""
                }`}
                role="note"
              >
                主动开启后，只在前台记录真实设备的定位点。暂停、中断和缺失区间不会被补造成轨迹。
              </aside>
            )}
          </div>
          {error && <p className="rf-journey__error">{error}</p>}
          <button
            type="button"
            className="rf-journey__start-button"
            onClick={() => void start()}
            disabled={starting}
          >
            <Icon name="navigate" size={18} />
            {starting ? "正在获取位置…" : "开始循游"}
          </button>
          {past.length > 0 && (
            <div className="rf-journey__past">
              <h2>过去的循游</h2>
              {past.map((journey) => (
                <button
                  type="button"
                  key={journey.id}
                  onClick={() => void openPast(journey)}
                >
                  <span>{journey.title}</span>
                  <em>
                    {new Date(journey.startedAt).toLocaleDateString("zh-CN")}
                  </em>
                  <Icon name="chevronRight" size={15} />
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {stationaryReminder && active?.status === "recording" && (
        <section className="rf-journey__stationary" role="alert">
          <div>
            <strong>你似乎在这里停留了一段时间</strong>
            <span>继续循游或结束并保存本次旅程。</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setStationaryReminder(false);
              stillSinceRef.current = Date.now();
              remindedAtRef.current = null;
            }}
          >
            继续循游
          </button>
          <button type="button" className="is-primary" onClick={() => void finish()}>
            结束并保存
          </button>
        </section>
      )}

      {tapQuery && (
        <JourneyTimeSheet
          times={tapQuery.times}
          moments={tapQuery.moments}
          onClose={() => setTapQuery(null)}
          onSelectMoment={(moment) => {
            setTapQuery(null);
            setDetailMoment(moment);
          }}
        />
      )}

      <FolderPickerSheet
        open={folderPickerOpen && Boolean(selectedPast)}
        type="JOURNEY_COLLECTION"
        selectedId={selectedPast?.folderId ?? null}
        title="收藏这次旅程"
        onClose={() => setFolderPickerOpen(false)}
        onSelect={(folder) => {
          void movePastJourney(folder).catch(() =>
            setError("移动旅程失败，原收藏位置未改变。"),
          );
        }}
      />

      <MomentDetailSheet
        moment={detailMoment}
        trips={trips}
        onClose={() => setDetailMoment(null)}
        onEdit={() => setDetailMoment(null)}
        onDeleted={(snapshot) => {
          setDetailMoment(null);
          setJourneyMoments((current) =>
            current.filter((item) => item.id !== snapshot.moment.id),
          );
        }}
      />

      <JourneyCaptureSheet
        open={captureOpen}
        journeyId={active?.id ?? null}
        tripId={active?.tripId ?? null}
        fallbackLocation={captureFallbackLocation}
        onClose={() => setCaptureOpen(false)}
        onSaved={(moment: Moment) => {
          if (active) {
            void journeyRepository
              .linkMoment(active.id, moment.id, "during-journey")
              .catch(() => undefined);
          }
          setJourneyMoments((current) => [
            ...current.filter((item) => item.id !== moment.id),
            moment,
          ]);
        }}
      />
    </div>
  );
}
