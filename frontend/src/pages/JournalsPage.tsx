import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Icon } from "../components/Icon";
import { getDatabase } from "../database/database";
import { useConfirm } from "../features/dialogs/ConfirmDialog";
import { DatePicker } from "../features/dialogs/DatePicker";
import type { Folder, Journey, Moment, TrackPoint } from "../database/types";
import { folderRepository } from "../features/collections/repositories/folderRepository";
import { MomentImage } from "../features/moments/components/MomentImage";
import { journalRepository } from "../features/journals/repositories/journalRepository";
import {
  dayKeyOf,
  formatDateRange,
  resolvedTimeZone,
} from "../features/journals/services/journalDates";
import { computeJournalStats } from "../features/journals/services/journalStats";
import type { JournalStats } from "../features/journals/types";
import { useHardwareBack } from "../lib/useHardwareBack";
import { useT } from "../lib/i18n";

interface JournalListEntry {
  id: string;
  title: string;
  updatedAt: string;
  stats: JournalStats;
}

interface JourneyOption {
  journey: Journey;
  folderName: string;
  momentCount: number;
  distanceMeters: number;
  interrupted: boolean;
}

function distanceOf(points: TrackPoint[]): number {
  const bySegment = new Map<string, TrackPoint[]>();
  for (const point of points) {
    if (point.quality !== "accepted" || !point.display) continue;
    const list = bySegment.get(point.segmentId) ?? [];
    list.push(point);
    bySegment.set(point.segmentId, list);
  }
  let total = 0;
  for (const list of bySegment.values()) {
    list.sort((a, b) => a.seq - b.seq);
    for (let index = 1; index < list.length; index += 1) {
      const previous = list[index - 1].display;
      const current = list[index].display;
      if (!previous || !current) continue;
      const lat1 = (previous.latitude * Math.PI) / 180;
      const lat2 = (current.latitude * Math.PI) / 180;
      const dLat = lat2 - lat1;
      const dLng = ((current.longitude - previous.longitude) * Math.PI) / 180;
      const h =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
      total += 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
    }
  }
  return total;
}

function distanceLabel(meters: number): string {
  if (meters < 1) return "未记录";
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

export default function JournalsPage() {
  const navigate = useNavigate();
  const t = useT();
  const askConfirm = useConfirm();
  const [creating, setCreating] = useState(false);
  const [loading, setLoading] = useState(true);
  const [entries, setEntries] = useState<JournalListEntry[]>([]);
  const [options, setOptions] = useState<JourneyOption[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [savedMoments, setSavedMoments] = useState<Moment[]>([]);
  const [query, setQuery] = useState("");
  const [folderFilter, setFolderFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [selectedJourneys, setSelectedJourneys] = useState<Set<string>>(new Set());
  const [selectedMoments, setSelectedMoments] = useState<Set<string>>(new Set());
  const [showMoments, setShowMoments] = useState(false);
  const [menuJournalId, setMenuJournalId] = useState<string | null>(null);
  const [deletingJournalId, setDeletingJournalId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async (showLoading = true) => {
    if (showLoading) setLoading(true);
    const db = await getDatabase();
    const journals = await journalRepository.list();
    const enriched = await Promise.all(
      journals.map(async (journal) => {
        const bundle = await journalRepository.getBundle(journal.id);
        const stats = bundle
          ? await computeJournalStats(bundle)
          : {
              journeyCount: 0,
              momentCount: 0,
              photoCount: 0,
              dayCount: 0,
              dateFrom: null,
              dateTo: null,
              distanceMeters: 0,
              gapCount: 0,
              photoCoverId: null,
            };
        return {
          id: journal.id,
          title: journal.title,
          updatedAt: journal.updatedAt,
          stats,
        } satisfies JournalListEntry;
      }),
    );
    setEntries(enriched);

    const allJourneys = await db.getAll("journeys");
    const journeyFolders = await folderRepository.list("JOURNEY_COLLECTION");
    setFolders(journeyFolders);
    const linkRows = await db.getAll("journey_moments");
    const momentRows = await db.getAll("moments");
    const saved = momentRows
      .filter((moment) => moment.status === "saved")
      .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt));
    setSavedMoments(saved);
    const journeyOptions: JourneyOption[] = [];
    for (const journey of allJourneys) {
      if (journey.status !== "ended") continue;
      const [points, links] = await Promise.all([
        db.getAllFromIndex("track_points", "by-journeyId", journey.id),
        Promise.resolve(linkRows.filter((link) => link.journeyId === journey.id)),
      ]);
      const validMomentCount = links.filter((link) =>
        saved.some((moment) => moment.id === link.momentId),
      ).length;
      journeyOptions.push({
        journey,
        folderName:
          journeyFolders.find((folder) => folder.id === journey.folderId)?.name ??
          "默认旅程",
        momentCount: validMomentCount,
        distanceMeters: distanceOf(points),
        interrupted: Boolean(journey.endReason && journey.endReason !== "manual"),
      });
    }
    journeyOptions.sort((a, b) => b.journey.startedAt.localeCompare(a.journey.startedAt));
    setOptions(journeyOptions);
    setLoading(false);
  };

  useEffect(() => {
    void load().catch((caught) => {
      setError(caught instanceof Error ? caught.message : "读取旅行日志失败");
      setLoading(false);
    });
  }, []);

  useHardwareBack(true, () => {
    if (menuJournalId) {
      setMenuJournalId(null);
      return;
    }
    if (creating) {
      setCreating(false);
      return;
    }
    navigate("/records", { replace: true });
  }, 10);

  const filteredOptions = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    const timeZone = resolvedTimeZone();
    return options.filter((option) => {
      if (folderFilter && option.journey.folderId !== folderFilter) return false;
      if (
        dateFilter &&
        dayKeyOf(option.journey.startedAt, timeZone) !== dateFilter
      ) {
        return false;
      }
      if (
        normalized &&
        !option.journey.title.toLocaleLowerCase().includes(normalized) &&
        !option.folderName.toLocaleLowerCase().includes(normalized)
      ) {
        return false;
      }
      return true;
    });
  }, [options, query, folderFilter, dateFilter]);

  const filteredMoments = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return savedMoments.slice(0, 60);
    return savedMoments
      .filter(
        (moment) =>
          moment.text?.toLocaleLowerCase().includes(normalized) ||
          moment.location?.placeName?.toLocaleLowerCase().includes(normalized),
      )
      .slice(0, 60);
  }, [savedMoments, query]);

  const create = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const journal = await journalRepository.createDraft({
        journeyIds: [...selectedJourneys],
        manualMomentIds: [...selectedMoments],
      });
      navigate(`/journals/${journal.id}`);
    } catch (caught) {
      const code = caught instanceof Error ? caught.message : "";
      setError(
        code === "JOURNAL_SOURCE_NOT_READY"
          ? "有旅程尚未结束或已经中断，请先在循游页处理。"
          : code === "JOURNAL_EMPTY"
            ? "先选择一段已结束旅程或一条记录。"
            : "生成日志失败，素材没有被修改。",
      );
      setBusy(false);
    }
  };

  const duplicate = async (id: string) => {
    setMenuJournalId(null);
    const copy = await journalRepository.duplicate(id);
    await load();
    navigate(`/journals/${copy.id}`);
  };

  const remove = async (id: string) => {
    setMenuJournalId(null);
    if (
      !(await askConfirm({
        title: "删除这篇旅行日志？",
        message: "旅程、记录和照片都会保留，只删除这篇日志。",
        confirmLabel: "删除",
        destructive: true,
      }))
    ) {
      return;
    }
    setDeletingJournalId(id);
    await new Promise((resolve) => window.setTimeout(resolve, 360));
    try {
      await journalRepository.delete(id);
      setEntries((current) => current.filter((entry) => entry.id !== id));
      await load(false);
    } catch {
      setError("删除旅行日志失败，原日志仍保存在本机。");
    } finally {
      setDeletingJournalId(null);
    }
  };

  if (creating) {
    const selectedCount = selectedJourneys.size + selectedMoments.size;
    return (
      <div className="rf-app rf-journals rf-journals--compose">
        <header className="rf-journals__head">
          <button
            type="button"
            className="rf-icon-btn rf-glass"
            onClick={() => setCreating(false)}
            aria-label={t("返回")}
          >
            <Icon name="chevronLeft" size={20} />
          </button>
          <div>
            <h1>{t("选择素材")}</h1>
            <p>只从真实记录生成，不改写原旅程</p>
          </div>
          <span className="rf-journals__head-spacer" />
        </header>

        <div className="rf-journals__filters">
          <label className="rf-journals__search">
            <Icon name="search" size={17} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索旅程或记录"
            />
          </label>
          <div className="rf-journals__filter-row">
            <select
              value={folderFilter}
              onChange={(event) => setFolderFilter(event.target.value)}
              aria-label="按收藏文件夹筛选"
            >
              <option value="">全部收藏夹</option>
              {folders.map((folder) => (
                <option key={folder.id} value={folder.id}>{folder.name}</option>
              ))}
            </select>
            <DatePicker
              value={dateFilter}
              onChange={setDateFilter}
              allowClear
              placeholder="开始日期"
              ariaLabel="按开始日期筛选"
            />
          </div>
        </div>

        <section className="rf-journals__pick-section">
          <h2>已结束的旅程</h2>
          {filteredOptions.length === 0 ? (
            <p className="rf-journals__empty">还没有可以使用的已结束旅程。</p>
          ) : (
            <div className="rf-journals__option-list">
              {filteredOptions.map(({ journey, ...option }) => {
                const selected = selectedJourneys.has(journey.id);
                return (
                  <button
                    type="button"
                    key={journey.id}
                    className={`rf-journey-option ${selected ? "is-selected" : ""}`}
                    aria-pressed={selected}
                    onClick={() => {
                      setSelectedJourneys((current) => {
                        const next = new Set(current);
                        if (next.has(journey.id)) next.delete(journey.id);
                        else next.add(journey.id);
                        return next;
                      });
                    }}
                  >
                    <span className="rf-journey-option__check">
                      {selected && <Icon name="check" size={13} />}
                    </span>
                    <span className="rf-journey-option__body">
                      <strong>{journey.title}</strong>
                      <small>
                        {new Date(journey.startedAt).toLocaleDateString("zh-CN")}
                        {journey.endedAt
                          ? ` – ${new Date(journey.endedAt).toLocaleDateString("zh-CN")}`
                          : ""}
                        {" · "}
                        {option.folderName}
                      </small>
                      <em>
                        {distanceLabel(option.distanceMeters)} · {option.momentCount} 条记录
                        {option.interrupted ? " · 曾中断" : ""}
                      </em>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="rf-journals__pick-section">
          <button
            type="button"
            className="rf-journals__more-records"
            onClick={() => setShowMoments((value) => !value)}
            aria-expanded={showMoments}
          >
            <Icon name="photo" size={17} />
            补充独立记录
            {selectedMoments.size > 0 ? ` · ${selectedMoments.size}` : ""}
            <Icon name={showMoments ? "chevronUp" : "chevronDown"} size={16} />
          </button>
          {showMoments && (
            <div className="rf-journals__moment-options">
              {filteredMoments.length === 0 ? (
                <p className="rf-journals__empty">没有可补充的记录。</p>
              ) : (
                filteredMoments.map((moment) => {
                  const selected = selectedMoments.has(moment.id);
                  return (
                    <button
                      type="button"
                      key={moment.id}
                      className={`rf-journal-moment-option ${selected ? "is-selected" : ""}`}
                      onClick={() =>
                        setSelectedMoments((current) => {
                          const next = new Set(current);
                          if (next.has(moment.id)) next.delete(moment.id);
                          else next.add(moment.id);
                          return next;
                        })
                      }
                    >
                      <span>
                        {moment.mediaIds[0] ? (
                          <MomentImage mediaId={moment.mediaIds[0]} className="rf-journal-moment-option__image" />
                        ) : (
                          <span className="rf-journal-moment-option__text-icon">
                            <Icon name="pen" size={15} />
                          </span>
                        )}
                      </span>
                      <span>
                        <strong>{moment.text || "照片记录"}</strong>
                        <small>
                          {new Date(moment.occurredAt).toLocaleDateString("zh-CN")}
                          {moment.location?.placeName ? ` · ${moment.location.placeName}` : ""}
                        </small>
                      </span>
                      {selected && <Icon name="check" size={17} />}
                    </button>
                  );
                })
              )}
            </div>
          )}
        </section>

        {error && <p className="rf-journals__error">{error}</p>}

        <div className="rf-journals__compose-bar">
          <span>{selectedCount > 0 ? `已选 ${selectedCount} 项素材` : "选择旅程或记录开始"}</span>
          <button type="button" disabled={selectedCount === 0 || busy} onClick={() => void create()}>
            {busy ? "正在生成…" : "生成日志"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rf-app rf-journals">
      <header className="rf-journals__head">
        <button
          type="button"
          className="rf-icon-btn rf-glass"
          onClick={() => navigate("/records", { replace: true })}
          aria-label={t("返回记录")}
        >
          <Icon name="chevronLeft" size={20} />
        </button>
        <div>
          <h1>{t("旅行日志")}</h1>
          <p>把真实的旅程整理成私人作品</p>
        </div>
        <button
          type="button"
          className="rf-icon-btn rf-glass"
          onClick={() => setCreating(true)}
          aria-label="新建旅行日志"
        >
          <Icon name="plus" size={20} />
        </button>
      </header>

      {loading ? (
        <p className="rf-journals__empty">正在整理旅行日志…</p>
      ) : entries.length === 0 ? (
        <div className="rf-journals__zero">
          <span className="rf-journals__zero-mark">
            <Icon name="book" size={30} />
          </span>
          <h2>选择旅程，整理你的旅行回忆</h2>
          <button type="button" onClick={() => setCreating(true)}>
            新建旅行日志
          </button>
        </div>
      ) : (
        <div className="rf-journals__grid">
          {entries.map((entry, index) => (
            <article
              className={`rf-journal-card ${
                deletingJournalId === entry.id ? "is-deleting" : ""
              }`}
              key={entry.id}
              style={{ animationDelay: `${index * 55}ms` }}
            >
              <button
                type="button"
                className="rf-journal-card__open"
                onClick={() => navigate(`/journals/${entry.id}`)}
              >
                <span className="rf-journal-card__cover">
                  {entry.stats.photoCoverId ? (
                    <MomentImage mediaId={entry.stats.photoCoverId} alt="" />
                  ) : (
                    <span className="rf-journal-card__cover-text">日志</span>
                  )}
                </span>
                <span className="rf-journal-card__body">
                  <strong>{entry.title}</strong>
                  <small>
                    {formatDateRange(entry.stats.dateFrom, entry.stats.dateTo, "Asia/Shanghai")}
                  </small>
                  <em>
                    {entry.stats.journeyCount} 段旅程 · {entry.stats.momentCount} 条记录
                    {entry.stats.photoCount ? ` · ${entry.stats.photoCount} 张照片` : ""}
                  </em>
                </span>
              </button>
              <button
                type="button"
                className="rf-journal-card__menu"
                onClick={() => setMenuJournalId(entry.id)}
                aria-label="更多操作"
              >
                <Icon name="more" size={18} />
              </button>
            </article>
          ))}
        </div>
      )}

      {menuJournalId && (
        <div className="rf-journals__menu-layer" role="dialog" aria-modal="true">
          <button
            type="button"
            className="rf-journals__menu-scrim"
            onClick={() => setMenuJournalId(null)}
            aria-label="关闭"
          />
          <div className="rf-journals__menu">
            <button type="button" onClick={() => void duplicate(menuJournalId)}>
              复制日志
            </button>
            <button type="button" className="is-danger" onClick={() => void remove(menuJournalId)}>
              删除日志
            </button>
            <button type="button" onClick={() => setMenuJournalId(null)}>取消</button>
          </div>
        </div>
      )}
    </div>
  );
}
