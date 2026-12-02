import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Icon } from "../components/Icon";
import { getDatabase } from "../database/database";
import type {
  Folder,
  FolderType,
  Journey,
  Moment,
} from "../database/types";
import { FolderPickerSheet } from "../features/collections/components/FolderPickerSheet";
import { folderRepository } from "../features/collections/repositories/folderRepository";
import { MemoryMap } from "../features/memories/components/MemoryMap";
import { MomentDetailSheet } from "../features/moments/components/MomentDetailSheet";
import { useConfirm } from "../features/dialogs/ConfirmDialog";
import { useT } from "../lib/i18n";

function dateLabel(iso: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

function localDayKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "unknown";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dayHeading(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "日期未知";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(date);
}

export default function CollectionsPage() {
  const navigate = useNavigate();
  const t = useT();
  const askConfirm = useConfirm();
  const [type, setType] = useState<FolderType>("PLACE_COLLECTION");
  const [folders, setFolders] = useState<Record<FolderType, Folder[]>>({
    PLACE_COLLECTION: [],
    JOURNEY_COLLECTION: [],
  });
  const [moments, setMoments] = useState<Moment[]>([]);
  const [journeys, setJourneys] = useState<Journey[]>([]);
  const [activeFolder, setActiveFolder] = useState<Folder | null>(null);
  const [creating, setCreating] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"list" | "map" | "timeline">("list");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [batchPickerOpen, setBatchPickerOpen] = useState(false);
  const [detailMoment, setDetailMoment] = useState<Moment | null>(null);
  const [sorting, setSorting] = useState(false);

  const load = async () => {
    const [place, journeyFolders, db] = await Promise.all([
      folderRepository.list("PLACE_COLLECTION"),
      folderRepository.list("JOURNEY_COLLECTION"),
      getDatabase(),
    ]);
    setFolders({
      PLACE_COLLECTION: place,
      JOURNEY_COLLECTION: journeyFolders,
    });
    setMoments(await db.getAll("moments"));
    setJourneys(await db.getAll("journeys"));
    if (activeFolder) {
      const all = [...place, ...journeyFolders];
      const next = all.find((folder) => folder.id === activeFolder.id);
      setActiveFolder(next ?? null);
    }
  };

  useEffect(() => {
    void load().catch((caught) => {
      setError(caught instanceof Error ? caught.message : "读取收藏失败");
    });
  }, []);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const moment of moments) {
      if (moment.folderId) map.set(moment.folderId, (map.get(moment.folderId) ?? 0) + 1);
    }
    for (const journey of journeys) {
      if (journey.folderId && journey.status !== "deleted") {
        map.set(journey.folderId, (map.get(journey.folderId) ?? 0) + 1);
      }
    }
    return map;
  }, [moments, journeys]);

  const visibleFolders = folders[type].filter((folder) =>
    !query.trim() || folder.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()),
  );
  const normalizedQuery = query.trim().toLocaleLowerCase();
  const matchesQuery = (value: string | null | undefined) =>
    !normalizedQuery || (value ?? "").toLocaleLowerCase().includes(normalizedQuery);
  const folderMoments = activeFolder
    ? moments
        .filter(
          (moment) =>
            moment.folderId === activeFolder.id &&
            (matchesQuery(moment.text) || matchesQuery(moment.location?.placeName)),
        )
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt))
    : [];
  const folderJourneys = activeFolder
    ? journeys
        .filter(
          (journey) =>
            journey.folderId === activeFolder.id &&
            journey.status !== "deleted" &&
            matchesQuery(journey.title),
        )
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    : [];
  const timelineGroups = useMemo(() => {
    const groups = new Map<string, Moment[]>();
    for (const moment of folderMoments) {
      const key = localDayKey(moment.occurredAt);
      const list = groups.get(key) ?? [];
      list.push(moment);
      groups.set(key, list);
    }
    return [...groups.entries()].sort((a, b) => b[0].localeCompare(a[0]));
  }, [folderMoments]);

  const createFolder = async () => {
    if (!nameDraft.trim()) return;
    try {
      const folder = await folderRepository.create(type, nameDraft);
      setNameDraft("");
      setCreating(false);
      await load();
      setActiveFolder(folder);
    } catch (caught) {
      setError(
        caught instanceof Error && caught.message === "FOLDER_NAME_DUPLICATE"
          ? "同类型下已有同名文件夹。"
          : "无法创建文件夹。",
      );
    }
  };

  const openFolder = (folder: Folder) => {
    setActiveFolder(folder);
    setQuery("");
    setView("list");
    setSelectedIds(new Set());
    setSorting(false);
  };

  const moveFolder = async (folder: Folder, direction: -1 | 1) => {
    if (folder.isDefault) return;
    const custom = folders[type].filter((item) => !item.isDefault);
    const index = custom.findIndex((item) => item.id === folder.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= custom.length) return;
    [custom[index], custom[target]] = [custom[target], custom[index]];
    setFolders((current) => ({
      ...current,
      [type]: [
        ...current[type].filter((item) => item.isDefault),
        ...custom,
      ],
    }));
    await folderRepository
      .reorder(type, custom.map((item) => item.id))
      .catch(() => setError("排序保存失败。"));
  };

  const closeFolder = () => {
    setActiveFolder(null);
    setQuery("");
    setSelectedIds(new Set());
  };

  const deleteFolder = async () => {
    if (!activeFolder || activeFolder.isDefault) return;
    const count = counts.get(activeFolder.id) ?? 0;
    const targetName =
      activeFolder.type === "PLACE_COLLECTION" ? "默认收藏" : "默认旅程";
    if (
      !(await askConfirm({
        title: "删除这个收藏夹？",
        message: `删除“${activeFolder.name}”？其中的 ${count} 条记录将移至“${targetName}”，照片、记录和轨迹不会被删除。`,
        confirmLabel: "删除",
        destructive: true,
      }))
    ) {
      return;
    }
    try {
      await folderRepository.deleteAndMoveToDefault(activeFolder.id);
      closeFolder();
      await load();
    } catch {
      setError("删除文件夹失败，已有数据未改动。");
    }
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const applyBatchMove = async (target: Folder) => {
    if (!activeFolder || selectedIds.size === 0) return;
    const ids = [...selectedIds];
    try {
      if (activeFolder.type === "PLACE_COLLECTION") {
        await folderRepository.moveMoments(ids, target.id);
      } else {
        await folderRepository.moveJourneys(ids, target.id);
      }
      setSelectedIds(new Set());
      setBatchPickerOpen(false);
      await load();
    } catch {
      setError("移动失败，记录仍保留在原文件夹。");
    }
  };

  const renameFolder = async () => {
    if (!activeFolder || !nameDraft.trim()) return;
    try {
      const updated = await folderRepository.rename(activeFolder.id, nameDraft);
      setRenaming(false);
      setActiveFolder(updated);
      await load();
    } catch {
      setError("重命名失败。");
    }
  };

  if (activeFolder) {
    const sameTypeFolders = folders[activeFolder.type];
    return (
      <div className="rf-app rf-collections">
        <header className="rf-collections__head">
          <button type="button" className="rf-icon-btn rf-glass" onClick={closeFolder} aria-label={t("返回")}>
            <Icon name="chevronLeft" size={20} />
          </button>
          <div>
            {renaming ? (
              <div className="rf-collections__rename">
                <input value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} autoFocus />
                <button type="button" onClick={() => void renameFolder()}>保存</button>
                <button type="button" onClick={() => setRenaming(false)}>取消</button>
              </div>
            ) : (
              <h1>{activeFolder.name}</h1>
            )}
            <p>{activeFolder.type === "PLACE_COLLECTION" ? "地点收藏" : "旅程收藏录"}</p>
          </div>
          <span className="rf-collections__head-spacer" />
        </header>

        <div className="rf-collections__actions">
          {!activeFolder.isDefault && (
            <>
              <button type="button" onClick={() => { setNameDraft(activeFolder.name); setRenaming(true); }}>
                重命名
              </button>
              <button type="button" className="is-danger" onClick={() => void deleteFolder()}>
                删除文件夹
              </button>
            </>
          )}
          {activeFolder.isDefault && <span>系统默认文件夹，不可删除</span>}
        </div>

        <div className="rf-collections__search">
          <Icon name="search" size={17} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={activeFolder.type === "PLACE_COLLECTION" ? "搜索记录或地点" : "搜索旅程名称"}
            aria-label="搜索收藏"
          />
        </div>

        {activeFolder.type === "PLACE_COLLECTION" && (
          <div className="rf-collections__view-toggle" role="tablist" aria-label="收藏视图">
            {([
              ["list", "列表"],
              ["timeline", "时间轴"],
              ["map", "地图"],
            ] as const).map(([value, label]) => (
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
        )}

        {activeFolder.type === "PLACE_COLLECTION" ? (
          folderMoments.length === 0 ? (
            <p className="rf-collections__empty">
              {normalizedQuery ? "没有匹配的记录。" : "这个文件夹还没有地点记录。"}
            </p>
          ) : view === "map" ? (
            <div className="rf-collections__map">
              <MemoryMap moments={folderMoments} onSelect={setDetailMoment} />
            </div>
          ) : view === "timeline" ? (
            <div className="rf-collections__timeline">
              {timelineGroups.map(([key, list]) => (
                <section key={key}>
                  <h2>{dayHeading(list[0].occurredAt)}</h2>
                  {list.map((moment) => (
                    <button type="button" key={moment.id} onClick={() => setDetailMoment(moment)}>
                      <span>{new Intl.DateTimeFormat("zh-CN", { hour: "2-digit", minute: "2-digit" }).format(new Date(moment.occurredAt))}</span>
                      <strong>{moment.text || "照片记录"}</strong>
                      {moment.location?.placeName && <em>{moment.location.placeName}</em>}
                    </button>
                  ))}
                </section>
              ))}
            </div>
          ) : (
            <div className="rf-collections__list">
              {folderMoments.map((moment) => (
                <div
                  key={moment.id}
                  className={`rf-collections__item ${selectedIds.has(moment.id) ? "is-selected" : ""}`}
                >
                  <button
                    type="button"
                    className={`rf-collections__check ${selectedIds.has(moment.id) ? "is-on" : ""}`}
                    aria-label={selectedIds.has(moment.id) ? "取消选择" : "选择记录"}
                    aria-pressed={selectedIds.has(moment.id)}
                    onClick={() => toggleSelected(moment.id)}
                  >
                    {selectedIds.has(moment.id) && <Icon name="check" size={13} />}
                  </button>
                  <button type="button" className="rf-collections__item-main" onClick={() => setDetailMoment(moment)}>
                    <strong>{moment.text || "照片记录"}</strong>
                    <span>
                      {dateLabel(moment.occurredAt)}
                      {moment.location?.placeName ? ` · ${moment.location.placeName}` : ""}
                    </span>
                  </button>
                  <select
                    aria-label="移动到文件夹"
                    value={moment.folderId ?? activeFolder.id}
                    onChange={(event) => {
                      void folderRepository
                        .moveMoments([moment.id], event.target.value)
                        .then(load)
                        .catch(() => setError("移动失败。"));
                    }}
                  >
                    {sameTypeFolders.map((folder) => (
                      <option key={folder.id} value={folder.id}>{folder.name}</option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          )
        ) : folderJourneys.length === 0 ? (
          <p className="rf-collections__empty">
            {normalizedQuery ? "没有匹配的旅程。" : "这个文件夹还没有已结束的旅程。"}
          </p>
        ) : (
          <div className="rf-collections__list">
            {folderJourneys.map((journey) => (
              <div
                key={journey.id}
                className={`rf-collections__item ${selectedIds.has(journey.id) ? "is-selected" : ""}`}
              >
                <button
                  type="button"
                  className={`rf-collections__check ${selectedIds.has(journey.id) ? "is-on" : ""}`}
                  aria-label={selectedIds.has(journey.id) ? "取消选择" : "选择旅程"}
                  aria-pressed={selectedIds.has(journey.id)}
                  onClick={() => toggleSelected(journey.id)}
                >
                  {selectedIds.has(journey.id) && <Icon name="check" size={13} />}
                </button>
                <button type="button" className="rf-collections__item-main" onClick={() => navigate("/journey", { state: { from: window.location.pathname + window.location.search } })}>
                  <strong>{journey.title}</strong>
                  <span>
                    {dateLabel(journey.startedAt)}
                    {journey.status === "interrupted" ? " · 曾中断" : ""}
                  </span>
                </button>
                <select
                  aria-label="移动到文件夹"
                  value={journey.folderId}
                  onChange={(event) => {
                    void folderRepository
                      .moveJourneys([journey.id], event.target.value)
                      .then(load)
                      .catch(() => setError("移动失败。"));
                  }}
                >
                  {sameTypeFolders.map((folder) => (
                    <option key={folder.id} value={folder.id}>{folder.name}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        )}
        {error && <p className="rf-collections__error">{error}</p>}

        {selectedIds.size > 0 && (
          <div className="rf-collections__batch" role="toolbar" aria-label="批量操作">
            <span>已选 {selectedIds.size} 条</span>
            <button
              type="button"
              onClick={() => {
                const ids =
                  activeFolder.type === "PLACE_COLLECTION"
                    ? folderMoments.map((moment) => moment.id)
                    : folderJourneys.map((journey) => journey.id);
                setSelectedIds(
                  selectedIds.size === ids.length ? new Set() : new Set(ids),
                );
              }}
            >
              {selectedIds.size ===
              (activeFolder.type === "PLACE_COLLECTION" ? folderMoments.length : folderJourneys.length)
                ? "取消全选"
                : "全选"}
            </button>
            <button type="button" onClick={() => setBatchPickerOpen(true)}>移动到…</button>
          </div>
        )}

        <FolderPickerSheet
          open={batchPickerOpen}
          type={activeFolder.type}
          selectedId={activeFolder.id}
          title="移动收藏"
          onClose={() => setBatchPickerOpen(false)}
          onSelect={(folder) => void applyBatchMove(folder)}
        />
        <MomentDetailSheet
          moment={detailMoment}
          trips={[]}
          onClose={() => setDetailMoment(null)}
          onEdit={() => setDetailMoment(null)}
          onDeleted={() => {
            setDetailMoment(null);
            void load();
          }}
        />
      </div>
    );
  }

  return (
    <div className="rf-app rf-collections">
      <header className="rf-collections__head">
        <button type="button" className="rf-icon-btn rf-glass" onClick={() => navigate(-1)} aria-label={t("返回")}>
          <Icon name="chevronLeft" size={20} />
        </button>
        <div>
          <h1>{t("收藏")}</h1>
          <p>地点与旅程，各自独立归档</p>
        </div>
        <span className="rf-collections__head-spacer" />
      </header>

      <div className="rf-collections__seg" role="tablist" aria-label="收藏类型">
        {([
          ["PLACE_COLLECTION", "地点收藏"],
          ["JOURNEY_COLLECTION", "旅程收藏录"],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={type === value ? "is-active" : ""}
            onClick={() => {
              setType(value);
              setQuery("");
            }}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="rf-collections__search">
        <Icon name="search" size={17} />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="搜索文件夹"
          aria-label="搜索文件夹"
        />
      </div>

      <div className="rf-collections__tools">
        {creating ? (
          <div className="rf-collections__create">
            <input value={nameDraft} onChange={(event) => setNameDraft(event.target.value)} placeholder="文件夹名称" maxLength={60} autoFocus />
            <button type="button" onClick={() => void createFolder()}>保存</button>
            <button type="button" onClick={() => setCreating(false)}>取消</button>
          </div>
        ) : (
          <div className="rf-collections__tool-row">
            <button type="button" className="rf-collections__primary" onClick={() => setCreating(true)}>
              <Icon name="plus" size={16} /> 新建文件夹
            </button>
            {folders[type].filter((folder) => !folder.isDefault).length > 1 && (
              <button
                type="button"
                className={`rf-collections__sort-toggle ${sorting ? "is-active" : ""}`}
                onClick={() => setSorting((value) => !value)}
              >
                {sorting ? "完成排序" : "排序"}
              </button>
            )}
          </div>
        )}
      </div>

      {visibleFolders.length === 0 ? (
        <p className="rf-collections__empty">
          {query.trim() ? "没有匹配的文件夹。" : "还没有文件夹。"}
        </p>
      ) : (
        <div className="rf-collections__grid">
          {visibleFolders.map((folder) => (
            <div className={`rf-collection-folder-wrap ${sorting ? "is-sorting" : ""}`} key={folder.id}>
              <button type="button" className="rf-collection-folder" onClick={() => {
                if (!sorting) openFolder(folder);
              }}>
                <span className="rf-collection-folder__glyph">
                  <Icon name={type === "PLACE_COLLECTION" ? "folder" : "book"} size={19} />
                </span>
                <span>{folder.isDefault ? "系统默认" : "自定义文件夹"}</span>
                <strong>{folder.name}</strong>
                <em>{counts.get(folder.id) ?? 0} 条</em>
              </button>
              {sorting && !folder.isDefault && (
                <div className="rf-collection-folder__sort" aria-label="调整文件夹顺序">
                  <button type="button" onClick={() => void moveFolder(folder, -1)} aria-label="前移">
                    <Icon name="chevronUp" size={16} />
                  </button>
                  <button type="button" onClick={() => void moveFolder(folder, 1)} aria-label="后移">
                    <Icon name="chevronDown" size={16} />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {error && <p className="rf-collections__error">{error}</p>}
    </div>
  );
}
