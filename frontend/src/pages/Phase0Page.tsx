import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { ApiError, api } from "../services/api";
import { loadAmap } from "../services/amap";
import { buildAmapNavigationUrl } from "../services/navigation";
import type { AMapMap, AMapNamespace } from "../types/amap";
import type { Health, PoiCandidate, RouteSegmentResult } from "../types/api";
import type { TransportMode } from "../types/trip";

interface Point {
  name: string;
  longitude: number;
  latitude: number;
}

interface LogEntry {
  at: string;
  kind: string;
  ok: boolean;
  title: string;
  detail?: string;
}

const SAMPLE_ORIGIN: Point = {
  name: "西安钟楼",
  longitude: 108.942344,
  latitude: 34.261004,
};

const SAMPLE_DESTINATION: Point = {
  name: "大雁塔",
  longitude: 108.964083,
  latitude: 34.218577,
};

const MAP_STYLES = [
  { value: "amap://styles/normal", label: "标准" },
  { value: "amap://styles/whitesmoke", label: "极简白" },
  { value: "amap://styles/light", label: "月光银" },
  { value: "amap://styles/fresh", label: "清新" },
];

const MODE_OPTIONS: { value: TransportMode; label: string }[] = [
  { value: "walking", label: "步行" },
  { value: "cycling", label: "骑行" },
  { value: "driving", label: "驾车" },
  { value: "transit", label: "公交" },
];

const MODE_LABEL: Record<TransportMode, string> = {
  walking: "步行",
  cycling: "骑行",
  driving: "驾车",
  transit: "公交",
  unknown: "未知",
};

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return `${error.code}：${error.message}`;
  if (error instanceof Error) return error.message;
  return String(error);
}

function formatDistance(meters: number): string {
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  if (minutes >= 60) return `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分`;
  return `${minutes} 分钟`;
}

function StatusChip({ label, ok }: { label: string; ok: boolean | null }) {
  const dot = ok === null ? "bg-ink-3" : ok ? "bg-success" : "bg-warning";
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-hairline bg-surface px-3 py-1.5 text-xs text-ink-2">
      <i className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {label}
    </span>
  );
}

export default function Phase0Page() {
  const [health, setHealth] = useState<Health | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [amapReady, setAmapReady] = useState(false);
  const [amapError, setAmapError] = useState<string | null>(null);
  const [mapStyle, setMapStyle] = useState(MAP_STYLES[0].value);
  const [webgl, setWebgl] = useState<boolean | null>(null);
  const [mapSize, setMapSize] = useState<{ width: number; height: number } | null>(null);
  const [containerSize, setContainerSize] = useState<{ width: number; height: number } | null>(null);

  const [keyword, setKeyword] = useState("钟楼");
  const [city, setCity] = useState("西安");
  const [candidates, setCandidates] = useState<PoiCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [origin, setOrigin] = useState<Point>(SAMPLE_ORIGIN);
  const [destination, setDestination] = useState<Point>(SAMPLE_DESTINATION);
  const [mode, setMode] = useState<TransportMode>("walking");
  const [planning, setPlanning] = useState(false);
  const [route, setRoute] = useState<RouteSegmentResult | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);

  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [copied, setCopied] = useState(false);

  const mapContainer = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<AMapMap | null>(null);
  const mapLibRef = useRef<AMapNamespace | null>(null);
  const overlaysRef = useRef<unknown[]>([]);

  const jsKeyConfigured = Boolean(import.meta.env.VITE_AMAP_JS_KEY);

  const addLog = useCallback((kind: string, ok: boolean, title: string, detail?: string) => {
    setLogs((previous) => [
      {
        at: new Date().toLocaleTimeString("zh-CN", { hour12: false }),
        kind,
        ok,
        title,
        detail,
      },
      ...previous,
    ].slice(0, 60));
  }, []);

  const loadHealth = useCallback(() => {
    setHealth(null);
    setHealthError(null);
    api
      .health()
      .then((data) => setHealth(data))
      .catch((error: unknown) => setHealthError(errorMessage(error)));
  }, []);

  useEffect(() => {
    loadHealth();
  }, [loadHealth]);

  useEffect(() => {
    try {
      const canvas = document.createElement("canvas");
      const context = canvas.getContext("webgl2") ?? canvas.getContext("webgl");
      setWebgl(Boolean(context));
    } catch {
      setWebgl(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    loadAmap()
      .then((AMap) => {
        if (cancelled || !mapContainer.current) return;
        mapLibRef.current = AMap;
        const map = new AMap.Map(mapContainer.current, {
          zoom: 12,
          center: [SAMPLE_ORIGIN.longitude, SAMPLE_ORIGIN.latitude],
          viewMode: "2D",
          mapStyle: MAP_STYLES[0].value,
        });
        mapRef.current = map;
        setAmapReady(true);
        setAmapError(null);
        try {
          setMapSize(typeof map.getSize === "function" ? map.getSize() : null);
        } catch {
          // Diagnostics only; never block the map.
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) setAmapError(errorMessage(error));
      });

    return () => {
      cancelled = true;
      mapRef.current?.destroy();
      mapRef.current = null;
      mapLibRef.current = null;
      overlaysRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (!amapReady) return;
    const map = mapRef.current;
    const container = mapContainer.current;
    if (!map || !container) return;

    const syncSize = () => {
      map.resize?.();
      try {
        setMapSize(map.getSize?.() ?? null);
      } catch {
        // Diagnostics only.
      }
      setContainerSize({ width: container.clientWidth, height: container.clientHeight });
    };

    const frame = window.requestAnimationFrame(syncSize);
    const timer = window.setTimeout(syncSize, 300);
    const observer = new ResizeObserver(syncSize);
    observer.observe(container);

    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [amapReady]);

  useEffect(() => {
    if (amapReady && mapRef.current) {
      mapRef.current.setMapStyle(mapStyle);
    }
  }, [amapReady, mapStyle]);

  const drawMap = useCallback(() => {
    const map = mapRef.current;
    const AMap = mapLibRef.current;
    if (!map || !AMap) return;

    overlaysRef.current.forEach((overlay) => map.remove(overlay));
    overlaysRef.current = [];

    const addOverlay = (overlay: unknown) => {
      map.add(overlay);
      overlaysRef.current.push(overlay);
    };

    addOverlay(
      new AMap.Marker({
        position: [origin.longitude, origin.latitude],
        title: origin.name,
        label: { content: origin.name, direction: "top" },
      }),
    );
    addOverlay(
      new AMap.Marker({
        position: [destination.longitude, destination.latitude],
        title: destination.name,
        label: { content: destination.name, direction: "bottom" },
      }),
    );

    if (route && route.polyline.length > 1) {
      addOverlay(
        new AMap.Polyline({
          path: route.polyline.map((point) => [point.longitude, point.latitude]),
          strokeColor: "#1F5B79",
          strokeWeight: 6,
          strokeOpacity: 0.95,
          lineJoin: "round",
          showDir: true,
        }),
      );
    }

    map.setFitView(overlaysRef.current, false, [60, 60, 60, 60]);
  }, [origin, destination, route]);

  useEffect(() => {
    if (amapReady) drawMap();
  }, [amapReady, drawMap]);

  const handleSearch = async () => {
    const value = keyword.trim();
    if (!value) return;

    setSearching(true);
    setSearchError(null);
    try {
      const result = await api.searchPoi({
        keyword: value,
        city: city.trim() || undefined,
        limit: 6,
      });
      setCandidates(result.candidates);
      addLog("poi", true, `POI 搜索：${value}`, `返回 ${result.candidates.length} 个候选`);
    } catch (error) {
      const message = errorMessage(error);
      setSearchError(message);
      addLog("poi", false, `POI 搜索：${value}`, message);
    } finally {
      setSearching(false);
    }
  };

  const applyCandidate = (candidate: PoiCandidate, target: "origin" | "destination") => {
    if (candidate.longitude === null || candidate.latitude === null) return;
    const point: Point = {
      name: candidate.name,
      longitude: candidate.longitude,
      latitude: candidate.latitude,
    };
    if (target === "origin") setOrigin(point);
    else setDestination(point);
    setRoute(null);
    setRouteError(null);
    addLog(
      "poi",
      true,
      `已设为${target === "origin" ? "起点" : "终点"}：${candidate.name}`,
      candidate.address ?? candidate.city ?? "",
    );
  };

  const handlePlan = async () => {
    setPlanning(true);
    setRouteError(null);
    setRoute(null);
    try {
      const result = await api.planSegment({
        origin: { longitude: origin.longitude, latitude: origin.latitude },
        destination: { longitude: destination.longitude, latitude: destination.latitude },
        mode,
        city: mode === "transit" ? city.trim() : undefined,
      });
      setRoute(result);
      addLog(
        "route",
        true,
        `${MODE_LABEL[mode]}路径：${origin.name} → ${destination.name}`,
        `${formatDistance(result.distanceMeters)} · ${formatDuration(result.durationSeconds)} · ${result.polyline.length} 个坐标点`,
      );
    } catch (error) {
      const message = errorMessage(error);
      setRouteError(message);
      addLog("route", false, `${MODE_LABEL[mode]}路径：${origin.name} → ${destination.name}`, message);
    } finally {
      setPlanning(false);
    }
  };

  const uriTargets = useMemo(
    () =>
      MODE_OPTIONS.map((option) => {
        let url = "";
        try {
          url = buildAmapNavigationUrl({
            name: destination.name,
            longitude: destination.longitude,
            latitude: destination.latitude,
            mode: option.value,
          });
        } catch {
          // Keep the button visible; the reason is shown in the report.
        }
        return { ...option, url };
      }),
    [destination],
  );

  const report = useMemo(
    () => ({
      generatedAt: new Date().toISOString(),
      page: window.location.href,
      userAgent: navigator.userAgent,
      viewport: `${window.innerWidth}×${window.innerHeight}`,
      jsKeyConfigured,
      health,
      healthError,
      amapReady,
      amapError,
      route: route
        ? {
            distanceMeters: route.distanceMeters,
            durationSeconds: route.durationSeconds,
            points: route.polyline.length,
            mode: route.mode,
            transitSegments: route.transitSegments,
          }
        : null,
      logs,
    }),
    [jsKeyConfigured, health, healthError, amapReady, amapError, route, logs],
  );

  const reportText = useMemo(() => JSON.stringify(report, null, 2), [report]);

  const copyReport = async () => {
    try {
      if (!navigator.clipboard) throw new Error("当前浏览器不支持剪贴板");
      await navigator.clipboard.writeText(reportText);
      setCopied(true);
      addLog("report", true, "测试报告已复制");
      window.setTimeout(() => setCopied(false), 2000);
    } catch (error) {
      addLog("report", false, "复制失败", errorMessage(error));
    }
  };

  const missing = [
    !jsKeyConfigured ? "frontend/.env.local → VITE_AMAP_JS_KEY" : null,
    health && !health.amapConfigured ? "backend/.env → AMAP_WEB_SERVICE_KEY" : null,
    health && !health.amapSecurityConfigured ? "backend/.env → AMAP_SECURITY_JS_CODE" : null,
  ].filter((item): item is string => Boolean(item));

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <div className="mx-auto max-w-3xl px-4 pb-16 pt-6 sm:px-6">
        <header className="mb-5">
          <p className="text-[11px] tracking-[0.12em] text-ink-3">ROUTEFLOW · PHASE 0</p>
          <h1 className="rf-display mt-2 text-[32px] leading-tight">高德能力验证</h1>
          <p className="mt-2 max-w-xl text-sm leading-relaxed text-ink-2">
            真实高德地图、POI 搜索、四种路径和 URI 唤起。这个页面只用于验证，不是最终产品 UI。
          </p>
        </header>

        <div className="mb-4 flex flex-wrap gap-2">
          <StatusChip label="JS Key" ok={jsKeyConfigured} />
          <StatusChip
            label="Web Service"
            ok={health ? health.amapConfigured : healthError ? false : null}
          />
          <StatusChip
            label="安全代理"
            ok={health ? health.amapSecurityConfigured : healthError ? false : null}
          />
          <StatusChip label="后端" ok={health ? true : healthError ? false : null} />
        </div>

        {(missing.length > 0 || healthError) && (
          <section className="mb-4 rounded-2xl border border-warning/30 bg-warning/5 p-4 text-sm leading-relaxed text-ink-2">
            <p className="font-medium text-ink">还需要配置</p>
            {healthError && <p className="mt-1">后端未连接：{healthError}</p>}
            {missing.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-5">
                {missing.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
            <p className="mt-2 text-xs">填完后重启后端和前端；Key 不要提交到代码仓库。</p>
            <button
              type="button"
              onClick={loadHealth}
              className="mt-3 rounded-lg border border-hairline px-3 py-1.5 text-xs font-medium text-ink"
            >
              刷新状态
            </button>
          </section>
        )}

        <section className="mb-4 overflow-hidden rounded-3xl border border-hairline bg-surface shadow-sm">
          <div className="flex items-center justify-between gap-3 border-b border-hairline px-4 py-3">
            <h2 className="rf-display text-lg">地图</h2>
            <select
              aria-label="地图样式"
              value={mapStyle}
              onChange={(event) => setMapStyle(event.target.value)}
              className="rounded-lg border border-hairline bg-paper px-2 py-1 text-xs text-ink-2 outline-none"
            >
              {MAP_STYLES.map((style) => (
                <option key={style.value} value={style.value}>
                  {style.label}
                </option>
              ))}
            </select>
          </div>
          <div className="relative bg-[#F2F0EA]" style={{ height: 340 }}>
            <div ref={mapContainer} style={{ width: "100%", height: "100%" }} />
            {!amapReady && (
              <div className="absolute inset-0 grid place-items-center bg-paper/85 p-6 text-center text-sm leading-relaxed text-ink-2">
                {amapError ?? (jsKeyConfigured ? "正在加载高德地图…" : "请先配置 VITE_AMAP_JS_KEY")}
              </div>
            )}
          </div>
          <div className="border-t border-hairline px-4 py-2 text-xs leading-relaxed text-ink-2">
            <p>
              地图脚本：{amapReady ? "已加载" : amapError ? "加载失败" : "加载中"} · WebGL：
              {webgl === null ? "检测中" : webgl ? "可用" : "不可用"} · 容器 DOM：
              {containerSize ? `${containerSize.width}×${containerSize.height}` : "—"} · 地图：
              {mapSize ? `${mapSize.width}×${mapSize.height}` : "—"}
            </p>
            {webgl === false && (
              <p className="mt-1 text-danger">
                当前浏览器未启用 WebGL，高德 2.0 地图无法绘制。请开启浏览器硬件加速，或直接用
                Android 手机打开本页。
              </p>
            )}
            {amapError && <p className="mt-1 text-danger">{amapError}</p>}
          </div>
        </section>

        <section className="mb-4 rounded-3xl border border-hairline bg-surface p-4 shadow-sm sm:p-5">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="rf-display text-lg">地点搜索</h2>
            <span className="text-xs text-ink-3">Web Service</span>
          </div>
          <form
            className="mt-3 flex flex-col gap-2 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              void handleSearch();
            }}
          >
            <input
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
              placeholder="地点名称"
              className="h-11 flex-1 rounded-xl border border-hairline bg-paper px-3 text-[15px] outline-none focus:border-accent"
            />
            <input
              value={city}
              onChange={(event) => setCity(event.target.value)}
              placeholder="城市"
              className="h-11 w-full rounded-xl border border-hairline bg-paper px-3 text-[15px] outline-none focus:border-accent sm:w-32"
            />
            <button
              type="submit"
              disabled={searching}
              className="h-11 shrink-0 rounded-xl bg-accent px-4 text-sm font-medium text-white disabled:opacity-50"
            >
              {searching ? "搜索中…" : "搜索"}
            </button>
          </form>

          {searchError && <p className="mt-3 text-sm text-danger">{searchError}</p>}

          {candidates.length > 0 && (
            <ul className="mt-3 divide-y divide-hairline rounded-xl border border-hairline">
              {candidates.map((candidate) => (
                <li
                  key={candidate.poiId}
                  className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{candidate.name}</p>
                    <p className="mt-0.5 truncate text-xs text-ink-2">
                      {[candidate.city, candidate.address].filter(Boolean).join(" · ") ||
                        candidate.category ||
                        "无地址"}
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-ink-3">
                      {candidate.longitude?.toFixed(6) ?? "—"},{" "}
                      {candidate.latitude?.toFixed(6) ?? "—"}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      onClick={() => applyCandidate(candidate, "origin")}
                      disabled={candidate.longitude === null || candidate.latitude === null}
                      className="rounded-lg bg-paper px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-40"
                    >
                      设为起点
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCandidate(candidate, "destination")}
                      disabled={candidate.longitude === null || candidate.latitude === null}
                      className="rounded-lg bg-paper px-3 py-1.5 text-xs font-medium text-ink disabled:opacity-40"
                    >
                      设为终点
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mb-4 rounded-3xl border border-hairline bg-surface p-4 shadow-sm sm:p-5">
          <h2 className="rf-display text-lg">路径规划</h2>
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            <div className="rounded-xl bg-paper p-3">
              <p className="text-xs text-ink-3">起点</p>
              <p className="mt-1 text-sm font-medium">{origin.name}</p>
              <p className="font-mono text-[11px] text-ink-3">
                {origin.longitude.toFixed(6)}, {origin.latitude.toFixed(6)}
              </p>
            </div>
            <div className="rounded-xl bg-paper p-3">
              <p className="text-xs text-ink-3">终点</p>
              <p className="mt-1 text-sm font-medium">{destination.name}</p>
              <p className="font-mono text-[11px] text-ink-3">
                {destination.longitude.toFixed(6)}, {destination.latitude.toFixed(6)}
              </p>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            {MODE_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => {
                  setMode(option.value);
                  setRoute(null);
                  setRouteError(null);
                }}
                className={`h-9 rounded-lg px-3 text-sm font-medium ${
                  mode === option.value ? "bg-accent text-white" : "bg-paper text-ink-2"
                }`}
              >
                {option.label}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-ink-3">公交规划使用上方输入的城市。</p>

          <button
            type="button"
            onClick={() => void handlePlan()}
            disabled={planning}
            className="mt-3 h-11 w-full rounded-xl bg-accent text-sm font-medium text-white disabled:opacity-50"
          >
            {planning ? "规划中…" : "开始规划"}
          </button>

          {routeError && <p className="mt-3 text-sm text-danger">{routeError}</p>}

          {route && (
            <div className="mt-3 rounded-xl border border-hairline bg-paper p-3">
              <p className="text-sm font-medium">
                {formatDistance(route.distanceMeters)} · {formatDuration(route.durationSeconds)} ·{" "}
                {route.polyline.length} 个坐标点
              </p>
              {route.transitSegments && route.transitSegments.length > 0 && (
                <ul className="mt-2 space-y-1 text-xs text-ink-2">
                  {route.transitSegments.map((segment, index) => (
                    <li key={`${segment.type}-${index}`}>
                      {segment.type === "walk" ? "步行" : segment.type === "bus" ? "公交" : "铁路"}
                      {segment.lineName ? ` · ${segment.lineName}` : ""}
                      {segment.distanceMeters ? ` · ${formatDistance(segment.distanceMeters)}` : ""}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </section>

        <section className="mb-4 rounded-3xl border border-hairline bg-surface p-4 shadow-sm sm:p-5">
          <h2 className="rf-display text-lg">URI 唤起</h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-2">
            目标：{destination.name}。必须用 Android 真机点击；网页里打开只算接口验证，不算真机验收。
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {uriTargets.map((target) => (
              <a
                key={target.value}
                href={target.url || "#"}
                target="_blank"
                rel="noreferrer"
                onClick={() =>
                  addLog(
                    "uri",
                    true,
                    `${target.label} URI 已触发`,
                    "请在 Android 真机确认是否唤起高德地图",
                  )
                }
                className="flex h-11 items-center justify-center rounded-xl bg-paper text-sm font-medium text-ink"
              >
                {target.label}
              </a>
            ))}
          </div>
          <details className="mt-3 text-xs text-ink-2">
            <summary className="cursor-pointer">查看生成的 URL</summary>
            <pre className="rf-scroll mt-2 max-h-40 overflow-auto rounded-lg bg-paper p-3 font-mono text-[11px] leading-relaxed">
              {uriTargets.map((target) => `${target.label}：${target.url || "未生成"}`).join("\n")}
            </pre>
          </details>
        </section>

        <section className="rounded-3xl border border-hairline bg-surface p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="rf-display text-lg">测试报告</h2>
            <button
              type="button"
              onClick={() => void copyReport()}
              className="rounded-lg border border-hairline px-3 py-1.5 text-xs font-medium text-ink"
            >
              {copied ? "已复制" : "复制 JSON"}
            </button>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-ink-3">
            唤起、原生定位、手机朝向需要在 Android 手机上人工记录，不能由本页代替。
          </p>

          <ol className="mt-3 space-y-2">
            {logs.length === 0 && <li className="text-sm text-ink-3">还没有操作记录。</li>}
            {logs.map((log, index) => (
              <li key={`${log.at}-${index}`} className="flex gap-2 text-sm">
                <span
                  className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                    log.ok ? "bg-success" : "bg-danger"
                  }`}
                />
                <div className="min-w-0">
                  <p className="font-medium">{log.title}</p>
                  <p className="text-xs text-ink-2">
                    {log.at} · {log.kind}
                    {log.detail ? ` · ${log.detail}` : ""}
                  </p>
                </div>
              </li>
            ))}
          </ol>

          <details className="mt-4 text-xs text-ink-2">
            <summary className="cursor-pointer">展开完整 JSON</summary>
            <pre className="rf-scroll mt-2 max-h-80 overflow-auto rounded-lg bg-paper p-3 font-mono text-[11px] leading-relaxed">
              {reportText}
            </pre>
          </details>
        </section>

        <footer className="mt-6 text-center text-[11px] leading-relaxed text-ink-3">
          Phase 0 · 高德能力验证页
          <br />
          真机验收项请记录到 docs/phase0-verification.md
        </footer>
      </div>
    </div>
  );
}
