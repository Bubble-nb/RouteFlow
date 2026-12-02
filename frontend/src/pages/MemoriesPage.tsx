import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Icon } from "../components/Icon";
import type {
  MemoryCollection,
  Moment,
  MomentMedia,
} from "../database/types";
import { MemoryMap } from "../features/memories/components/MemoryMap";
import { MomentComposer } from "../features/moments/components/MomentComposer";
import { memoryCollectionRepository } from "../features/memories/repositories/memoryCollectionRepository";
import { MomentDetailSheet } from "../features/moments/components/MomentDetailSheet";
import { MomentImage } from "../features/moments/components/MomentImage";
import { momentService } from "../features/moments/services/momentService";
import { useConfirm } from "../features/dialogs/ConfirmDialog";
import { useT } from "../lib/i18n";
import { storage } from "../services/storage";
import type { Trip } from "../types/trip";

type MemoryView = "timeline" | "photos" | "collections";

function localDateKey(iso: string): string {
  return new Date(iso).toLocaleDateString("zh-CN");
}

function memoryDayLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const key = localDateKey(iso);
  if (key === localDateKey(new Date().toISOString())) return "今天";
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  if (key === localDateKey(yesterday.toISOString())) return "昨天";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(date);
}

function timeLabel(iso: string): string {
  return new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

interface PhotoItem {
  media: MomentMedia;
  moment: Moment;
}

export default function MemoriesPage() {
  const navigate = useNavigate();
  const t = useT();
  const askConfirm = useConfirm();
  const [moments, setMoments] = useState<Moment[]>([]);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [collections, setCollections] = useState<MemoryCollection[]>([]);
  const [photos, setPhotos] = useState<PhotoItem[]>([]);
  const [view, setView] = useState<MemoryView>("timeline");
  const [query, setQuery] = useState("");
  const [tripFilter, setTripFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<Moment | null>(null);
  const [activeCollection, setActiveCollection] = useState<MemoryCollection | null>(
    null,
  );
  const [collectionMoments, setCollectionMoments] = useState<Moment[]>([]);
  const [creatingCollection, setCreatingCollection] = useState(false);
  const [collectionTitle, setCollectionTitle] = useState("");
  const [pickingMoments, setPickingMoments] = useState(false);
  const [selectedMomentIds, setSelectedMomentIds] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [composerOpen, setComposerOpen] = useState(false);
  const [composerKey, setComposerKey] = useState(0);
  const [editingMoment, setEditingMoment] = useState<Moment | null>(null);
  const [collectionCovers, setCollectionCovers] = useState<Record<string, string | null>>({});
  const [renamingCollection, setRenamingCollection] = useState(false);
  const [collectionNameDraft, setCollectionNameDraft] = useState("");
  const [pickingCover, setPickingCover] = useState(false);

  const load = async () => {
    const [momentList, tripList, collectionList] = await Promise.all([
      momentService.listRecent(10000),
      storage.listTrips(),
      memoryCollectionRepository.list(),
    ]);
    setMoments(momentList.filter((moment) => moment.status === "saved"));
    setTrips(tripList);
    setCollections(collectionList);
    setLoading(false);
  };

  useEffect(() => {
    void load().catch((caught) => {
      setError(caught instanceof Error ? caught.message : "读取旅行回忆失败");
      setLoading(false);
    });
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all(
      moments.map(async (moment) => {
        const media = await momentService.getMediaList(moment.id);
        return media.map((item) => ({ media: item, moment }));
      }),
    )
      .then((groups) => {
        if (!active) return;
        setPhotos(groups.flat());
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [moments]);

  useEffect(() => {
    let active = true;
    Promise.all(
      collections.map(async (collection) => {
        const members = await memoryCollectionRepository.listMoments(collection.id);
        const firstMedia =
          collection.coverMediaId ??
          members.find((moment) => moment.mediaIds.length > 0)?.mediaIds[0] ??
          null;
        return [collection.id, firstMedia] as const;
      }),
    )
      .then((entries) => {
        if (active) setCollectionCovers(Object.fromEntries(entries));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [collections, photos]);

  const filteredMoments = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return moments.filter((moment) => {
      if (tripFilter && moment.tripId !== tripFilter) return false;
      if (!needle) return true;
      return (
        moment.text?.toLowerCase().includes(needle) ||
        moment.location?.placeName?.toLowerCase().includes(needle)
      );
    });
  }, [moments, query, tripFilter]);

  const filteredPhotos = useMemo(
    () =>
      photos.filter((item) =>
        filteredMoments.some((moment) => moment.id === item.moment.id),
      ),
    [photos, filteredMoments],
  );

  const stats = useMemo(() => {
    const dates = new Set(filteredMoments.map((moment) => localDateKey(moment.occurredAt)));
    const places = new Set(
      filteredMoments
        .map((moment) =>
          moment.location
            ? `${moment.location.longitude.toFixed(4)},${moment.location.latitude.toFixed(4)}`
            : null,
        )
        .filter(Boolean),
    );
    return {
      moments: filteredMoments.length,
      photos: filteredPhotos.length,
      days: dates.size,
      places: places.size,
    };
  }, [filteredMoments, filteredPhotos]);

  const groups = useMemo(() => {
    const map = new Map<string, Moment[]>();
    for (const moment of filteredMoments) {
      const key = localDateKey(moment.occurredAt);
      const list = map.get(key) ?? [];
      list.push(moment);
      map.set(key, list);
    }
    return Array.from(map.entries());
  }, [filteredMoments]);

  const openCollection = async (collection: MemoryCollection) => {
    setActiveCollection(collection);
    setCollectionNameDraft(collection.title);
    setRenamingCollection(false);
    setPickingCover(false);
    setCollectionMoments(await memoryCollectionRepository.listMoments(collection.id));
  };

  const saveCollectionName = async () => {
    if (!activeCollection || !collectionNameDraft.trim()) return;
    const updated = await memoryCollectionRepository.update(activeCollection.id, {
      title: collectionNameDraft,
    });
    setActiveCollection(updated);
    setRenamingCollection(false);
    await load();
  };

  const deleteCollection = async () => {
    if (!activeCollection) return;
    if (
      !(await askConfirm({
        title: "删除这个回忆合集？",
        message: "合集会被删除，里面的 Moment、照片和轨迹都会保留。",
        confirmLabel: "删除",
        destructive: true,
      }))
    ) {
      return;
    }
    await memoryCollectionRepository.delete(activeCollection.id);
    setActiveCollection(null);
    await load();
  };

  const setCollectionCover = async (momentId: string) => {
    if (!activeCollection) return;
    const moment = collectionMoments.find((item) => item.id === momentId);
    const mediaId = moment?.mediaIds[0];
    if (!mediaId) {
      setError("这条记录没有照片，不能作为封面。");
      return;
    }
    const updated = await memoryCollectionRepository.update(activeCollection.id, {
      coverType: "moment-media",
      coverMediaId: mediaId,
    });
    setActiveCollection(updated);
    setPickingCover(false);
    await load();
  };

  const createCollection = async () => {
    if (!collectionTitle.trim()) return;
    const collection = await memoryCollectionRepository.create({
      title: collectionTitle,
    });
    setCollections((current) => [collection, ...current]);
    setCollectionTitle("");
    setCreatingCollection(false);
    setView("collections");
  };

  const addSelectedToCollection = async () => {
    if (!activeCollection) return;
    for (const momentId of selectedMomentIds) {
      await memoryCollectionRepository.addMoment(activeCollection.id, momentId);
    }
    setSelectedMomentIds(new Set());
    setPickingMoments(false);
    await openCollection(activeCollection);
    await load();
  };

  const collectionCover = (collection: MemoryCollection): string | null =>
    collection.coverMediaId ?? collectionCovers[collection.id] ?? null;

  if (activeCollection) {
    return (
      <div className="rf-app rf-memories">
        <header className="rf-memories__head">
          <button
            type="button"
            className="rf-icon-btn rf-glass"
            onClick={() => {
              setActiveCollection(null);
              setPickingMoments(false);
            }}
            aria-label={t("返回")}
          >
            <Icon name="chevronLeft" size={20} />
          </button>
          <div>
            {renamingCollection ? (
              <div className="rf-collection-rename">
                <input
                  value={collectionNameDraft}
                  onChange={(event) => setCollectionNameDraft(event.target.value)}
                  maxLength={60}
                  autoFocus
                />
                <button type="button" onClick={() => void saveCollectionName()}>
                  保存
                </button>
                <button type="button" onClick={() => setRenamingCollection(false)}>
                  取消
                </button>
              </div>
            ) : (
              <h1>{activeCollection.title}</h1>
            )}
            <p>{collectionMoments.length} 条记录</p>
          </div>
          <button
            type="button"
            className="rf-icon-btn rf-glass"
            onClick={() => setPickingMoments(true)}
            aria-label={t("添加记录")}
          >
            <Icon name="plus" size={20} />
          </button>
        </header>

        <div className="rf-collection-actions">
          <button type="button" onClick={() => setRenamingCollection(true)}>
            重命名
          </button>
          <button type="button" onClick={() => setPickingCover((value) => !value)}>
            设置封面
          </button>
          <button type="button" className="is-danger" onClick={() => void deleteCollection()}>
            删除合集
          </button>
        </div>
        {pickingCover && (
          <p className="rf-collection-cover-hint">选择一条带照片的记录作为封面。</p>
        )}

        {collectionMoments.length === 0 ? (
          <div className="rf-memories__empty">
            <p>这个合集还没有记录。</p>
            <button type="button" onClick={() => setPickingMoments(true)}>
              添加记录
            </button>
          </div>
        ) : (
          <div className="rf-memories__collection-list">
            {collectionMoments.map((moment) => (
              <button
                type="button"
                key={moment.id}
                className="rf-memory-row"
                onClick={() => setDetail(moment)}
              >
                {moment.mediaIds[0] && (
                  <MomentImage mediaId={moment.mediaIds[0]} alt="" />
                )}
                <span>
                  <strong>{moment.text || t("照片记录")}</strong>
                  <em>{timeLabel(moment.occurredAt)}</em>
                </span>
                {pickingCover && moment.mediaIds[0] && (
                  <button
                    type="button"
                    className="rf-collection-cover-pick"
                    onClick={(event) => {
                      event.stopPropagation();
                      void setCollectionCover(moment.id);
                    }}
                  >
                    设为封面
                  </button>
                )}
              </button>
            ))}
          </div>
        )}

        {pickingMoments && (
          <div className="rf-memories__picker">
            <div className="rf-memories__picker-head">
              <strong>选择记录</strong>
              <button type="button" onClick={() => setPickingMoments(false)}>
                取消
              </button>
            </div>
            <div className="rf-memories__picker-list">
              {moments.map((moment) => {
                const checked = selectedMomentIds.has(moment.id);
                const already = collectionMoments.some((item) => item.id === moment.id);
                return (
                  <label key={moment.id} className={already ? "is-added" : ""}>
                    <input
                      type="checkbox"
                      checked={checked || already}
                      disabled={already}
                      onChange={(event) => {
                        setSelectedMomentIds((current) => {
                          const next = new Set(current);
                          if (event.target.checked) next.add(moment.id);
                          else next.delete(moment.id);
                          return next;
                        });
                      }}
                    />
                    <span>{moment.text || timeLabel(moment.occurredAt)}</span>
                  </label>
                );
              })}
            </div>
            <button
              type="button"
              className="rf-memories__primary"
              disabled={selectedMomentIds.size === 0}
              onClick={() => void addSelectedToCollection()}
            >
              加入合集
            </button>
          </div>
        )}

        <MomentComposer
          key={composerKey}
          open={composerOpen}
          trips={trips}
          initialMoment={editingMoment}
          onClose={() => {
            setComposerOpen(false);
            setEditingMoment(null);
          }}
          onSaved={() => {
            void load();
            if (activeCollection) void openCollection(activeCollection);
          }}
        />
        <MomentDetailSheet
          moment={detail}
          trips={trips}
          onClose={() => setDetail(null)}
          onEdit={(moment) => {
            setDetail(null);
            setEditingMoment(moment);
            setComposerKey((value) => value + 1);
            setComposerOpen(true);
          }}
          onDeleted={() => {
            setDetail(null);
            if (activeCollection) void openCollection(activeCollection);
            void load();
          }}
        />
      </div>
    );
  }

  return (
    <div className="rf-app rf-memories">
      <header className="rf-memories__head">
        <button
          type="button"
          className="rf-icon-btn rf-glass"
          onClick={() => navigate(-1)}
          aria-label={t("返回")}
        >
          <Icon name="chevronLeft" size={20} />
        </button>
        <div>
          <h1>{t("旅行回忆")}</h1>
          <p>私人保存在本机</p>
        </div>
        <button
          type="button"
          className="rf-icon-btn rf-glass"
          onClick={() => navigate("/collections")}
          aria-label={t("收藏夹")}
        >
          <Icon name="folder" size={20} />
        </button>
        <button
          type="button"
          className="rf-icon-btn rf-glass"
          onClick={() => navigate("/journey", { state: { from: window.location.pathname + window.location.search } })}
          aria-label={t("开始循游")}
        >
          <Icon name="navigate" size={20} />
        </button>
      </header>

      <div className="rf-memories__search">
        <Icon name="search" size={17} />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("搜索记录、地点")}
          aria-label={t("搜索回忆")}
        />
        <select
          value={tripFilter}
          onChange={(event) => setTripFilter(event.target.value)}
          aria-label={t("按旅行筛选")}
        >
          <option value="">全部旅行</option>
          {trips.map((trip) => (
            <option key={trip.id} value={trip.id}>
              {trip.title}
            </option>
          ))}
        </select>
      </div>

      <div className="rf-memories__stats">
        <span>
          <strong>{stats.moments}</strong> 条记录
        </span>
        <span>
          <strong>{stats.photos}</strong> 张照片
        </span>
        <span>
          <strong>{stats.days}</strong> 天
        </span>
        <span>
          <strong>{stats.places}</strong> 个地点
        </span>
      </div>

      {filteredMoments.some((moment) => Boolean(moment.location)) && (
        <MemoryMap moments={filteredMoments} onSelect={setDetail} />
      )}

      <div className="rf-memories__views" role="tablist" aria-label={t("回忆视图")}>
        {(
          [
            ["timeline", "时间轴"],
            ["photos", "照片墙"],
            ["collections", "合集"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={view === value}
            className={view === value ? "is-active" : ""}
            onClick={() => setView(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <p className="rf-travel-muted">正在整理旅行回忆…</p>
      ) : error ? (
        <p className="rf-travel-muted">{error}</p>
      ) : view === "timeline" ? (
        <div className="rf-memories__timeline">
          {groups.length > 1 && (
            <div className="rf-memories__dates">
              {groups.map(([key, list]) => (
                <button
                  type="button"
                  key={key}
                  onClick={() => {
                    document
                      .getElementById(`memory-${key}`)
                      ?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                >
                  {memoryDayLabel(list[0]?.occurredAt ?? "")}
                </button>
              ))}
            </div>
          )}
          {groups.length === 0 ? (
            <div className="rf-memories__empty">
              <p>还没有旅行回忆，先在记录页留下照片或一句话。</p>
              <button type="button" onClick={() => navigate("/records")}>
                去记录
              </button>
            </div>
          ) : (
            groups.map(([key, list]) => (
              <section key={key} id={`memory-${key}`}>
                <h2>{memoryDayLabel(list[0]?.occurredAt ?? "")}</h2>
                {list.map((moment) => (
                  <button
                    type="button"
                    key={moment.id}
                    className="rf-memory-row"
                    onClick={() => setDetail(moment)}
                  >
                    {moment.mediaIds[0] && (
                      <MomentImage mediaId={moment.mediaIds[0]} alt="" />
                    )}
                    <span>
                      <strong>{moment.text || t("照片记录")}</strong>
                      <em>{timeLabel(moment.occurredAt)}</em>
                    </span>
                  </button>
                ))}
              </section>
            ))
          )}
        </div>
      ) : view === "photos" ? (
        <div className="rf-memories__photos">
          {filteredPhotos.length > 0 &&
            filteredPhotos.map((item) => (
              <button
                type="button"
                key={item.media.id}
                onClick={() => setDetail(item.moment)}
                aria-label={timeLabel(item.moment.occurredAt)}
              >
                <MomentImage mediaId={item.media.id} alt="" />
              </button>
            ))}
        </div>
      ) : (
        <div className="rf-memories__collections">
          <div className="rf-memories__collection-tools">
            {creatingCollection ? (
              <div className="rf-memories__create">
                <input
                  value={collectionTitle}
                  onChange={(event) => setCollectionTitle(event.target.value)}
                  placeholder="合集名称"
                  maxLength={60}
                  autoFocus
                />
                <button type="button" onClick={() => void createCollection()}>
                  保存
                </button>
                <button type="button" onClick={() => setCreatingCollection(false)}>
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="rf-memories__primary"
                onClick={() => setCreatingCollection(true)}
              >
                <Icon name="plus" size={16} />
                新建回忆合集
              </button>
            )}
          </div>
          {collections.length > 0 && (
            <div className="rf-memories__collection-grid">
              {collections.map((collection) => {
                const cover = collectionCover(collection);
                return (
                  <button
                    type="button"
                    key={collection.id}
                    className="rf-memory-collection"
                    onClick={() => void openCollection(collection)}
                  >
                    <span className="rf-memory-collection__cover">
                      {cover ? <MomentImage mediaId={cover} alt="" /> : <Icon name="route" size={24} />}
                    </span>
                    <strong>{collection.title}</strong>
                    <em>
                      {collection.description ||
                        (collection.coverType === "automatic" ? "自动封面" : "回忆合集")}
                    </em>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      <MomentComposer
        key={composerKey}
        open={composerOpen}
        trips={trips}
        initialMoment={editingMoment}
        onClose={() => {
          setComposerOpen(false);
          setEditingMoment(null);
        }}
        onSaved={() => void load()}
      />
      <MomentDetailSheet
        moment={detail}
        trips={trips}
        onClose={() => setDetail(null)}
        onEdit={(moment) => {
          setDetail(null);
          setEditingMoment(moment);
          setComposerKey((value) => value + 1);
          setComposerOpen(true);
        }}
        onDeleted={() => {
          setDetail(null);
          void load();
        }}
      />
    </div>
  );
}
