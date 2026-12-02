import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

import { Icon } from "../components/Icon";
import { CreativeSheet } from "../features/creative/components/CreativeSheet";
import { useConfirm } from "../features/dialogs/ConfirmDialog";
import { useHardwareBack } from "../lib/useHardwareBack";
import { useSheetDrag } from "../lib/useSheetDrag";
import { getDatabase } from "../database/database";
import type {
  JournalBlock,
  JournalBlockContent,
  Moment,
  MomentMedia,
  TrackPoint,
} from "../database/types";
import {
  JOURNAL_TRACK_COLORS,
  JournalMap,
  type JournalTrackSeries,
} from "../features/journals/components/JournalMap";
import { journalRepository } from "../features/journals/repositories/journalRepository";
import {
  formatDateRange,
  formatDayLabel,
  formatTime,
} from "../features/journals/services/journalDates";
import {
  copyJournalText,
  downloadTextFile,
  journalToJson,
  journalToMarkdown,
  journalToPlainText,
} from "../features/journals/services/journalExport";
import { computeJournalStats } from "../features/journals/services/journalStats";
import type { JournalBundle, JournalStats } from "../features/journals/types";
import { useT } from "../lib/i18n";
import { MomentImage } from "../features/moments/components/MomentImage";

type EditorTab = "timeline" | "map" | "preview";
type SaveState = "idle" | "saving" | "saved" | "error";

const EMPTY_STATS: JournalStats = {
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

function distanceLabel(meters: number): string {
  if (meters < 1) return "未记录";
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

function sanitizeFilename(title: string): string {
  return (title.trim() || "routeflow-journal")
    .replace(/[\\/:*?"<>|]/g, "-")
    .slice(0, 60);
}

export default function JournalDetailPage() {
  const { journalId } = useParams();
  const navigate = useNavigate();
  const t = useT();
  const askConfirm = useConfirm();
  const [bundle, setBundle] = useState<JournalBundle | null>(null);
  const [stats, setStats] = useState<JournalStats>(EMPTY_STATS);
  const [series, setSeries] = useState<JournalTrackSeries[]>([]);
  const [library, setLibrary] = useState<Moment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<EditorTab>("timeline");
  const [titleDraft, setTitleDraft] = useState("");
  const [introduction, setIntroduction] = useState("");
  const [conclusion, setConclusion] = useState("");
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [exportOpen, setExportOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addQuery, setAddQuery] = useState("");
  const [creativeOpen, setCreativeOpen] = useState(false);
  const [deletingJournal, setDeletingJournal] = useState(false);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const exportSheetRef = useRef<HTMLDivElement | null>(null);
  const addSheetRef = useRef<HTMLDivElement | null>(null);
  const menuSheetRef = useRef<HTMLDivElement | null>(null);
  const saveQueue = useRef<Promise<unknown>>(Promise.resolve());
  const blockTimers = useRef<Record<string, number>>({});
  const fieldsDirty = useRef(false);

  const enqueue = (task: () => Promise<void>) => {
    const next = saveQueue.current.then(task);
    saveQueue.current = next.catch(() => undefined);
    return next;
  };

  const buildSeries = async (next: JournalBundle): Promise<JournalTrackSeries[]> => {
    const db = await getDatabase();
    const result: JournalTrackSeries[] = [];
    for (const { journey } of next.journeys) {
      if (!journey || journey.status === "deleted") continue;
      const points = await db.getAllFromIndex(
        "track_points",
        "by-journeyId",
        journey.id,
      );
      result.push({
        journeyId: journey.id,
        title: journey.title,
        points: points as TrackPoint[],
      });
    }
    return result;
  };

  const refreshBundle = async () => {
    if (!journalId) return;
    const next = await journalRepository.getBundle(journalId);
    if (!next) return;
    setBundle(next);
    setStats(await computeJournalStats(next));
  };

  const loadAll = async () => {
    if (!journalId) return;
    const next = await journalRepository.getBundle(journalId);
    if (!next) {
      setError("这篇旅行日志不存在或已经删除。");
      setLoading(false);
      return;
    }
    setBundle(next);
    setTitleDraft(next.journal.title);
    setIntroduction(next.journal.introduction ?? "");
    setConclusion(next.journal.conclusion ?? "");
    setStats(await computeJournalStats(next));
    setSeries(await buildSeries(next));
    const db = await getDatabase();
    const moments = await db.getAll("moments");
    setLibrary(
      moments
        .filter((moment) => moment.status === "saved")
        .sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)),
    );
    setLoading(false);
  };

  useEffect(() => {
    void loadAll().catch((caught) => {
      setError(caught instanceof Error ? caught.message : "读取旅行日志失败");
      setLoading(false);
    });
  }, [journalId]);

  useEffect(() => {
    if (!bundle || !fieldsDirty.current) return;
    const timer = window.setTimeout(() => {
      const title = titleDraft.trim() || "未命名旅行日志";
      setSaveState("saving");
      void enqueue(async () => {
        if (!journalId) return;
        const current = await journalRepository.getById(journalId);
        if (!current) return;
        const next = await journalRepository.update(
          journalId,
          {
            title,
            introduction: introduction.trim() || null,
            conclusion: conclusion.trim() || null,
          },
          current.revision,
        );
        setBundle((value) =>
          value ? { ...value, journal: next } : value,
        );
      })
        .then(() => setSaveState("saved"))
        .catch(() => setSaveState("error"));
    }, 700);
    return () => window.clearTimeout(timer);
  }, [titleDraft, introduction, conclusion, bundle?.journal.id, journalId]);

  const scheduleBlockSave = (blockId: string, content: JournalBlockContent) => {
    setBundle((current) =>
      current
        ? {
            ...current,
            blocks: current.blocks.map((block) =>
              block.id === blockId ? { ...block, content } : block,
            ),
          }
        : current,
    );
    if (blockTimers.current[blockId]) {
      window.clearTimeout(blockTimers.current[blockId]);
    }
    setSaveState("saving");
    blockTimers.current[blockId] = window.setTimeout(() => {
      delete blockTimers.current[blockId];
      void enqueue(async () => {
        await journalRepository.updateBlock(blockId, { content });
      })
        .then(() => setSaveState("saved"))
        .catch(() => setSaveState("error"));
    }, 550);
  };

  const toggleBlockVisibility = async (block: JournalBlock) => {
    if (!bundle || !journalId) return;
    const momentId =
      block.content.type === "moment" ? block.content.momentId : null;
    setSaveState("saving");
    try {
      if (momentId) {
        await enqueue(async () => {
          await journalRepository.setMomentVisible(
            journalId,
            momentId,
            !block.visible,
          );
        });
      } else {
        await enqueue(async () => {
          await journalRepository.updateBlock(block.id, { visible: !block.visible });
        });
      }
      await refreshBundle();
      setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  };

  const removeBlock = async (block: JournalBlock) => {
    if (!bundle || !journalId) return;
    const isMoment = block.content.type === "moment";
    const momentId =
      block.content.type === "moment" ? block.content.momentId : null;
    if (
      !(await askConfirm({
        title: isMoment ? "移除这条记录？" : "删除这个区块？",
        message: isMoment
          ? "从旅行日志移除这条记录，原始 Moment、照片和旅程关联都会保留。"
          : "这个文字区块会从旅行日志中删除，其他内容不受影响。",
        confirmLabel: isMoment ? "移除" : "删除",
        destructive: true,
      }))
    ) {
      return;
    }
    try {
      if (isMoment && momentId) {
        await journalRepository.removeMoment(journalId, momentId);
      } else {
        await journalRepository.deleteBlock(block.id);
      }
      await refreshBundle();
      setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  };

  const moveBlock = async (blockId: string, direction: -1 | 1) => {
    if (!bundle || !journalId) return;
    const ordered = [...bundle.blocks].sort((a, b) => a.sortOrder - b.sortOrder);
    const index = ordered.findIndex((block) => block.id === blockId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= ordered.length) return;
    [ordered[index], ordered[target]] = [ordered[target], ordered[index]];
    setBundle({
      ...bundle,
      blocks: ordered.map((block, order) => ({ ...block, sortOrder: order })),
    });
    await enqueue(async () => {
      await journalRepository.reorderBlocks(
        journalId,
        ordered.map((block) => block.id),
      );
    });
    setSaveState("saved");
  };

  const addText = async (dayKey: string | null) => {
    if (!journalId) return;
    await journalRepository.addTextBlock(journalId, dayKey);
    const next = await journalRepository.getBundle(journalId);
    if (next) {
      setBundle(next);
      setStats(await computeJournalStats(next));
    }
  };

  const removePhoto = (block: JournalBlock, mediaId: string) => {
    if (block.content.type !== "moment") return;
    scheduleBlockSave(block.id, {
      ...block.content,
      mediaIds: block.content.mediaIds.filter((id) => id !== mediaId),
    });
  };

  const restorePhotos = (block: JournalBlock, momentId: string) => {
    if (block.content.type !== "moment" || !bundle) return;
    const media = bundle.mediaByMoment[momentId] ?? [];
    scheduleBlockSave(block.id, {
      ...block.content,
      mediaIds: media.map((item) => item.id),
    });
  };

  const setCover = async (mediaId: string | null) => {
    if (!journalId) return;
    setSaveState("saving");
    try {
      await journalRepository.update(journalId, {
        cover: mediaId ? { type: "media", mediaId } : { type: "auto" },
      });
      await refreshBundle();
      setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  };

  const addMoment = async (momentId: string) => {
    if (!journalId) return;
    setError(null);
    try {
      await journalRepository.addManualMoment(journalId, momentId);
      await refreshBundle();
      setAddOpen(false);
      setAddQuery("");
      setSaveState("saved");
    } catch {
      setError("添加记录失败，原始 Moment 未改动。");
    }
  };

  const duplicate = async () => {
    if (!journalId) return;
    setMenuOpen(false);
    const copy = await journalRepository.duplicate(journalId);
    navigate(`/journals/${copy.id}`);
  };

  const removeJournal = async () => {
    if (!journalId) return;
    setMenuOpen(false);
    if (
      !(await askConfirm({
        title: "删除这篇旅行日志？",
        message: "旅程、Moment、照片和轨迹都会保留，只删除这篇日志。",
        confirmLabel: "删除",
        destructive: true,
      }))
    ) {
      return;
    }
    setDeletingJournal(true);
    await new Promise((resolve) => window.setTimeout(resolve, 360));
    await journalRepository.delete(journalId);
    navigate("/records", { replace: true });
  };

  const dayGroups = useMemo(() => {
    if (!bundle) return [] as Array<{ dayKey: string | null; blocks: JournalBlock[] }>;
    const groups = new Map<string, JournalBlock[]>();
    for (const block of [...bundle.blocks].sort((a, b) => a.sortOrder - b.sortOrder)) {
      const key = block.dayKey ?? "__none__";
      const list = groups.get(key) ?? [];
      list.push(block);
      groups.set(key, list);
    }
    return [...groups.entries()].map(([key, blocks]) => ({
      dayKey: key === "__none__" ? null : key,
      blocks,
    }));
  }, [bundle]);

  const visibleBundle = useMemo(() => {
    if (!bundle) return null;
    const visibleMomentIds = new Set(
      bundle.moments
        .filter(({ link, moment }) => link.visible && moment)
        .map(({ link }) => link.momentId),
    );
    return {
      ...bundle,
      blocks: bundle.blocks.filter((block) => {
        if (!block.visible) return false;
        if (block.content.type === "moment") {
          return visibleMomentIds.has(block.content.momentId);
        }
        return true;
      }),
      moments: bundle.moments.filter(({ link, moment }) => link.visible && moment),
    };
  }, [bundle]);

  const availableLibrary = useMemo(() => {
    if (!bundle) return [];
    const used = new Set(bundle.moments.map(({ link }) => link.momentId));
    const normalized = addQuery.trim().toLocaleLowerCase();
    return library
      .filter((moment) => !used.has(moment.id))
      .filter(
        (moment) =>
          !normalized ||
          moment.text?.toLocaleLowerCase().includes(normalized) ||
          moment.location?.placeName?.toLocaleLowerCase().includes(normalized),
      )
      .slice(0, 80);
  }, [bundle, library, addQuery]);

  // All hooks must run on every render, before the loading/empty early
  // returns below. Keeping sheet drag here prevents React error #310 when the
  // journal bundle arrives (or reloads after adding a moment) and the page
  // suddenly renders more hooks than the previous pass.
  useSheetDrag({
    open: exportOpen,
    sheetRef: exportSheetRef,
    onDismiss: () => setExportOpen(false),
  });
  useSheetDrag({
    open: addOpen,
    sheetRef: addSheetRef,
    onDismiss: () => setAddOpen(false),
  });
  useSheetDrag({
    open: menuOpen,
    sheetRef: menuSheetRef,
    onDismiss: () => setMenuOpen(false),
  });

  // From a journal, Android back should land on Records directly rather than
  // walking back through the journal index. Sheets still close first.
  useHardwareBack(true, () => {
    if (exportOpen) {
      setExportOpen(false);
      return;
    }
    if (menuOpen) {
      setMenuOpen(false);
      return;
    }
    if (addOpen) {
      setAddOpen(false);
      return;
    }
    if (creativeOpen) {
      setCreativeOpen(false);
      return;
    }
    navigate("/records", { replace: true });
  }, 20);

  if (loading) {
    return (
      <div className="rf-app rf-journals rf-center">
        <p className="rf-note">正在打开旅行日志…</p>
      </div>
    );
  }

  if (!bundle) {
    return (
      <div className="rf-app rf-journals rf-center">
        <p className="rf-note">{error ?? "这篇旅行日志不存在。"}</p>
        <button type="button" className="rf-journal-editor__empty-btn" onClick={() => navigate("/records", { replace: true })}>
          返回记录
        </button>
      </div>
    );
  }

  const timezone = bundle.journal.timezoneId;
  const coverId = stats.photoCoverId;
  const hasTrack = series.some((item) => item.points.length > 0);
  const missingJourneys = bundle.journeys.filter(
    ({ journey }) => !journey || journey.status === "deleted",
  );
  const missingMoments = bundle.moments.filter(({ moment }) => !moment);

  const renderMomentBlock = (block: JournalBlock) => {
    if (block.content.type !== "moment") return null;
    const momentEntry = bundle.moments.find(
      ({ link }) => link.momentId === (block.content.type === "moment" ? block.content.momentId : ""),
    );
    if (!momentEntry?.moment) {
      return (
        <div className="rf-journal-block rf-journal-block--missing">
          <Icon name="info" size={17} />
          <p>这条 Moment 已被删除，无法读取内容。你可以从日志中移除它。</p>
        </div>
      );
    }
    const moment = momentEntry.moment;
    const media = bundle.mediaByMoment[moment.id] ?? [];
    const selectedMediaIds =
      block.content.type === "moment" ? block.content.mediaIds : [];
    const selectedMedia = selectedMediaIds
      .map((id) => media.find((item) => item.id === id))
      .filter((item): item is MomentMedia => Boolean(item));
    const sourceText = moment.text ?? "";
    const caption =
      block.content.type === "moment"
        ? block.content.captionOverride === null
          ? sourceText
          : block.content.captionOverride
        : sourceText;

    return (
      <article className={`rf-journal-block rf-journal-block--moment ${block.visible ? "" : "is-hidden"}`}>
        <header className="rf-journal-block__meta">
          <span>{formatTime(moment.occurredAt, timezone)}</span>
          {moment.location?.placeName && <em>{moment.location.placeName}</em>}
          <span className="rf-journal-block__tools">
            <button type="button" onClick={() => void moveBlock(block.id, -1)} aria-label="上移">
              <Icon name="chevronUp" size={15} />
            </button>
            <button type="button" onClick={() => void moveBlock(block.id, 1)} aria-label="下移">
              <Icon name="chevronDown" size={15} />
            </button>
            <button type="button" onClick={() => void toggleBlockVisibility(block)} aria-label={block.visible ? "从日志中隐藏" : "在日志中显示"}>
              <Icon name={block.visible ? "eye" : "eyeOff"} size={16} />
            </button>
            <button type="button" onClick={() => void removeBlock(block)} aria-label="从日志移除">
              <Icon name="trash" size={15} />
            </button>
          </span>
        </header>
        {selectedMedia.length > 0 && (
          <div className={`rf-journal-block__photos is-count-${Math.min(selectedMedia.length, 3)}`}>
            {selectedMedia.map((item) => (
              <figure key={item.id}>
                <MomentImage mediaId={item.id} alt="" />
                <button
                  type="button"
                  className="rf-journal-block__cover-btn"
                  onClick={() => void setCover(item.id)}
                  aria-label="设为日志封面"
                >
                  {stats.photoCoverId === item.id ? "封面" : "设封面"}
                </button>
                <button
                  type="button"
                  className="rf-journal-block__photo-remove"
                  onClick={() => removePhoto(block, item.id)}
                  aria-label="从日志中移除这张照片"
                >
                  <Icon name="close" size={12} />
                </button>
              </figure>
            ))}
          </div>
        )}
        {selectedMedia.length === 0 && media.length > 0 && (
          <button
            type="button"
            className="rf-journal-block__restore-photos"
            onClick={() => restorePhotos(block, moment.id)}
          >
            <Icon name="photo" size={15} />
            恢复这条记录的 {media.length} 张照片
          </button>
        )}
        <textarea
          className="rf-journal-block__caption"
          value={caption}
          onChange={(event) => {
            const value = event.target.value;
            scheduleBlockSave(block.id, {
              type: "moment",
              momentId: moment.id,
              captionOverride: value === sourceText ? null : value,
              mediaIds: selectedMediaIds,
            });
          }}
          placeholder="为这张照片写一句说明…"
          rows={2}
          maxLength={2000}
        />
      </article>
    );
  };

  return (
    <div className={`rf-app rf-journals rf-journal-editor ${deletingJournal ? "is-deleting" : ""}`}>
      <header className="rf-journal-editor__head">
        <button
          type="button"
          className="rf-icon-btn rf-glass"
          onClick={() => navigate("/records", { replace: true })}
          aria-label={t("返回记录")}
        >
          <Icon name="chevronLeft" size={20} />
        </button>
        <div>
          <span>{t("旅行日志")}</span>
          <small className={`rf-journal-save is-${saveState}`}>
            {saveState === "saving"
              ? "正在保存…"
              : saveState === "saved"
                ? "已保存到本机"
                : saveState === "error"
                  ? "保存失败"
                  : "本地作品"}
          </small>
        </div>
        <button
          type="button"
          className="rf-icon-btn rf-glass"
          onClick={() => setMenuOpen(true)}
          aria-label="更多操作"
        >
          <Icon name="more" size={20} />
        </button>
      </header>

      <div className="rf-journal-editor__cover">
        {coverId ? (
          <MomentImage mediaId={coverId} variant="original" alt="" />
        ) : (
          <span className="rf-journal-editor__cover-letter">
            {bundle.journal.title.slice(0, 1) || "旅"}
          </span>
        )}
        <button
          type="button"
          className="rf-journal-editor__cover-action"
          onClick={() => {
            if (bundle.journal.cover.type === "auto") {
              void (async () => {
                if (!journalId) return;
                await journalRepository.update(journalId, { cover: { type: "text" } });
                await refreshBundle();
              })();
            } else {
              void setCover(null);
            }
          }}
        >
          {bundle.journal.cover.type === "media"
            ? "恢复自动封面"
            : bundle.journal.cover.type === "auto"
              ? "使用文字封面"
              : "使用自动封面"}
        </button>
      </div>

      <input
        className="rf-journal-editor__title"
        value={titleDraft}
        onChange={(event) => {
          fieldsDirty.current = true;
          setTitleDraft(event.target.value);
        }}
        maxLength={120}
        aria-label="日志标题"
      />
      <p className="rf-journal-editor__range">
        {formatDateRange(stats.dateFrom, stats.dateTo, timezone)}
        {" · "}
        {stats.journeyCount} 段旅程
      </p>

      <div className="rf-journal-editor__stats">
        <span><strong>{stats.momentCount}</strong>条记录</span>
        <span><strong>{stats.photoCount}</strong>张照片</span>
        <span><strong>{stats.dayCount}</strong>天</span>
        <span><strong>{distanceLabel(stats.distanceMeters)}</strong>有效轨迹</span>
      </div>

      <div className="rf-journal-editor__sources">
        {bundle.journeys.map(({ journey }, index) =>
          journey && journey.status !== "deleted" ? (
            <span key={journey.id}>
              <i style={{ background: JOURNAL_TRACK_COLORS[index % JOURNAL_TRACK_COLORS.length] }} />
              {journey.title}
            </span>
          ) : (
            <span key={index} className="is-missing">来源旅程不可用</span>
          ),
        )}
        {missingJourneys.length > 0 && (
          <p>有些来源旅程已被删除；已保存的文字和照片仍会保留。</p>
        )}
        {missingMoments.length > 0 && (
          <p>有 {missingMoments.length} 条来源记录已不存在，日志不会伪造替代内容。</p>
        )}
      </div>
      {error && <p className="rf-journal-editor__error">{error}</p>}

      <div className="rf-journal-editor__tabs" role="tablist" aria-label="日志视图">
        {([
          ["timeline", "时间轴"],
          ["map", "地图"],
          ["preview", "预览"],
        ] as const).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={tab === value ? "is-active" : ""}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "timeline" && (
        <div className="rf-journal-editor__timeline">
          <div className="rf-journal-editor__toolbar">
            <span>{stats.dayCount} 天 · {bundle.blocks.length} 个区块</span>
            <button type="button" onClick={() => setAddOpen(true)}>
              <Icon name="plus" size={15} />
              添加记录
            </button>
          </div>

          {dayGroups.map((group) => (
            <section key={group.dayKey ?? "other"} className="rf-journal-day">
              <header className="rf-journal-day__head">
                <h2>
                  {group.dayKey
                    ? formatDayLabel(group.dayKey, timezone)
                    : "其他内容"}
                </h2>
                <span>{group.dayKey ?? ""}</span>
              </header>
              {group.blocks.map((block) => {
                if (block.content.type === "heading") {
                  return (
                    <div className={`rf-journal-heading ${block.visible ? "" : "is-hidden"}`} key={block.id}>
                      <input
                        value={block.content.text}
                        onChange={(event) =>
                          scheduleBlockSave(block.id, {
                            type: "heading",
                            text: event.target.value,
                          })
                        }
                        aria-label="日期标题"
                      />
                      <span className="rf-journal-block__tools">
                        <button type="button" onClick={() => void moveBlock(block.id, -1)} aria-label="上移">
                          <Icon name="chevronUp" size={15} />
                        </button>
                        <button type="button" onClick={() => void moveBlock(block.id, 1)} aria-label="下移">
                          <Icon name="chevronDown" size={15} />
                        </button>
                        <button type="button" onClick={() => void toggleBlockVisibility(block)} aria-label={block.visible ? "隐藏标题" : "显示标题"}>
                          <Icon name={block.visible ? "eye" : "eyeOff"} size={16} />
                        </button>
                      </span>
                    </div>
                  );
                }
                if (block.content.type === "text") {
                  return (
                    <article className={`rf-journal-block rf-journal-block--text ${block.visible ? "" : "is-hidden"}`} key={block.id}>
                      <header className="rf-journal-block__meta">
                        <span>自己的文字</span>
                        <span className="rf-journal-block__tools">
                          <button type="button" onClick={() => void moveBlock(block.id, -1)} aria-label="上移">
                            <Icon name="chevronUp" size={15} />
                          </button>
                          <button type="button" onClick={() => void moveBlock(block.id, 1)} aria-label="下移">
                            <Icon name="chevronDown" size={15} />
                          </button>
                          <button type="button" onClick={() => void toggleBlockVisibility(block)} aria-label={block.visible ? "隐藏文字" : "显示文字"}>
                            <Icon name={block.visible ? "eye" : "eyeOff"} size={16} />
                          </button>
                          <button type="button" onClick={() => void removeBlock(block)} aria-label="删除文字">
                            <Icon name="trash" size={15} />
                          </button>
                        </span>
                      </header>
                      <textarea
                        value={block.content.text}
                        onChange={(event) =>
                          scheduleBlockSave(block.id, {
                            type: "text",
                            text: event.target.value,
                          })
                        }
                        placeholder="补写一段属于这次旅行的文字…"
                        rows={3}
                        maxLength={8000}
                      />
                    </article>
                  );
                }
                if (block.content.type === "journey-map") {
                  return (
                    <article className={`rf-journal-block rf-journal-block--map ${block.visible ? "" : "is-hidden"}`} key={block.id}>
                      <div>
                        <Icon name="route" size={18} />
                        <strong>{block.content.journeyIds.length} 段真实轨迹</strong>
                        <span>仅连接已实际记录的连续段</span>
                      </div>
                      <span className="rf-journal-block__tools">
                        <button type="button" onClick={() => void moveBlock(block.id, -1)} aria-label="上移">
                          <Icon name="chevronUp" size={15} />
                        </button>
                        <button type="button" onClick={() => void moveBlock(block.id, 1)} aria-label="下移">
                          <Icon name="chevronDown" size={15} />
                        </button>
                        <button type="button" onClick={() => setTab("map")}>查看地图</button>
                      </span>
                    </article>
                  );
                }
                return <div key={block.id}>{renderMomentBlock(block)}</div>;
              })}
              <button
                type="button"
                className="rf-journal-day__add-text"
                onClick={() => void addText(group.dayKey)}
              >
                <Icon name="plus" size={15} /> 添加一段自己的文字
              </button>
            </section>
          ))}

          {bundle.blocks.length === 0 && (
            <div className="rf-journal-editor__blank">
              <p>这篇日志还没有区块。</p>
              <button type="button" onClick={() => void addText(null)}>添加文字</button>
              <button type="button" onClick={() => setAddOpen(true)}>添加记录</button>
            </div>
          )}
        </div>
      )}

      {tab === "map" && (
        <div className="rf-journal-editor__map">
          {hasTrack ? (
            <>
              <JournalMap series={series} />
              <p className="rf-journal-editor__map-note">
                轨迹按真实 Journey 和连续段分开绘制，缺口不会被直线补上。
              </p>
            </>
          ) : (
            <div className="rf-journal-editor__blank">
              <Icon name="map" size={28} />
              <p>这篇日志引用的旅程还没有真实轨迹数据。</p>
            </div>
          )}
        </div>
      )}

      {tab === "preview" && visibleBundle && (
        <div className="rf-journal-preview">
          <header>
            <p>作品预览</p>
            <h2>{bundle.journal.title}</h2>
            <span>
              {formatDateRange(stats.dateFrom, stats.dateTo, timezone)}
              {" · "}
              {stats.journeyCount} 段旅程
            </span>
          </header>
          {coverId && (
            <div className="rf-journal-preview__cover">
              <MomentImage mediaId={coverId} variant="original" alt="" />
            </div>
          )}
          <div className="rf-journal-preview__intro">
            <textarea
              value={introduction}
              onChange={(event) => {
                fieldsDirty.current = true;
                setIntroduction(event.target.value);
              }}
              placeholder="写一段引言，让这次旅行有开头…"
              rows={3}
              maxLength={4000}
            />
          </div>
          <div className="rf-journal-preview__body">
            {visibleBundle.blocks.map((block) => {
              const content = block.content;
              if (content.type === "heading") {
                return <h3 key={block.id}>{content.text}</h3>;
              }
              if (content.type === "text") {
                return <p className="rf-journal-preview__text" key={block.id}>{content.text}</p>;
              }
              if (content.type === "journey-map") {
                return (
                  <p className="rf-journal-preview__map-ref" key={block.id}>
                    <Icon name="route" size={15} /> 真实轨迹见日志地图
                  </p>
                );
              }
              const item = visibleBundle.moments.find(
                ({ link }) => link.momentId === content.momentId,
              );
              if (!item?.moment) return null;
              const media = visibleBundle.mediaByMoment[item.moment.id] ?? [];
              const shown = content.mediaIds
                .map((id) => media.find((entry) => entry.id === id))
                .filter((entry): entry is MomentMedia => Boolean(entry));
              const text =
                content.captionOverride === null
                  ? item.moment.text ?? ""
                  : content.captionOverride;
              return (
                <article className="rf-journal-preview__moment" key={block.id}>
                  <span>{formatTime(item.moment.occurredAt, timezone)}</span>
                  {shown.length > 0 && (
                    <div className={`rf-journal-preview__photos is-count-${Math.min(shown.length, 3)}`}>
                      {shown.map((entry) => (
                        <MomentImage key={entry.id} mediaId={entry.id} alt="" />
                      ))}
                    </div>
                  )}
                  {text && <p>{text}</p>}
                </article>
              );
            })}
          </div>
          <div className="rf-journal-preview__conclusion">
            <textarea
              value={conclusion}
              onChange={(event) => {
                fieldsDirty.current = true;
                setConclusion(event.target.value);
              }}
              placeholder="写下结尾，或者留空…"
              rows={3}
              maxLength={4000}
            />
          </div>
          <div className="rf-journal-preview__export-row">
            <button type="button" onClick={() => setExportOpen(true)}>
              <Icon name="download" size={16} /> 导出日志
            </button>
          </div>
        </div>
      )}

      {exportOpen && (
        <div className="rf-journal-sheet-layer" role="dialog" aria-modal="true" aria-label="导出旅行日志">
          <button type="button" className="rf-journal-sheet-scrim" onClick={() => setExportOpen(false)} aria-label="关闭" />
          <div className="rf-journal-sheet" ref={exportSheetRef}>
            <div className="rf-journal-sheet__handle" data-sheet-handle />
            <header data-sheet-drag-zone>
              <div>
                <h2>导出旅行日志</h2>
                <p>导出基于当前可见素材，不包含地图截图</p>
              </div>
              <button type="button" onClick={() => setExportOpen(false)} aria-label="关闭">
                <Icon name="close" size={18} />
              </button>
            </header>
            <button
              type="button"
              onClick={async () => {
                const ok = await copyJournalText(
                  journalToPlainText(visibleBundle ?? bundle, stats),
                );
                setCopyState(ok ? "copied" : "failed");
              }}
            >
              复制纯文字
              <span>{copyState === "copied" ? "已复制" : copyState === "failed" ? "复制失败，请长按选择" : "适合粘贴到备忘录"}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                downloadTextFile(
                  `${sanitizeFilename(bundle.journal.title)}.md`,
                  journalToMarkdown(visibleBundle ?? bundle, stats),
                  "text/markdown;charset=utf-8",
                );
              }}
            >
              下载 Markdown
              <span>保留日期、正文和真实统计</span>
            </button>
            <button
              type="button"
              onClick={() => {
                downloadTextFile(
                  `${sanitizeFilename(bundle.journal.title)}.json`,
                  journalToJson(visibleBundle ?? bundle, stats),
                  "application/json;charset=utf-8",
                );
              }}
            >
              下载 JSON（结构备份）
              <span>包含日志结构与素材引用；完整恢复请导出工作区备份</span>
            </button>
            <p className="rf-journal-sheet__privacy">
              日志可能包含私人文字、精确位置和时间。请妥善保管导出的文件。照片原图仍只在本机。
            </p>
          </div>
        </div>
      )}

      {addOpen && (
        <div className="rf-journal-sheet-layer" role="dialog" aria-modal="true" aria-label="添加已有记录">
          <button type="button" className="rf-journal-sheet-scrim" onClick={() => setAddOpen(false)} aria-label="关闭" />
          <div className="rf-journal-sheet rf-journal-sheet--picker" ref={addSheetRef}>
            <div className="rf-journal-sheet__handle" data-sheet-handle />
            <header data-sheet-drag-zone>
              <div>
                <h2>添加已有记录</h2>
                <p>只引用原 Moment，不复制照片</p>
              </div>
              <button type="button" onClick={() => setAddOpen(false)} aria-label="关闭">
                <Icon name="close" size={18} />
              </button>
            </header>
            <label className="rf-journal-sheet__search">
              <Icon name="search" size={16} />
              <input
                value={addQuery}
                onChange={(event) => setAddQuery(event.target.value)}
                placeholder="搜索记录或地点"
                autoFocus
              />
            </label>
            <div className="rf-journal-sheet__moment-list">
              {availableLibrary.length === 0 ? (
                <p className="rf-journal-sheet__empty">没有更多可添加的已保存记录。</p>
              ) : (
                availableLibrary.map((moment) => (
                  <button
                    type="button"
                    key={moment.id}
                    className="rf-journal-sheet__moment"
                    onClick={() => void addMoment(moment.id)}
                  >
                    {moment.mediaIds[0] ? (
                      <MomentImage mediaId={moment.mediaIds[0]} alt="" />
                    ) : (
                      <span className="rf-journal-sheet__moment-icon">
                        <Icon name="pen" size={16} />
                      </span>
                    )}
                    <span>
                      <strong>{moment.text || "照片记录"}</strong>
                      <small>
                        {new Date(moment.occurredAt).toLocaleDateString("zh-CN")}
                        {moment.location?.placeName ? ` · ${moment.location.placeName}` : ""}
                      </small>
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      <CreativeSheet
        open={creativeOpen}
        bundle={bundle}
        stats={stats}
        series={series}
        onClose={() => setCreativeOpen(false)}
      />

      {menuOpen && (
        <div className="rf-journal-sheet-layer" role="dialog" aria-modal="true" aria-label="日志操作">
          <button type="button" className="rf-journal-sheet-scrim" onClick={() => setMenuOpen(false)} aria-label="关闭" />
          <div className="rf-journal-sheet rf-journal-sheet--menu" ref={menuSheetRef}>
            <div className="rf-journal-sheet__handle" data-sheet-handle />
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setCreativeOpen(true);
              }}
            >
              创作旅行攻略与封面
            </button>
            <button type="button" onClick={() => void duplicate()}>
              复制这篇日志
            </button>
            <button type="button" className="is-danger" onClick={() => void removeJournal()}>
              删除这篇日志
            </button>
            <button type="button" onClick={() => setMenuOpen(false)}>取消</button>
          </div>
        </div>
      )}
    </div>
  );
}
