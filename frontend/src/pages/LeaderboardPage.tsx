import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";

import { Icon } from "../components/Icon";
import { MapAttribution } from "../components/MapAttribution";
import { useAuthStore } from "../features/auth/authStore";
import { CityPickerSheet } from "../features/explore/CityPickerSheet";
import { formatCommentTime } from "../lib/commentTime";
import { useT } from "../lib/i18n";
import { amapStyleFor, useResolvedTheme } from "../lib/theme";
import { useHardwareBack } from "../lib/useHardwareBack";
import { loadAmap } from "../services/amap";
import { api } from "../services/api";
import type { AMapMap } from "../types/amap";
import type {
  LeaderboardEntry,
  LeaderboardResult,
  PoiCandidate,
  TraceComment,
} from "../types/api";
import "../features/trace/leaderboard.css";

interface LeaderboardPosition {
  latitude: number;
  longitude: number;
  placeName: string | null;
  city?: string | null;
}

interface LeaderboardRegion {
  name: string;
  latitude: number;
  longitude: number;
}

const BEIJING: LeaderboardRegion = {
  name: "北京",
  latitude: 39.9042,
  longitude: 116.4074,
};

function shortCityName(name: string): string {
  return name.replace(/(特别行政区|市)$/, "");
}

function initialLocation(position: LeaderboardPosition | null): {
  region: LeaderboardRegion;
  city: string;
} {
  if (!position) return { region: BEIJING, city: "北京" };
  const city = position.city?.trim() || "";
  return {
    region: {
      name: city || position.placeName?.trim() || "当前位置",
      latitude: position.latitude,
      longitude: position.longitude,
    },
    city: city ? shortCityName(city) : "",
  };
}

function EntryAvatar({
  url,
  name,
  onClick,
}: {
  url: string | null;
  name: string;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      className="rf-leaderboard__avatar"
      onClick={onClick}
      aria-label={`查看${name}的主页`}
    >
      {url ? (
        <img src={url} alt="" />
      ) : (
        <span>{(name || "旅").slice(0, 1)}</span>
      )}
    </button>
  );
}

function DetailMap({ entry }: { entry: LeaderboardEntry }) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<AMapMap | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const resolvedTheme = useResolvedTheme();

  useEffect(() => {
    let active = true;
    let timer = 0;
    setStatus("loading");
    loadAmap()
      .then((AMap) => {
        if (!active) return;
        timer = window.setTimeout(() => {
          if (!active || !containerRef.current) return;
          try {
            const map = new AMap.Map(containerRef.current, {
              zoom: 16,
              center: [entry.longitude, entry.latitude],
              viewMode: "2D",
              mapStyle: amapStyleFor(resolvedTheme, "normal"),
            });
            const marker = new AMap.Marker({
              position: [entry.longitude, entry.latitude],
              anchor: "center",
              zIndex: 200,
              content:
                '<span class="rf-lb-map-pin" aria-hidden="true"><i></i></span>',
            });
            map.add(marker);
            mapRef.current = map;
            setStatus("ready");
            window.setTimeout(() => map.resize?.(), 80);
          } catch {
            setStatus("failed");
          }
        }, 80);
      })
      .catch(() => {
        if (active) setStatus("failed");
      });
    return () => {
      active = false;
      window.clearTimeout(timer);
      mapRef.current?.destroy();
      mapRef.current = null;
    };
    // The point is the identity of this map instance; theme changes are
    // painted separately below without rebuilding the marker.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.latitude, entry.longitude]);

  useEffect(() => {
    mapRef.current?.setMapStyle(amapStyleFor(resolvedTheme, "normal"));
  }, [resolvedTheme]);

  return (
    <div className="rf-lb-detail__map">
      <div className="rf-lb-detail__map-canvas" ref={containerRef} />
      {status !== "ready" && (
        <div className={`rf-lb-detail__map-status is-${status}`}>
          <span className="rf-lb-detail__map-pin">
            <Icon name="location" size={22} />
          </span>
          <small>
            {status === "failed" ? "地图暂时不可用" : "地图加载中…"}
          </small>
        </div>
      )}
      <span className="rf-lb-detail__place">
        <Icon name="location" size={14} />
        <span>{entry.placeName || "这个位置"}</span>
      </span>
      <MapAttribution className="rf-lb-detail__attribution" />
    </div>
  );
}

export default function LeaderboardPage() {
  const t = useT();
  const navigate = useNavigate();
  const location = useLocation();
  const account = useAuthStore((state) => state.account);
  const currentPosition = (
    location.state as { position?: LeaderboardPosition | null } | null
  )?.position ?? null;
  const initial = useMemo(
    () => initialLocation(currentPosition),
    [currentPosition],
  );
  const [region, setRegion] = useState<LeaderboardRegion>(initial.region);
  const [city, setCity] = useState(initial.city);
  const [result, setResult] = useState<LeaderboardResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [locationOpen, setLocationOpen] = useState(false);
  const [switchingRegion, setSwitchingRegion] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [detail, setDetail] = useState<LeaderboardEntry | null>(null);
  const [detailComments, setDetailComments] = useState<TraceComment[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailClosing, setDetailClosing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [replyTo, setReplyTo] = useState<TraceComment | null>(null);
  const [replyPosting, setReplyPosting] = useState(false);
  const detailRequestRef = useRef(0);
  const detailCloseTimerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<number | null>(null);
  const likeInFlightRef = useRef<Set<string>>(new Set());
  const replyInputRef = useRef<HTMLInputElement | null>(null);
  const replyBoxRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .leaderboard({
        lat: region.latitude,
        lng: region.longitude,
        radius: 3000,
        limit: 50,
      })
      .then((next) => {
        if (active) setResult(next);
      })
      .catch((caught) => {
        if (!active) return;
        setResult(null);
        setError(caught instanceof Error ? caught.message : "排行榜读取失败");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [region.latitude, region.longitude, reloadKey]);

  const entries = result?.entries ?? [];
  const regionLabel = region.name || t("当前位置");

  useEffect(() => {
    if (!detail) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [detail]);

  useEffect(
    () => () => {
      if (detailCloseTimerRef.current !== null) {
        window.clearTimeout(detailCloseTimerRef.current);
      }
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    },
    [],
  );

  const showNotice = (message: string) => {
    setNotice(message);
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 2600);
  };

  const patchEntries = (
    predicate: (entry: LeaderboardEntry) => boolean,
    patch: (entry: LeaderboardEntry) => Partial<LeaderboardEntry>,
  ) => {
    setResult((current) =>
      current
        ? {
            ...current,
            entries: current.entries.map((entry) =>
              predicate(entry) ? { ...entry, ...patch(entry) } : entry,
            ),
          }
        : current,
    );
  };

  const closeDetail = () => {
    if (!detail || detailClosing) return;
    detailRequestRef.current += 1;
    setDetailClosing(true);
    if (detailCloseTimerRef.current !== null) {
      window.clearTimeout(detailCloseTimerRef.current);
    }
    detailCloseTimerRef.current = window.setTimeout(() => {
      setDetail(null);
      setDetailClosing(false);
      detailCloseTimerRef.current = null;
    }, 240);
  };

  useHardwareBack(Boolean(detail), closeDetail, 120);

  const close = () => {
    const historyIndex = (
      window.history.state as { idx?: number } | null
    )?.idx;
    if (typeof historyIndex === "number" && historyIndex > 0) navigate(-1);
    else navigate("/community", { replace: true });
  };

  const loadDetailComments = async (entry: LeaderboardEntry) => {
    const request = ++detailRequestRef.current;
    setDetailLoading(true);
    setDetailError(null);
    try {
      const next = await api.traceComments(entry.traceId);
      if (request !== detailRequestRef.current) return;
      setDetailComments(next.comments);
    } catch (caught) {
      if (request !== detailRequestRef.current) return;
      setDetailComments([]);
      setDetailError(
        caught instanceof Error ? caught.message : "评论读取失败",
      );
    } finally {
      if (request === detailRequestRef.current) setDetailLoading(false);
    }
  };

  const toggleTraceLike = async (traceId: string) => {
    if (!account) {
      showNotice("登录后才能点赞。");
      return;
    }
    const key = `trace:${traceId}`;
    if (likeInFlightRef.current.has(key)) return;
    const traceEntry = result?.entries.find((entry) => entry.traceId === traceId);
    const openTrace = detail?.traceId === traceId ? detail : null;
    const wasLiked =
      openTrace?.traceLiked ?? traceEntry?.traceLiked ?? false;
    const previousCount =
      openTrace?.traceLikeCount ?? traceEntry?.traceLikeCount ?? 0;
    const nextLiked = !wasLiked;
    const nextCount = Math.max(0, previousCount + (nextLiked ? 1 : -1));
    likeInFlightRef.current.add(key);

    patchEntries(
      (entry) => entry.traceId === traceId,
      (entry) => ({
        traceLiked: nextLiked,
        traceLikeCount: nextCount,
        ...(entry.kind === "trace"
          ? { liked: nextLiked, value: nextCount }
          : {}),
      }),
    );
    setDetail((current) =>
      current && current.traceId === traceId
        ? {
            ...current,
            traceLiked: nextLiked,
            traceLikeCount: nextCount,
            ...(current.kind === "trace"
              ? { liked: nextLiked, value: nextCount }
              : {}),
          }
        : current,
    );

    try {
      const response = await api.reactTrace(traceId, account.id, "like");
      patchEntries(
        (entry) => entry.traceId === traceId,
        (entry) => ({
          traceLiked: response.active,
          traceLikeCount: response.count,
          ...(entry.kind === "trace"
            ? { liked: response.active, value: response.count }
            : {}),
        }),
      );
      setDetail((current) =>
        current && current.traceId === traceId
          ? {
              ...current,
              traceLiked: response.active,
              traceLikeCount: response.count,
              ...(current.kind === "trace"
                ? { liked: response.active, value: response.count }
                : {}),
            }
          : current,
      );
      if (response.count <= 0) {
        setReloadKey((value) => value + 1);
      }
    } catch {
      patchEntries(
        (entry) => entry.traceId === traceId,
        (entry) => ({
          traceLiked: wasLiked,
          traceLikeCount: previousCount,
          ...(entry.kind === "trace"
            ? { liked: wasLiked, value: previousCount }
            : {}),
        }),
      );
      setDetail((current) =>
        current && current.traceId === traceId
          ? {
              ...current,
              traceLiked: wasLiked,
              traceLikeCount: previousCount,
              ...(current.kind === "trace"
                ? { liked: wasLiked, value: previousCount }
                : {}),
            }
          : current,
      );
      showNotice("点赞没有保存，请稍后再试。");
    } finally {
      likeInFlightRef.current.delete(key);
    }
  };

  const toggleCommentLike = async (traceId: string, commentId: string) => {
    if (!account) {
      showNotice("登录后才能点赞。");
      return;
    }
    const key = `comment:${commentId}`;
    if (likeInFlightRef.current.has(key)) return;
    const commentEntry = result?.entries.find(
      (entry) => entry.kind === "comment" && entry.commentId === commentId,
    );
    const commentState = detailComments.find(
      (comment) => comment.id === commentId,
    );
    const openComment =
      detail?.commentId === commentId ? detail : null;
    const wasLiked =
      commentState?.liked ?? commentEntry?.liked ?? openComment?.liked ?? false;
    const previousCount =
      commentState?.likeCount ??
      commentEntry?.value ??
      openComment?.value ??
      0;
    const nextLiked = !wasLiked;
    const nextCount = Math.max(0, previousCount + (nextLiked ? 1 : -1));
    const existed = Boolean(commentEntry);
    likeInFlightRef.current.add(key);

    patchEntries(
      (entry) => entry.kind === "comment" && entry.commentId === commentId,
      () => ({ liked: nextLiked, value: nextCount }),
    );
    setDetailComments((current) =>
      current.map((comment) =>
        comment.id === commentId
          ? { ...comment, liked: nextLiked, likeCount: nextCount }
          : comment,
      ),
    );
    setDetail((current) =>
      current && current.commentId === commentId
        ? { ...current, liked: nextLiked, value: nextCount }
        : current,
    );

    try {
      const response = await api.likeTraceComment(traceId, commentId);
      patchEntries(
        (entry) => entry.kind === "comment" && entry.commentId === commentId,
        () => ({ liked: response.active, value: response.count }),
      );
      setDetailComments((current) =>
        current.map((comment) =>
          comment.id === commentId
            ? {
                ...comment,
                liked: response.active,
                likeCount: response.count,
              }
            : comment,
        ),
      );
      setDetail((current) =>
        current && current.commentId === commentId
          ? { ...current, liked: response.active, value: response.count }
          : current,
      );
      if (response.count <= 0 || !existed) {
        setReloadKey((value) => value + 1);
      }
    } catch {
      patchEntries(
        (entry) => entry.kind === "comment" && entry.commentId === commentId,
        () => ({ liked: wasLiked, value: previousCount }),
      );
      setDetailComments((current) =>
        current.map((comment) =>
          comment.id === commentId
            ? { ...comment, liked: wasLiked, likeCount: previousCount }
            : comment,
        ),
      );
      setDetail((current) =>
        current && current.commentId === commentId
          ? { ...current, liked: wasLiked, value: previousCount }
          : current,
      );
      showNotice("点赞没有保存，请稍后再试。");
    } finally {
      likeInFlightRef.current.delete(key);
    }
  };

  const toggleEntryLike = (entry: LeaderboardEntry) => {
    if (entry.kind === "trace") {
      void toggleTraceLike(entry.traceId);
    } else if (entry.commentId) {
      void toggleCommentLike(entry.traceId, entry.commentId);
    }
  };

  const openDetail = (entry: LeaderboardEntry) => {
    if (detailCloseTimerRef.current !== null) {
      window.clearTimeout(detailCloseTimerRef.current);
      detailCloseTimerRef.current = null;
    }
    setDetailClosing(false);
    setDetail(entry);
    setDetailComments([]);
    setDetailError(null);
    setReplyText("");
    setReplyTo(null);
    setReplyPosting(false);
    void loadDetailComments(entry);
  };

  const startReply = (comment: TraceComment) => {
    setReplyTo(comment);
    window.requestAnimationFrame(() => {
      replyBoxRef.current?.scrollIntoView({
        block: "nearest",
        behavior: "smooth",
      });
      replyInputRef.current?.focus();
    });
  };

  const sendReply = async () => {
    if (!detail) return;
    if (!account) {
      showNotice("登录后才能回复。");
      return;
    }
    const content = replyText.trim();
    if (!content || replyPosting) return;
    setReplyPosting(true);
    const traceId = detail.traceId;
    try {
      const result = await api.addTraceComment(traceId, {
        authorId: account.id,
        authorName: account.displayName,
        content,
        parentId: replyTo?.id ?? null,
      });
      setDetailComments((current) => [...current, result.comment]);
      setDetail((current) =>
        current && current.traceId === traceId
          ? {
              ...current,
              traceCommentCount: current.traceCommentCount + 1,
            }
          : current,
      );
      patchEntries(
        (entry) => entry.traceId === traceId,
        (entry) => ({
          traceCommentCount: entry.traceCommentCount + 1,
        }),
      );
      setReplyText("");
      setReplyTo(null);
    } catch {
      showNotice("回复没有发送，请稍后再试。");
    } finally {
      setReplyPosting(false);
    }
  };

  const openProfile = (event: MouseEvent<HTMLElement>, accountId: string) => {
    event.stopPropagation();
    navigate(`/u/${accountId}`);
  };

  const onRowKeyDown = (
    event: KeyboardEvent<HTMLDivElement>,
    entry: LeaderboardEntry,
  ) => {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openDetail(entry);
    }
  };

  const selectCity = async (value: string) => {
    if (switchingRegion) return;
    setSwitchingRegion(true);
    setError(null);
    try {
      const center = await api.cityCenter(value);
      const name = center.name || value;
      setCity(shortCityName(name));
      setRegion({
        name,
        latitude: center.latitude,
        longitude: center.longitude,
      });
    } catch (caught) {
      setLocationOpen(false);
      setError(caught instanceof Error ? caught.message : "无法读取这个地区");
    } finally {
      setSwitchingRegion(false);
    }
  };

  const selectPlace = (place: PoiCandidate) => {
    if (place.latitude === null || place.longitude === null) return;
    setRegion({
      name: place.name,
      latitude: place.latitude,
      longitude: place.longitude,
    });
    if (place.city) setCity(shortCityName(place.city));
    setLocationOpen(false);
  };

  const useCurrentLocation = () => {
    if (!currentPosition) return;
    const next = initialLocation(currentPosition);
    setRegion(next.region);
    setCity(next.city);
    setLocationOpen(false);
  };

  const commentById = new Map(
    detailComments.map((comment) => [comment.id, comment]),
  );
  const childrenByParent = new Map<string, TraceComment[]>();
  for (const comment of detailComments) {
    if (!comment.parentId || !commentById.has(comment.parentId)) continue;
    const children = childrenByParent.get(comment.parentId) ?? [];
    children.push(comment);
    childrenByParent.set(comment.parentId, children);
  }
  const rootComments = detailComments.filter(
    (comment) =>
      !comment.parentId || !commentById.has(comment.parentId),
  );

  const renderComment = (comment: TraceComment, depth = 0): ReactNode => {
    const children = childrenByParent.get(comment.id) ?? [];
    const parentComment = comment.parentId
      ? commentById.get(comment.parentId)
      : null;
    return (
      <Fragment key={comment.id}>
        <article
          className={`rf-lb-detail__comment${
            comment.id === detail?.commentId ? " is-selected" : ""
          }${depth > 0 ? " is-reply" : ""}`}
          style={
            depth > 0
              ? ({
                  "--reply-depth": Math.min(depth, 3),
                } as CSSProperties)
              : undefined
          }
        >
          <button
            type="button"
            className="rf-lb-detail__comment-avatar"
            onClick={(event) => openProfile(event, comment.authorId)}
            aria-label={`查看${comment.authorName}的主页`}
          >
            {(comment.authorName || "旅").slice(0, 1)}
          </button>
          <div>
            <header>
              <button
                type="button"
                className="rf-lb-detail__comment-name"
                onClick={(event) => openProfile(event, comment.authorId)}
              >
                {comment.authorName}
              </button>
              <time dateTime={comment.createdAt}>
                {formatCommentTime(comment.createdAt)}
              </time>
              {parentComment && (
                <span className="rf-lb-detail__reply-to">
                  {t("回复")} @{parentComment.authorName}
                </span>
              )}
              {comment.id === detail?.commentId && (
                <em>{t("榜单评论")}</em>
              )}
              <button
                type="button"
                className={`rf-lb-detail__comment-like${
                  comment.liked ? " is-liked" : ""
                }`}
                onClick={() =>
                  void toggleCommentLike(detail!.traceId, comment.id)
                }
                aria-label={comment.liked ? "取消评论点赞" : "给评论点赞"}
                aria-pressed={Boolean(comment.liked)}
              >
                <Icon name="heart" size={11} />
                {comment.likeCount ?? 0}
              </button>
            </header>
            <p>{comment.content}</p>
            <div className="rf-lb-detail__comment-foot">
              <button
                type="button"
                className="rf-lb-detail__comment-reply"
                onClick={() => startReply(comment)}
              >
                {t("回复")}
              </button>
            </div>
          </div>
        </article>
        {children.map((child) => renderComment(child, depth + 1))}
      </Fragment>
    );
  };

  return (
    <div className="rf-app rf-leaderboard-page">
      <header className="rf-leaderboard__head">
        <button
          type="button"
          className="rf-leaderboard__region"
          onClick={() => setLocationOpen(true)}
          aria-label={t("更改地区")}
          disabled={switchingRegion}
        >
          <Icon name="location" size={15} />
          <span>{switchingRegion ? t("读取地区…") : regionLabel}</span>
          <Icon name="chevronDown" size={13} />
        </button>
        <div className="rf-leaderboard__title">
          <span className="rf-leaderboard__eyebrow">{t("留痕")}</span>
          <h1>{t("排行榜")}</h1>
        </div>
        <button
          type="button"
          className="rf-leaderboard__close"
          onClick={close}
          aria-label={t("关闭")}
        >
          <Icon name="close" size={18} />
        </button>
      </header>

      <div className="rf-leaderboard__intro">
        <span>{t("3 公里内")}</span>
        <span>{t("按点赞量排序")}</span>
      </div>

      <div className="rf-leaderboard__list" aria-busy={loading}>
        {loading ? (
          <div className="rf-leaderboard__skeletons" aria-hidden="true">
            {[0, 1, 2, 3, 4].map((index) => (
              <div className="rf-leaderboard__skeleton" key={index}>
                <span />
                <i />
                <b />
              </div>
            ))}
          </div>
        ) : error ? (
          <div className="rf-leaderboard__empty">
            <p>{error}</p>
            <button
              type="button"
              onClick={() => setReloadKey((value) => value + 1)}
            >
              {t("重试")}
            </button>
          </div>
        ) : entries.length === 0 ? (
          <div className="rf-leaderboard__empty">
            <span className="rf-leaderboard__empty-crown">
              <Icon name="crown" size={28} />
            </span>
            <p>{t("这个区域暂时还没有上榜的留痕。")}</p>
            <small>{t("收到赞的留痕和评论会出现在这里。")}</small>
          </div>
        ) : (
          entries.map((entry, index) => (
            <div
              className="rf-leaderboard__row"
              key={entry.id}
              role="button"
              tabIndex={0}
              onClick={() => openDetail(entry)}
              onKeyDown={(event) => onRowKeyDown(event, entry)}
              aria-label={`查看${entry.displayName}的${entry.kind === "comment" ? "评论" : "留痕"}`}
              style={{ "--row-index": Math.min(index, 8) } as CSSProperties}
            >
              <span className="rf-leaderboard__rank">{index + 1}</span>
              <EntryAvatar
                url={entry.avatarUrl}
                name={entry.displayName}
                onClick={(event) => openProfile(event, entry.authorId)}
              />
              <span className="rf-leaderboard__identity">
                <span className="rf-leaderboard__name-row">
                  <button
                    type="button"
                    className="rf-leaderboard__name"
                    onClick={(event) => openProfile(event, entry.authorId)}
                  >
                    {entry.displayName || entry.username}
                  </button>
                  <small>Lv.{entry.level}</small>
                </span>
                <span
                  className={`rf-leaderboard__preview is-${entry.kind}`}
                >
                  <em>{entry.kind === "comment" ? t("评论") : t("留痕")}</em>
                  <span>
                    {entry.kind === "comment"
                      ? entry.content
                      : entry.traceContent}
                  </span>
                </span>
                {entry.kind === "comment" && (
                  <span className="rf-leaderboard__preview is-trace">
                    <em>{t("留痕")}</em>
                    <span>{entry.traceContent}</span>
                  </span>
                )}
              </span>
              <button
                type="button"
                className={`rf-leaderboard__value is-likes${
                  entry.liked ? " is-liked" : ""
                }`}
                onClick={(event) => {
                  event.stopPropagation();
                  toggleEntryLike(entry);
                }}
                aria-label={entry.liked ? "取消点赞" : "点赞"}
                aria-pressed={entry.liked}
              >
                <Icon name="heart" size={14} />
                {entry.value}
              </button>
            </div>
          ))
        )}
      </div>

      <p className="rf-leaderboard__cloud">
        <Icon name="globe" size={12} />
        {t("榜单数据保存在云端")}
      </p>

      <CityPickerSheet
        open={locationOpen}
        selected={city}
        currentCity={
          currentPosition?.city
            ? shortCityName(currentPosition.city)
            : currentPosition?.placeName ?? null
        }
        onClose={() => setLocationOpen(false)}
        onSelect={(value) => void selectCity(value)}
        onUseCurrent={currentPosition ? useCurrentLocation : undefined}
        onSelectPlace={selectPlace}
        placeCity={city}
        keepOpenOnCitySelect
      />

      {detail &&
        createPortal(
          <div
            className={`rf-lb-detail ${detailClosing ? "is-closing" : ""}`}
            role="dialog"
            aria-modal="true"
            aria-label={t("留痕详情")}
          >
            <DetailMap entry={detail} />
            <button
              type="button"
              className="rf-lb-detail__back"
              onClick={closeDetail}
              aria-label={t("返回排行榜")}
            >
              <Icon name="chevronLeft" size={19} />
            </button>
            <span className="rf-lb-detail__title">{t("留痕详情")}</span>

            <div className="rf-lb-detail__body">
              <article className="rf-lb-detail__trace">
                <header>
                  <button
                    type="button"
                    className="rf-lb-detail__trace-avatar"
                    onClick={(event) =>
                      openProfile(event, detail.traceAuthorId)
                    }
                    aria-label={`查看${detail.traceAuthorName}的主页`}
                  >
                    {detail.traceAuthorAvatarUrl ? (
                      <img src={detail.traceAuthorAvatarUrl} alt="" />
                    ) : (
                      <span>
                        {(detail.traceAuthorName || "旅").slice(0, 1)}
                      </span>
                    )}
                  </button>
                  <div>
                    <strong>{detail.traceAuthorName}</strong>
                    <small>
                      {formatCommentTime(detail.tracePublishedAt)} ·{" "}
                      {detail.placeName || t("这个位置")}
                    </small>
                  </div>
                  <span className="rf-lb-detail__tag">{t("留痕")}</span>
                </header>
                <p>{detail.traceContent}</p>
                <footer>
                  <button
                    type="button"
                    className={`rf-lb-detail__like${
                      detail.traceLiked ? " is-liked" : ""
                    }`}
                    onClick={() => void toggleTraceLike(detail.traceId)}
                    aria-label={detail.traceLiked ? "取消点赞" : "点赞"}
                    aria-pressed={detail.traceLiked}
                  >
                    <Icon name="heart" size={14} />
                    {detail.traceLikeCount}
                  </button>
                  <span>
                    <Icon name="comment" size={14} />
                    {detail.traceCommentCount}
                  </span>
                </footer>
              </article>

              <section className="rf-lb-detail__comments">
                <header>
                  <h2>{t("评论与回复")}</h2>
                  <span>{detailComments.length}</span>
                </header>
                {detailLoading ? (
                  <div className="rf-lb-detail__comment-skeletons" aria-hidden="true">
                    {[0, 1].map((index) => (
                      <div key={index}>
                        <i />
                        <b />
                      </div>
                    ))}
                  </div>
                ) : detailError ? (
                  <div className="rf-lb-detail__comments-empty">
                    <p>{detailError}</p>
                    <button
                      type="button"
                      onClick={() => void loadDetailComments(detail)}
                    >
                      {t("重试")}
                    </button>
                  </div>
                ) : detailComments.length === 0 ? (
                  <p className="rf-lb-detail__comments-empty">
                    {t("这条留痕还没有评论。")}
                  </p>
                ) : (
                  <div className="rf-lb-detail__comment-list">
                    {rootComments.map((comment) => renderComment(comment))}
                  </div>
                )}

                <div className="rf-lb-detail__reply" ref={replyBoxRef}>
                  {replyTo && (
                    <div className="rf-lb-detail__reply-target">
                      <span>
                        {t("回复")} <strong>@{replyTo.authorName}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setReplyTo(null)}
                        aria-label={t("取消回复")}
                      >
                        <Icon name="close" size={12} />
                      </button>
                    </div>
                  )}
                  <div className="rf-lb-detail__reply-row">
                    <input
                      ref={replyInputRef}
                      value={replyText}
                      onChange={(event) => setReplyText(event.target.value)}
                      maxLength={80}
                      placeholder={
                        replyTo
                          ? `${t("回复")} ${replyTo.authorName}`
                          : t("写一条评论或回复")
                      }
                      aria-label={t("评论内容")}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                          event.preventDefault();
                          void sendReply();
                        }
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => void sendReply()}
                      disabled={replyPosting || !replyText.trim()}
                    >
                      {replyPosting ? t("发送中…") : t("发送")}
                    </button>
                  </div>
                </div>
              </section>

              <p className="rf-lb-detail__cloud">
                <Icon name="globe" size={12} />
                {t("榜单数据保存在云端")}
              </p>
            </div>
          </div>,
          document.body,
        )}

      {notice &&
        createPortal(
          <button
            type="button"
            className="rf-leaderboard__notice"
            onClick={() => setNotice(null)}
            role="status"
          >
            {notice}
          </button>,
          document.body,
        )}
    </div>
  );
}
