import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";

import { Icon } from "../components/Icon";
import { MapAttribution } from "../components/MapAttribution";
import { AuthSheet } from "../features/auth/AuthSheet";
import { useAuthStore } from "../features/auth/authStore";
import { useConfirm } from "../features/dialogs/ConfirmDialog";
import type { TraceComment, TraceItem, TraceNode } from "../types/api";
import { browserPositionToGcj, getBestPosition } from "../lib/geolocation";
import { formatCommentTime } from "../lib/commentTime";
import { useT } from "../lib/i18n";
import { loadAmap } from "../services/amap";
import { api } from "../services/api";
import { CHINA_CENTER, CHINA_ZOOM } from "../lib/mapDefaults";
import { amapStyleFor, useResolvedTheme } from "../lib/theme";
import { useSettings } from "../stores/settingsStore";
import { useHardwareBack } from "../lib/useHardwareBack";
import { useSheetDismiss } from "../lib/useSheetDismiss";
import { useSheetDrag } from "../lib/useSheetDrag";
import type { AMapMap, AMapMarker, AMapNamespace } from "../types/amap";

interface Position {
  latitude: number;
  longitude: number;
  placeName: string | null;
  city?: string | null;
}

interface TraceViewMemory {
  latitude: number;
  longitude: number;
  zoom: number;
}

const TRACE_VIEW_PREFIX = "routeflow:trace-view:";

function readTraceView(accountId?: string): TraceViewMemory | null {
  try {
    const raw = window.localStorage.getItem(`${TRACE_VIEW_PREFIX}${accountId ?? "guest"}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TraceViewMemory>;
    const { latitude, longitude, zoom } = parsed;
    if (
      typeof latitude !== "number" ||
      typeof longitude !== "number" ||
      typeof zoom !== "number" ||
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      !Number.isFinite(zoom) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      return null;
    }
    return {
      latitude,
      longitude,
      zoom: Math.min(18, Math.max(3, zoom)),
    };
  } catch {
    return null;
  }
}

function saveTraceView(
  accountId: string | undefined,
  latitude: number,
  longitude: number,
  zoom: number,
): void {
  try {
    window.localStorage.setItem(
      `${TRACE_VIEW_PREFIX}${accountId ?? "guest"}`,
      JSON.stringify({ latitude, longitude, zoom }),
    );
  } catch {
    // A private-mode browser may refuse storage; the map still works.
  }
}

export default function CommunityPage() {
  const t = useT();
  const navigate = useNavigate();
  const askConfirm = useConfirm();
  const account = useAuthStore((state) => state.account);
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<AMapMap | null>(null);
  const AMapRef = useRef<AMapNamespace | null>(null);
  const markersRef = useRef<AMapMarker[]>([]);
  const meMarkerRef = useRef<AMapMarker | null>(null);
  const [position, setPosition] = useState<Position | null>(null);
  const [nodes, setNodes] = useState<TraceNode[]>([]);
  const [mapNodes, setMapNodes] = useState<TraceNode[]>([]);
  const [selectedNode, setSelectedNode] = useState<TraceNode | null>(null);
  const [traces, setTraces] = useState<TraceItem[]>([]);
  const [selectedTrace, setSelectedTrace] = useState<TraceItem | null>(null);
  const [comments, setComments] = useState<TraceComment[]>([]);
  const [commentText, setCommentText] = useState("");
  const [loading, setLoading] = useState(true);
  const [locating, setLocating] = useState(false);
  const [postOpen, setPostOpen] = useState(false);
  const [nearbyCollapsed, setNearbyCollapsed] = useState(false);
  const [content, setContent] = useState("");
  const [posting, setPosting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapSettled, setMapSettled] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [authReason, setAuthReason] = useState<string | null>(null);
  const [noticeClosing, setNoticeClosing] = useState(false);
  const [nodeClosing, setNodeClosing] = useState(false);
  const [likeBurstId, setLikeBurstId] = useState<string | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const noticeCloseTimerRef = useRef<number | null>(null);
  const nodeTimerRef = useRef<number | null>(null);
  const likeBurstTimerRef = useRef<number | null>(null);
  const likeInFlightRef = useRef<Set<string>>(new Set());
  const commentLikeInFlightRef = useRef<Set<string>>(new Set());
  const nodeSheetRef = useRef<HTMLElement | null>(null);
  const composeRef = useRef<HTMLDivElement | null>(null);
  const resolvedTheme = useResolvedTheme();
  const mapStyle = useSettings((state) => state.mapStyle);
  const amapStyle = amapStyleFor(resolvedTheme, mapStyle);
  const styleRef = useRef(amapStyle);
  styleRef.current = amapStyle;
  const { closing: postClosing, dismiss: dismissPost } = useSheetDismiss(
    postOpen,
    () => setPostOpen(false),
    300,
  );

  const requireAuth = (reason: string): boolean => {
    if (account) return true;
    setAuthReason(reason);
    setAuthOpen(true);
    return false;
  };

  const openAccount = () => {
    setAuthReason(null);
    setAuthOpen(true);
  };

  const clearNoticeTimers = () => {
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current);
    if (noticeCloseTimerRef.current !== null) window.clearTimeout(noticeCloseTimerRef.current);
    noticeTimerRef.current = null;
    noticeCloseTimerRef.current = null;
  };

  const dismissNotice = () => {
    if (!notice || noticeClosing) return;
    clearNoticeTimers();
    setNoticeClosing(true);
    noticeCloseTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      setNoticeClosing(false);
      noticeCloseTimerRef.current = null;
    }, 220);
  };

  useEffect(() => {
    if (!notice) return;
    setNoticeClosing(false);
    clearNoticeTimers();
    noticeTimerRef.current = window.setTimeout(dismissNotice, 4200);
    return () => {
      clearNoticeTimers();
    };
  }, [notice]);

  useEffect(() => {
    return () => {
      clearNoticeTimers();
      if (nodeTimerRef.current !== null) window.clearTimeout(nodeTimerRef.current);
      if (likeBurstTimerRef.current !== null) {
        window.clearTimeout(likeBurstTimerRef.current);
      }
      likeInFlightRef.current.clear();
    };
  }, []);

  const loadNearby = async (pos: Position) => {
    try {
      const result = await api.nearbyTraces({
        lat: pos.latitude,
        lng: pos.longitude,
        // The map shows every known node; only the drawer is limited to 500 m.
        radius: 20_000_000,
        limit: 500,
      });
      setMapNodes(result.nodes);
      setNodes(
        result.nodes.filter(
          (node) =>
            node.distanceMeters !== null && node.distanceMeters <= 500,
        ),
      );
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : "读取附近留痕失败");
      setNodes([]);
      setMapNodes([]);
    } finally {
      setLoading(false);
    }
  };

  const locate = () => {
    if (!navigator.geolocation) {
      setNotice("当前浏览器不支持定位。");
      return;
    }
    setLocating(true);
    void getBestPosition()
      .then(async (result) => {
        // The browser gives WGS84; AMap, the trace API and the nearby query
        // all work in GCJ-02 in China.
        const display = browserPositionToGcj(result);
        let placeName: string | null = null;
        let city: string | null = null;
        try {
          const place = await api.reverseGeocode({
            longitude: display.longitude,
            latitude: display.latitude,
          });
          placeName = place.placeName;
          city = place.city;
        } catch {
          // A location without a label is still usable.
        }
        const next: Position = {
          latitude: display.latitude,
          longitude: display.longitude,
          placeName,
          city,
        };
        setPosition(next);
        saveTraceView(account?.id, next.latitude, next.longitude, 15);
        setLocating(false);
        if (display.accuracyMeters > 80) {
          setNotice(
            `定位精度约 ${Math.round(display.accuracyMeters)} 米；留痕位置可能会有偏差。`,
          );
        }
        const map = mapRef.current;
        const AMap = AMapRef.current;
        if (map && AMap) {
          if (meMarkerRef.current?.setPosition) {
            meMarkerRef.current.setPosition([next.longitude, next.latitude]);
          } else {
            meMarkerRef.current = new AMap.Marker({
              position: [next.longitude, next.latitude],
              anchor: "center",
              zIndex: 200,
              content: '<span class="rf-trace-me" aria-label="你在这里"><i></i></span>',
            });
            map.add(meMarkerRef.current);
          }
          map.setZoomAndCenter?.(15, [next.longitude, next.latitude]);
        }
        await loadNearby(next);
      })
      .catch((error: unknown) => {
        setLocating(false);
        setLoading(false);
        const code = (error as { code?: number } | null)?.code;
        setNotice(
          code === 1
            ? "浏览器拒绝了定位；点地址栏左侧图标 → 网站设置 → 位置 → 允许。"
            : code === 2
              ? "系统拿不到位置；请检查 Windows 定位服务。"
              : "打开定位后才能发现身边真实的留痕。",
        );
      });
  };

  useEffect(() => {
    let cancelled = false;
    let settleTimer = 0;
    setMapSettled(false);
    void loadAmap()
      .then((AMap) => {
        if (cancelled || !mapContainerRef.current) return;
        AMapRef.current = AMap;
        const remembered = readTraceView(account?.id);
        const map = new AMap.Map(mapContainerRef.current, {
          zoom: remembered?.zoom ?? CHINA_ZOOM,
          center: remembered
            ? [remembered.longitude, remembered.latitude]
            : CHINA_CENTER,
          viewMode: "2D",
          mapStyle: styleRef.current,
        });
        mapRef.current = map;
        // AMap paints a light canvas for a moment even when the dark style is
        // requested. Keep the page-coloured cover until the first complete
        // frame so switching from Profile to 留痕 never flashes white.
        map.on?.("complete", () => {
          if (!cancelled) setMapSettled(true);
        });
        settleTimer = window.setTimeout(() => setMapSettled(true), 8000);
        setMapReady(true);
        if (remembered) {
          void loadNearby({
            latitude: remembered.latitude,
            longitude: remembered.longitude,
            placeName: null,
          });
        }
        locate();
      })
      .catch(() => {
        setMapSettled(true);
        setLoading(false);
        setNotice("地图暂时不可用。附近留痕列表仍可使用。");
      });
    return () => {
      cancelled = true;
      window.clearTimeout(settleTimer);
      markersRef.current = [];
      meMarkerRef.current = null;
      mapRef.current?.destroy();
      setMapReady(false);
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mapReady) return;
    mapRef.current?.setMapStyle(amapStyle);
  }, [amapStyle, mapReady]);

  const openNode = async (node: TraceNode) => {
    if (nodeTimerRef.current !== null) {
      window.clearTimeout(nodeTimerRef.current);
      nodeTimerRef.current = null;
    }
    setNodeClosing(false);
    setSelectedNode(node);
    setSelectedTrace(null);
    setComments([]);
    saveTraceView(
      account?.id,
      node.latitude,
      node.longitude,
      mapRef.current?.getZoom?.() ?? 15,
    );
    try {
      const result = await api.traceNode(
        node.id,
        position?.latitude,
        position?.longitude,
        account?.id,
      );
      setSelectedNode(result.node);
      setTraces(result.traces);
    } catch (caught) {
      setTraces([]);
      setNotice(caught instanceof Error ? caught.message : "读取留痕失败");
    }
  };

  const openLeaderboard = () => {
    const remembered = position ? null : readTraceView(account?.id);
    navigate("/leaderboard", {
      state: {
        position:
          position ??
          (remembered
            ? {
                latitude: remembered.latitude,
                longitude: remembered.longitude,
                placeName: null,
                city: null,
              }
            : null),
      },
    });
  };

  useEffect(() => {
    const map = mapRef.current;
    const AMap = AMapRef.current;
    if (!map || !AMap) return;
    for (const marker of markersRef.current) map.remove(marker);
    markersRef.current = [];
    for (const node of mapNodes) {
      const marker = new AMap.Marker({
        position: [node.longitude, node.latitude],
        anchor: "bottom-center",
        offset: new AMap.Pixel(0, -22),
        content: `<span class="rf-trace-marker" role="button" aria-label="查看这个地点的留痕">${node.traceCount}</span>`,
        zIndex: 80 + node.highestLevel,
      });
      marker.on?.("click", () => void openNode(node));
      map.add(marker);
      markersRef.current.push(marker);
    }
  }, [mapNodes]);

  const burstLike = (traceId: string) => {
    setLikeBurstId(traceId);
    if (likeBurstTimerRef.current !== null) {
      window.clearTimeout(likeBurstTimerRef.current);
    }
    likeBurstTimerRef.current = window.setTimeout(() => {
      setLikeBurstId(null);
      likeBurstTimerRef.current = null;
    }, 520);
  };

  const react = async (trace: TraceItem, kind: "like" | "encounter" | "helpful") => {
    if (!requireAuth("登录后可以回应你遇见的留痕。")) return;
    if (!account) return;

    if (kind === "like") {
      if (likeInFlightRef.current.has(trace.id)) return;
      likeInFlightRef.current.add(trace.id);
      const wasLiked = Boolean(trace.liked);
      const nextLiked = !wasLiked;
      const previousCount = trace.likeCount;
      setTraces((current) =>
        current.map((item) =>
          item.id !== trace.id
            ? item
            : {
                ...item,
                liked: nextLiked,
                likeCount: Math.max(0, previousCount + (nextLiked ? 1 : -1)),
              },
        ),
      );
      if (nextLiked) burstLike(trace.id);
      try {
        const result = await api.reactTrace(trace.id, account.id, "like");
        setTraces((current) =>
          current.map((item) =>
            item.id !== trace.id
              ? item
              : { ...item, liked: result.active, likeCount: result.count },
          ),
        );
        if (result.active && !nextLiked) burstLike(trace.id);
      } catch {
        setTraces((current) =>
          current.map((item) =>
            item.id !== trace.id
              ? item
              : { ...item, liked: wasLiked, likeCount: previousCount },
          ),
        );
        setNotice("互动暂时没有保存，请稍后再试。");
      } finally {
        likeInFlightRef.current.delete(trace.id);
      }
      return;
    }

    try {
      const result = await api.reactTrace(trace.id, account.id, kind);
      setTraces((current) =>
        current.map((item) =>
          item.id !== trace.id
            ? item
            : {
                ...item,
                encounterCount:
                  kind === "encounter" ? result.count : item.encounterCount,
                helpfulCount:
                  kind === "helpful" ? result.count : item.helpfulCount,
              },
        ),
      );
    } catch {
      setNotice("互动暂时没有保存，请稍后再试。");
    }
  };

  const openComments = async (trace: TraceItem) => {
    setSelectedTrace(trace);
    setCommentText("");
    try {
      const result = await api.traceComments(trace.id);
      setComments(result.comments);
    } catch {
      setComments([]);
    }
  };

  const likeComment = async (trace: TraceItem, comment: TraceComment) => {
    if (!requireAuth("登录后可以给评论点赞。")) return;
    if (!account || commentLikeInFlightRef.current.has(comment.id)) return;
    commentLikeInFlightRef.current.add(comment.id);
    const wasLiked = Boolean(comment.liked);
    const nextLiked = !wasLiked;
    const previousCount = comment.likeCount ?? 0;
    setComments((current) =>
      current.map((item) =>
        item.id !== comment.id
          ? item
          : {
              ...item,
              liked: nextLiked,
              likeCount: Math.max(0, previousCount + (nextLiked ? 1 : -1)),
            },
      ),
    );
    try {
      const result = await api.likeTraceComment(trace.id, comment.id);
      setComments((current) =>
        current.map((item) =>
          item.id !== comment.id
            ? item
            : { ...item, liked: result.active, likeCount: result.count },
        ),
      );
    } catch {
      setComments((current) =>
        current.map((item) =>
          item.id !== comment.id
            ? item
            : { ...item, liked: wasLiked, likeCount: previousCount },
        ),
      );
      setNotice("点赞暂时没有保存，请稍后再试。");
    } finally {
      commentLikeInFlightRef.current.delete(comment.id);
    }
  };

  const sendComment = async () => {
    if (!selectedTrace || !commentText.trim()) return;
    if (!requireAuth("登录后才能回复。")) return;
    if (!account) return;
    try {
      const result = await api.addTraceComment(selectedTrace.id, {
        authorId: account.id,
        authorName: account.displayName,
        content: commentText.trim(),
      });
      setComments((current) => [...current, result.comment]);
      setCommentText("");
      setTraces((current) =>
        current.map((item) =>
          item.id === selectedTrace.id
            ? { ...item, commentCount: item.commentCount + 1 }
            : item,
        ),
      );
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : "评论发送失败");
    }
  };

  const canDeleteTrace = (trace: TraceItem) =>
    Boolean(account && (account.id === trace.authorId || account.isAdmin));

  const removeTrace = async (trace: TraceItem) => {
    if (!requireAuth("登录后才能删除自己的留痕。")) return;
    if (!account || !canDeleteTrace(trace)) return;
    if (
      !(await askConfirm({
        title: "删除这条留痕？",
        message: "这条留痕、它的评论和互动都会一起删除，无法恢复。",
        confirmLabel: "删除",
        destructive: true,
      }))
    ) {
      return;
    }
    try {
      await api.deleteTrace(trace.id);
      setTraces((current) => current.filter((item) => item.id !== trace.id));
      if (selectedTrace?.id === trace.id) {
        setSelectedTrace(null);
        setComments([]);
      }
      if (position) await loadNearby(position);
      if (selectedNode) {
        try {
          const result = await api.traceNode(
            selectedNode.id,
            position?.latitude,
            position?.longitude,
            account.id,
          );
          setSelectedNode(result.node);
          setTraces(result.traces);
        } catch {
          closeNode();
        }
      }
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : "删除留痕失败");
    }
  };

  const canDeleteComment = (trace: TraceItem, comment: TraceComment) =>
    Boolean(
      account &&
        (account.id === comment.authorId ||
          account.id === trace.authorId ||
          account.isAdmin),
    );

  const removeComment = async (trace: TraceItem, comment: TraceComment) => {
    if (!requireAuth("登录后才能删除评论。")) return;
    if (!account || !canDeleteComment(trace, comment)) return;
    if (
      !(await askConfirm({
        title: "删除这条评论？",
        message: "评论会从这条留痕中移除，无法恢复。",
        confirmLabel: "删除",
        destructive: true,
      }))
    ) {
      return;
    }
    try {
      await api.deleteTraceComment(trace.id, comment.id);
      setComments((current) => current.filter((item) => item.id !== comment.id));
      setTraces((current) =>
        current.map((item) =>
          item.id === trace.id
            ? { ...item, commentCount: Math.max(0, item.commentCount - 1) }
            : item,
        ),
      );
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : "删除评论失败");
    }
  };

  const publish = async () => {
    if (!position || !content.trim()) return;
    if (!requireAuth("登录后才能在这里留下痕迹。")) return;
    if (!account) return;
    setPosting(true);
    setNotice(null);
    try {
      const result = await api.createTrace({
        authorId: account.id,
        authorName: account.displayName,
        content: content.trim(),
        latitude: position.latitude,
        longitude: position.longitude,
        poiName: position.placeName || "当前位置",
        nodeType: "moment",
        visitSource: "foreground_geolocation",
        visitedAt: new Date().toISOString(),
      });
      setContent("");
      dismissPost();
      await loadNearby(position);
      await openNode(result.node);
    } catch (caught) {
      setNotice(caught instanceof Error ? caught.message : "留痕发布失败");
    } finally {
      setPosting(false);
    }
  };

  const closeNode = () => {
    if (nodeClosing) return;
    setNodeClosing(true);
    nodeTimerRef.current = window.setTimeout(() => {
      setSelectedNode(null);
      setTraces([]);
      setSelectedTrace(null);
      setComments([]);
      setNodeClosing(false);
      nodeTimerRef.current = null;
    }, 300);
  };

  const closeComments = () => {
    setSelectedTrace(null);
    setComments([]);
    setCommentText("");
  };

  // Android back closes the topmost layer instead of walking out of the tab.
  useHardwareBack(Boolean(selectedNode), closeNode, 40);
  useHardwareBack(Boolean(selectedTrace), closeComments, 30);
  useHardwareBack(postOpen, dismissPost, 80);
  useSheetDrag({
    open: Boolean(selectedNode),
    sheetRef: nodeSheetRef,
    onDismiss: closeNode,
    disabled: nodeClosing,
    allowUpward: false,
  });
  useSheetDrag({
    open: postOpen,
    sheetRef: composeRef,
    onDismiss: dismissPost,
    disabled: postClosing,
    allowUpward: false,
  });

  return (
    <div className="rf-app rf-travel-app rf-trace-app">
      <div className="rf-trace-map" ref={mapContainerRef} />
      <div
        className={`rf-trace-map-cover ${mapSettled ? "is-hidden" : ""}`}
        aria-hidden="true"
      >
        <span className="rf-trace-map-cover__spinner" />
      </div>
      <header className="rf-trace-head liquid-glass-light">
        <div className="rf-trace-head__title">
          <h1>{t("留痕")}</h1>
          <button
            type="button"
            className="rf-trace-crown"
            onClick={openLeaderboard}
            aria-label={t("留痕排行榜")}
            title={t("留痕排行榜")}
          >
            <Icon name="crown" size={18} />
          </button>
        </div>
        <div className="rf-trace-head__actions">
          <button
            type="button"
            className="rf-trace-account"
            onClick={openAccount}
            aria-label={account ? t("账号") : t("登录")}
          >
            {account ? (
              <span className="rf-trace-account__avatar">
                {account.avatarUrl ? (
                  <img src={account.avatarUrl} alt="" />
                ) : (
                  (account.displayName || account.username).slice(0, 1)
                )}
              </span>
            ) : (
              <>
                <Icon name="user" size={17} />
                {t("登录")}
              </>
            )}
          </button>
          <button type="button" onClick={locate} disabled={locating} aria-label="定位">
            <Icon name="location" size={19} />
            {locating ? "定位中…" : "附近"}
          </button>
        </div>
      </header>

      {notice && (
        <button
          type="button"
          className={`rf-trace-notice ${noticeClosing ? "is-closing" : ""}`}
          onClick={dismissNotice}
        >
          {notice}
        </button>
      )}

      {!selectedNode && (
        <section className={`rf-trace-nearby liquid-glass-light ${nearbyCollapsed ? "is-collapsed" : ""}`}>
          <header>
            <button
              type="button"
              className="rf-trace-nearby__toggle"
              aria-expanded={!nearbyCollapsed}
              onClick={() => setNearbyCollapsed((value) => !value)}
            >
              <span>
                <strong>{nodes.length > 0 ? "身边的留痕" : "走向真实的地点"}</strong>
                <small>
                  {nodes.length > 0
                    ? `500 米内 · ${nodes.length} 个空间节点`
                    : "500 米内暂时没有留痕"}
                </small>
              </span>
              <Icon name="chevronDown" size={17} />
            </button>
          </header>
          <div className={`rf-trace-nearby__fold ${nearbyCollapsed ? "is-collapsed" : ""}`}>
            <div>
              {loading ? (
                <p>正在读取附近…</p>
              ) : nodes.length > 0 ? (
                <div className="rf-trace-nearby-list">
                  {nodes.slice(0, 6).map((node) => (
                    <button type="button" key={node.id} onClick={() => void openNode(node)}>
                      <strong>{node.name}</strong>
                      <span>
                        {node.distanceMeters !== null ? `约 ${node.distanceMeters}m · ` : ""}
                        {node.traceCount} 条留痕
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <button type="button" className="rf-trace-empty" onClick={locate}>
                  打开定位，发现附近真实存在的留痕
                </button>
              )}
            </div>
          </div>
          <button
            type="button"
            className="rf-trace-publish"
            onClick={() => setPostOpen(true)}
            disabled={!position}
          >
            <Icon name="plus" size={16} />
            在当前位置留下痕迹
          </button>
        </section>
      )}

      {selectedNode && (
        <section className={`rf-trace-sheet ${nodeClosing ? "is-closing" : ""}`} ref={nodeSheetRef}>
          <div className="rf-trace-sheet__handle" data-sheet-handle />
          <header data-sheet-drag-zone>
            <div>
              <h2>{selectedNode.name}</h2>
              <p>
                {selectedNode.distanceMeters !== null
                  ? `距你约 ${selectedNode.distanceMeters}m · `
                  : ""}
                {selectedNode.traceCount} 条留痕
              </p>
            </div>
            <button type="button" onClick={closeNode} aria-label="关闭">
              <Icon name="close" size={18} />
            </button>
          </header>
          <div className="rf-trace-sheet__body">
            {traces.length === 0 ? (
              <p className="rf-trace-sheet__empty">这里还没有公开留痕。</p>
            ) : (
              traces.map((trace) => (
                <article key={trace.id} className="rf-trace-card">
                  <header>
                    <button
                      type="button"
                      className="rf-trace-card__author"
                      onClick={() => navigate(`/u/${trace.authorId}`)}
                    >
                      {trace.authorName}
                    </button>
                    <span>Lv.{trace.level}</span>
                    <time
                      className="rf-trace-card__time"
                      dateTime={trace.publishedAt || trace.visitedAt}
                    >
                      {formatCommentTime(trace.publishedAt || trace.visitedAt)}
                    </time>
                    {canDeleteTrace(trace) && (
                      <button
                        type="button"
                        className="rf-trace-card__delete"
                        onClick={() => void removeTrace(trace)}
                        aria-label="删除留痕"
                        title="删除留痕"
                      >
                        <Icon name="trash" size={13} />
                      </button>
                    )}
                  </header>
                  <p>{trace.content}</p>
                  <div className="rf-trace-card__actions">
                    <button
                      type="button"
                      className={`rf-trace-like${trace.liked ? " is-liked" : ""}${
                        likeBurstId === trace.id ? " is-bursting" : ""
                      }`}
                      onClick={() => void react(trace, "like")}
                      aria-label={trace.liked ? "取消点赞" : "点赞"}
                      aria-pressed={Boolean(trace.liked)}
                    >
                      <svg
                        className="rf-trace-like__heart"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                        focusable="false"
                      >
                        <path d="M12 20.4 4.9 13.6a5.2 5.2 0 0 1 7.1-7.6 5.2 5.2 0 0 1 7.1 7.6Z" />
                      </svg>
                      {trace.likeCount}
                    </button>
                    <button type="button" onClick={() => void react(trace, "encounter")}>
                      我也遇见了 {trace.encounterCount}
                    </button>
                    <button type="button" onClick={() => void react(trace, "helpful")}>
                      有帮助 {trace.helpfulCount}
                    </button>
                    <button type="button" onClick={() => void openComments(trace)}>
                      评论 {trace.commentCount}
                    </button>
                  </div>
                  {selectedTrace?.id === trace.id && (
                    <div className="rf-trace-comments">
                      {comments.map((comment) => (
                        <div className="rf-trace-comment" key={comment.id}>
                          <p>
                            <strong>{comment.authorName}</strong>
                            {comment.content}
                          </p>
                          <div className="rf-trace-comment__meta">
                            <time
                              className="rf-trace-comment__time"
                              dateTime={comment.createdAt}
                            >
                              {formatCommentTime(comment.createdAt)}
                            </time>
                            <span className="rf-trace-comment__controls">
                              <button
                                type="button"
                                className={`rf-trace-comment__like${
                                  comment.liked ? " is-liked" : ""
                                }`}
                                onClick={() => void likeComment(trace, comment)}
                                aria-label={comment.liked ? "取消点赞" : "给评论点赞"}
                                aria-pressed={Boolean(comment.liked)}
                              >
                                <svg
                                  className="rf-trace-comment__heart"
                                  viewBox="0 0 24 24"
                                  aria-hidden="true"
                                  focusable="false"
                                >
                                  <path d="M12 20.4 4.9 13.6a5.2 5.2 0 0 1 7.1-7.6 5.2 5.2 0 0 1 7.1 7.6Z" />
                                </svg>
                                {comment.likeCount ? comment.likeCount : "赞"}
                              </button>
                              {canDeleteComment(trace, comment) && (
                                <button
                                  type="button"
                                  className="rf-trace-comment__delete"
                                  onClick={() => void removeComment(trace, comment)}
                                  aria-label="删除评论"
                                >
                                  删除
                                </button>
                              )}
                            </span>
                          </div>
                        </div>
                      ))}
                      <div className="rf-trace-comment-form">
                        <input
                          value={commentText}
                          onChange={(event) => setCommentText(event.target.value)}
                          maxLength={40}
                          placeholder="写一句简短的回复"
                        />
                        <button type="button" onClick={() => void sendComment()}>
                          发送
                        </button>
                      </div>
                    </div>
                  )}
                </article>
              ))
            )}
          </div>
          <button
            type="button"
            className="rf-trace-sheet__add"
            onClick={() => setPostOpen(true)}
            disabled={!position}
          >
            ＋ 在此地点留下痕迹
          </button>
        </section>
      )}

      {postOpen &&
        createPortal(
          <div className={`rf-trace-compose-layer ${postClosing ? "is-closing" : ""}`}>
            <button
              type="button"
              className="rf-trace-compose-scrim"
              onClick={dismissPost}
              aria-label="关闭"
            />
            <div className="rf-trace-compose" ref={composeRef}>
              <div className="rf-trace-sheet__handle" data-sheet-handle />
              <header data-sheet-drag-zone>
                <div>
                  <h2>留下痕迹</h2>
                  <p>{position?.placeName || "当前位置"}</p>
                </div>
                <button type="button" onClick={dismissPost} aria-label="关闭">
                  <Icon name="close" size={18} />
                </button>
              </header>
              <textarea
                value={content}
                onChange={(event) => setContent(event.target.value)}
                maxLength={40}
                rows={3}
                placeholder="写给以后经过这里的人，40 字以内"
              />
              <div className="rf-trace-compose__foot">
                <span>{Array.from(content).length}/40</span>
                <button type="button" onClick={() => void publish()} disabled={posting || !content.trim()}>
                  {posting ? "发布中…" : "发布留痕"}
                </button>
              </div>
              <p className="rf-trace-compose__note">
                发布后其他经过这里的人可以看到。不会公开你的实时位置或私人轨迹。
              </p>
            </div>
          </div>,
          document.body,
        )}

      <AuthSheet
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        reason={authReason}
      />

      <MapAttribution className="rf-trace-attribution" />
    </div>
  );
}
