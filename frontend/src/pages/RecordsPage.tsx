import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { flushSync } from "react-dom";
import { useNavigate, useSearchParams } from "react-router-dom";

import { Icon } from "../components/Icon";
import type {
  Moment,
  MomentMedia,
  MomentMediaBlobRecord,
} from "../database/types";
import {
  MomentComposer,
  type MomentComposerContext,
} from "../features/moments/components/MomentComposer";
import { MomentDetailSheet } from "../features/moments/components/MomentDetailSheet";
import { MomentImage } from "../features/moments/components/MomentImage";
import { momentService } from "../features/moments/services/momentService";
import {
  setMomentVisibility,
  unpublishMoment,
} from "../features/moments/services/publicRecordService";
import { momentRepository } from "../features/moments/repositories/momentRepository";
import { useT } from "../lib/i18n";
import { useSettings } from "../stores/settingsStore";
import { storage } from "../services/storage";
import type { Trip } from "../types/trip";

function localDateKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "unknown";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dayLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  if (localDateKey(iso) === localDateKey(today.toISOString())) return "今天";
  if (localDateKey(iso) === localDateKey(yesterday.toISOString())) return "昨天";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(date);
}

function timeLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

type RecordFilter = "all" | "photo" | "video" | "place";
type RecordLayout = "single" | "double";
const RECORD_LAYOUT_KEY = "routeflow:record-layout";

function initialRecordLayout(): RecordLayout {
  try {
    return localStorage.getItem(RECORD_LAYOUT_KEY) === "single" ? "single" : "double";
  } catch {
    return "double";
  }
}

const RECORD_HERO_IMAGES = [
  "/images/records-hero-1.jpg",
  "/images/records-hero-2.jpg",
  "/images/records-hero-3.jpg",
  "/images/records-hero-4.jpg",
];

const RECORD_FILTERS: { value: RecordFilter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "photo", label: "照片" },
  { value: "video", label: "视频" },
  { value: "place", label: "位置" },
];

export default function RecordsPage() {
  const t = useT();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [moments, setMoments] = useState<Moment[]>([]);
  const [mediaKinds, setMediaKinds] = useState<
    Record<string, { image: boolean; video: boolean }>
  >({});
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerKey, setComposerKey] = useState(0);
  const [composerContext, setComposerContext] = useState<MomentComposerContext>();
  const [editingMoment, setEditingMoment] = useState<Moment | null>(null);
  const [detailMoment, setDetailMoment] = useState<Moment | null>(null);
  const [recordFilter, setRecordFilter] = useState<RecordFilter>("all");
  const [layout, setLayout] = useState<RecordLayout>(initialRecordLayout);
  const [layoutTransition, setLayoutTransition] = useState(false);
  const [visibilityBusyId, setVisibilityBusyId] = useState<string | null>(null);
  const [heroIndex, setHeroIndex] = useState(0);
  const reduceMotion = useSettings((state) => state.reduceMotion);
  const [toast, setToast] = useState<string | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<{
    moment: Moment;
    media: MomentMedia[];
    blobs: MomentMediaBlobRecord[];
  } | null>(null);
  const tripFilter = searchParams.get("tripId");
  const dayFilter = searchParams.get("dayId");
  const stopFilter = searchParams.get("stopId");

  const load = async () => {
    const [momentList, tripList, kinds] = await Promise.all([
      momentService.listRecent(300),
      storage.listTrips(),
      momentRepository.listMediaKinds(),
    ]);
    setMoments(momentList);
    setTrips(tripList);
    setMediaKinds(kinds);
    setLoading(false);
  };

  useEffect(() => {
    void load().catch(() => setLoading(false));
  }, []);

  const heroMediaIds = useMemo(() => {
    const ids = new Set<string>();
    for (const moment of moments) {
      if (moment.status !== "saved") continue;
      for (const mediaId of moment.mediaIds) ids.add(mediaId);
      if (ids.size >= 10) break;
    }
    return [...ids].slice(0, 10);
  }, [moments]);
  const heroCount = heroMediaIds.length + RECORD_HERO_IMAGES.length;

  useEffect(() => {
    setHeroIndex((index) => index % Math.max(1, heroCount));
  }, [heroCount]);

  useEffect(() => {
    if (reduceMotion || heroCount <= 1) return;
    const timer = window.setInterval(() => {
      setHeroIndex((index) => (index + 1) % heroCount);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [reduceMotion, heroCount]);

  useEffect(() => {
    if (layoutTransition) {
      document.documentElement.dataset.recordLayout = "true";
    } else {
      delete document.documentElement.dataset.recordLayout;
    }
    return () => {
      delete document.documentElement.dataset.recordLayout;
    };
  }, [layoutTransition]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2400);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (!undoSnapshot) return;
    const timer = window.setTimeout(() => setUndoSnapshot(null), 6000);
    return () => window.clearTimeout(timer);
  }, [undoSnapshot]);

  const visibleMoments = useMemo(
    () =>
      moments.filter(
        (moment) =>
          (!tripFilter || moment.tripId === tripFilter) &&
          (!dayFilter || moment.dayId === dayFilter) &&
          (!stopFilter || moment.stopId === stopFilter),
      ),
    [moments, tripFilter, dayFilter, stopFilter],
  );
  const drafts = visibleMoments.filter((moment) => moment.status === "draft");
  const savedMoments = visibleMoments.filter((moment) => moment.status === "saved");
  const filteredMoments = useMemo(() => {
    if (recordFilter === "photo") {
      return savedMoments.filter((moment) => mediaKinds[moment.id]?.image);
    }
    if (recordFilter === "place") {
      return savedMoments.filter((moment) => Boolean(moment.location));
    }
    if (recordFilter === "video") {
      return savedMoments.filter((moment) => mediaKinds[moment.id]?.video);
    }
    return savedMoments;
  }, [savedMoments, recordFilter, mediaKinds]);
  const filterIndex = RECORD_FILTERS.findIndex(
    (item) => item.value === recordFilter,
  );
  const filterTrip = trips.find((trip) => trip.id === tripFilter);
  const filterDay = filterTrip?.days.find((day) => day.id === dayFilter);
  const filterStop = filterDay?.stops.find((stop) => stop.id === stopFilter);

  const changeLayout = (next: RecordLayout) => {
    if (next === layout || layoutTransition) return;
    const apply = () => {
      setLayout(next);
      try {
        localStorage.setItem(RECORD_LAYOUT_KEY, next);
      } catch {
        // A private browsing session can refuse storage; the layout still works.
      }
    };
    const doc = document as Document & {
      startViewTransition?: (update: () => void) => { finished: Promise<void> };
    };
    if (reduceMotion || typeof doc.startViewTransition !== "function") {
      apply();
      return;
    }
    // Keep the cards addressable for one paint, then let the browser morph
    // each one into its new column. They overshoot a little before settling.
    document.documentElement.dataset.recordLayout = "true";
    flushSync(() => setLayoutTransition(true));
    try {
      const transition = doc.startViewTransition(() => {
        flushSync(apply);
      });
      void transition.finished.finally(() => {
        delete document.documentElement.dataset.recordLayout;
        setLayoutTransition(false);
      });
    } catch {
      delete document.documentElement.dataset.recordLayout;
      setLayoutTransition(false);
      apply();
    }
  };

  const toggleVisibility = async (moment: Moment) => {
    if (visibilityBusyId) return;
    const makePublic = moment.visibility !== "public";
    setVisibilityBusyId(moment.id);
    try {
      const saved = await setMomentVisibility(moment, makePublic);
      setMoments((current) =>
        current.map((item) =>
          item.id === moment.id
            ? { ...item, visibility: saved.visibility }
            : item,
        ),
      );
      setToast(makePublic ? t("已公开到主页") : t("已设为仅自己可见"));
    } catch (caught) {
      setToast(
        caught instanceof Error
          ? caught.message
          : makePublic
            ? t("公开失败，请稍后再试")
            : t("取消公开失败，请稍后再试"),
      );
    } finally {
      setVisibilityBusyId(null);
    }
  };

  const openComposer = (
    moment?: Moment | null,
    context?: MomentComposerContext,
  ) => {
    setEditingMoment(moment ?? null);
    setComposerContext(context);
    setComposerKey((value) => value + 1);
    setComposerOpen(true);
  };

  // The centre camera in the tab bar is the Records shortcut, but once this
  // page is already active it should behave like "new Moment" instead of a
  // dead tap. TabBar emits this event only while /records is active.
  useEffect(() => {
    const openMoment = () => {
      setEditingMoment(null);
      setComposerContext(undefined);
      setComposerKey((value) => value + 1);
      setComposerOpen(true);
    };
    window.addEventListener("routeflow:record-moment", openMoment);
    return () => window.removeEventListener("routeflow:record-moment", openMoment);
  }, []);

  const associationLabel = (moment: Moment): string | null => {
    const trip = trips.find((item) => item.id === moment.tripId);
    if (!trip) return null;
    const day = trip.days.find((item) => item.id === moment.dayId);
    const stop = day?.stops.find((item) => item.id === moment.stopId);
    return [trip.title, day ? `Day ${day.dayNumber}` : "", stop?.name ?? ""]
      .filter(Boolean)
      .join(" · ");
  };

  const renderRecordCard = (moment: Moment) => {
    const association = associationLabel(moment);
    const hasMedia = moment.mediaIds.length > 0;
    return (
      <article
        className={`rf-moment-card rf-record-card ${
          hasMedia ? "has-media" : "is-text"
        }`}
        key={moment.id}
        role="button"
        tabIndex={0}
        style={
          layoutTransition
            ? ({
                viewTransitionName: `record-${moment.id.replace(
                  /[^A-Za-z0-9_-]/g,
                  "-",
                )}`,
              } as CSSProperties)
            : undefined
        }
        onClick={() => setDetailMoment(moment)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            setDetailMoment(moment);
          }
        }}
      >
        {hasMedia && (
          <div className="rf-record-card__media">
            <MomentImage mediaId={moment.mediaIds[0]} alt="" />
            {moment.mediaIds.length > 1 && (
              <span className="rf-record-card__count">
                +{moment.mediaIds.length - 1}
              </span>
            )}
          </div>
        )}
        <div className="rf-record-card__body">
          <div className="rf-record-card__meta">
            <time>
              {dayLabel(moment.occurredAt)} · {timeLabel(moment.occurredAt)}
            </time>
            {moment.location && (
              <span className="rf-record-card__place">
                <Icon name="location" size={13} />
                {moment.location.placeName ||
                  moment.location.address ||
                  t("已记录位置")}
              </span>
            )}
            <button
              type="button"
              className={`rf-record-card__visibility ${
                moment.visibility === "public" ? "is-public" : ""
              }`}
              onClick={(event) => {
                event.stopPropagation();
                void toggleVisibility(moment);
              }}
              onKeyDown={(event) => event.stopPropagation()}
              disabled={visibilityBusyId === moment.id}
              aria-label={
                moment.visibility === "public"
                  ? t("设为仅自己可见")
                  : t("公开到主页")
              }
            >
              <Icon
                name={
                  moment.visibility === "public" ? "globe" : "eyeOff"
                }
                size={12}
              />
              {visibilityBusyId === moment.id
                ? t("保存中…")
                : moment.visibility === "public"
                  ? t("公开")
                  : t("私密")}
            </button>
          </div>
          {moment.text && <p>{moment.text}</p>}
          {association && (
            <span className="rf-record-card__association">
              {association}
            </span>
          )}
          <Icon
            name="chevronRight"
            size={17}
            className="rf-record-card__chevron"
          />
        </div>
      </article>
    );
  };

  return (
    <div className="rf-app rf-travel-app rf-records-app">
      <div className="rf-records rf-records-v2">
        <section className="rf-records-hero">
          <div className="rf-records-hero__carousel" aria-hidden="true">
            {heroMediaIds.map((mediaId, index) => (
              <MomentImage
                key={`moment-${mediaId}`}
                mediaId={mediaId}
                variant="thumbnail"
                className={`rf-records-hero__image ${
                  index === heroIndex ? "is-active" : ""
                }`}
              />
            ))}
            {RECORD_HERO_IMAGES.map((source, baseIndex) => {
              const index = heroMediaIds.length + baseIndex;
              return (
                <img
                  key={source}
                  className={`rf-records-hero__image ${
                    index === heroIndex ? "is-active" : ""
                  }`}
                  src={source}
                  alt=""
                  loading="eager"
                  decoding="async"
                />
              );
            })}
          </div>
          <div className="rf-records-hero__shade" aria-hidden="true" />
          <header className="rf-records-hero__head">
            <h1>{t("记录")}</h1>
            <div className="rf-records__head-actions">
              <button
                type="button"
                className="rf-travel-round rf-record-action rf-record-action--glass"
                onClick={() => navigate("/journals")}
                aria-label={t("旅行日志")}
              >
                <Icon name="book" size={19} />
              </button>
              <button
                type="button"
                className="rf-travel-round rf-record-action rf-record-action--glass"
                onClick={() => navigate("/memories")}
                aria-label={t("旅行回忆")}
              >
                <Icon name="route" size={19} />
              </button>
              <button
                type="button"
                className="rf-travel-round rf-record-action rf-record-action--add"
                onClick={() => openComposer()}
                aria-label={t("记录 Moment")}
              >
                <Icon name="plus" size={22} />
              </button>
            </div>
          </header>

          <div
            className="rf-record-filters"
            style={{ "--rf-filter-index": filterIndex } as CSSProperties}
            role="tablist"
            aria-label={t("记录分类")}
          >
            <span className="rf-record-filters__thumb" aria-hidden="true" />
            {RECORD_FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={recordFilter === item.value}
                className={recordFilter === item.value ? "is-active" : ""}
                onClick={() => setRecordFilter(item.value)}
              >
                {t(item.label)}
              </button>
            ))}
          </div>
        </section>

        <main className="rf-records-content">
          {(tripFilter || dayFilter || stopFilter) && (
            <div className="rf-moment-filter">
              <span>
                {filterTrip ? filterTrip.title : t("当前筛选")}
                {filterDay ? ` · Day ${filterDay.dayNumber}` : ""}
                {filterStop ? ` · ${filterStop.name}` : ""}
              </span>
              <button
                type="button"
                onClick={() => {
                  const next = new URLSearchParams(searchParams);
                  next.delete("tripId");
                  next.delete("dayId");
                  next.delete("stopId");
                  setSearchParams(next, { replace: true });
                }}
              >
                {t("查看全部")}
              </button>
            </div>
          )}

          {loading ? (
            <p className="rf-travel-muted">{t("正在读取记录…")}</p>
          ) : visibleMoments.length === 0 ? (
            <section className="rf-records-empty">
              <span className="rf-records-empty__icon">
                <Icon name="camera" size={28} />
              </span>
              <h2>{t("记录第一段旅行")}</h2>
              <p
                className="rf-records-empty__hand"
                aria-label={t("一张照片、一句话，都会成为以后回来的路。")}
              >
                {Array.from(t("一张照片、一句话，都会成为以后回来的路。")).map(
                  (character, index) => (
                    <span
                      key={`${character}-${index}`}
                      className="rf-handwriting-char"
                      style={{ animationDelay: `${index * 62}ms` }}
                      aria-hidden="true"
                    >
                      {character}
                    </span>
                  ),
                )}
              </p>
            </section>
          ) : filteredMoments.length === 0 &&
            !(recordFilter === "all" && drafts.length > 0) ? (
            <p className="rf-record-filter-empty">{t("这个分类还没有记录。")}</p>
          ) : (
            <>
              <div className="rf-record-toolbar">
                {recordFilter === "all" && drafts.length > 0 ? (
                  <section className="rf-moment-drafts" aria-label={t("未完成记录")}>
                    {drafts.map((moment) => (
                      <button
                        key={moment.id}
                        type="button"
                        className="rf-moment-draft-card rf-record-draft"
                        onClick={() => openComposer(moment)}
                      >
                        <span>{t("草稿")}</span>
                        <strong>{moment.text || t("继续添加照片或文字")}</strong>
                        <Icon name="chevronRight" size={16} />
                      </button>
                    ))}
                  </section>
                ) : (
                  <span className="rf-record-toolbar__spacer" aria-hidden="true" />
                )}
                <div
                  className="rf-record-layout liquid-glass-light"
                  style={{ "--rf-layout-index": layout === "single" ? 0 : 1 } as CSSProperties}
                  role="group"
                  aria-label={t("记录排列")}
                >
                  <span className="rf-record-layout__trail" aria-hidden="true" />
                  <span className="rf-record-layout__thumb" aria-hidden="true" />
                  <button
                    type="button"
                    className={layout === "single" ? "is-active" : ""}
                    onClick={() => changeLayout("single")}
                    aria-pressed={layout === "single"}
                    aria-label={t("单列")}
                  >
                    <Icon name="list" size={16} />
                  </button>
                  <button
                    type="button"
                    className={layout === "double" ? "is-active" : ""}
                    onClick={() => changeLayout("double")}
                    aria-pressed={layout === "double"}
                    aria-label={t("双列")}
                  >
                    <Icon name="grid" size={16} />
                  </button>
                </div>
              </div>

              <div className={`rf-record-feed is-${layout}`}>
                {layout === "double" ? (
                  <>
                    <div className="rf-record-column">
                      {filteredMoments
                        .filter((_, index) => index % 2 === 0)
                        .map(renderRecordCard)}
                    </div>
                    <div className="rf-record-column">
                      {filteredMoments
                        .filter((_, index) => index % 2 === 1)
                        .map(renderRecordCard)}
                    </div>
                  </>
                ) : (
                  filteredMoments.map(renderRecordCard)
                )}
              </div>
            </>
          )}
        </main>
      </div>

      <MomentComposer
        key={composerKey}
        open={composerOpen}
        trips={trips}
        context={composerContext}
        initialMoment={editingMoment}
        onClose={() => {
          setComposerOpen(false);
          setEditingMoment(null);
        }}
        onSaved={() => {
          setToast(t("已保存到本机"));
          void load();
        }}
      />

      <MomentDetailSheet
        moment={detailMoment}
        trips={trips}
        onClose={() => setDetailMoment(null)}
        onEdit={(moment) => {
          setDetailMoment(null);
          openComposer(moment);
        }}
        onDeleted={(snapshot) => {
          if (snapshot.moment.visibility === "public") {
            void unpublishMoment(snapshot.moment.id).catch(() => undefined);
          }
          setUndoSnapshot({
            ...snapshot,
            moment: { ...snapshot.moment, visibility: "private" },
          });
          void load();
        }}
      />

      {undoSnapshot && (
        <div className="rf-moment-undo" role="status">
          <span>{t("已删除 Moment")}</span>
          <button
            type="button"
            onClick={async () => {
              const snapshot = undoSnapshot;
              setUndoSnapshot(null);
              try {
                await momentRepository.createWithMedia(
                  snapshot.moment,
                  snapshot.media,
                  snapshot.blobs,
                );
                setToast(t("已恢复 Moment"));
                await load();
              } catch {
                setToast(t("恢复失败，请稍后再试"));
              }
            }}
          >
            {t("撤销")}
          </button>
        </div>
      )}

      {toast && <div className="rf-toast">{toast}</div>}
    </div>
  );
}
