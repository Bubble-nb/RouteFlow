import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Icon } from "../../../components/Icon";
import type { JournalBundle, JournalStats } from "../../journals/types";
import type { JournalTrackSeries } from "../../journals/components/JournalMap";
import { formatDateRange, formatDayLabel } from "../../journals/services/journalDates";
import { copyJournalText, downloadTextFile } from "../../journals/services/journalExport";
import { api } from "../../../services/api";
import { useT } from "../../../lib/i18n";
import { useSheetDismiss } from "../../../lib/useSheetDismiss";
import { useSheetDrag } from "../../../lib/useSheetDrag";
import { useHardwareBack } from "../../../lib/useHardwareBack";
import { creativeRepository } from "../repositories/creativeRepository";
import { sourceFingerprint } from "../services/sourceFingerprint";
import {
  buildCoverSvg,
  downloadSvg,
  downloadSvgPng,
} from "../services/coverScene";
import { buildGuideRequest, guideToPlainText } from "../services/guideInput";
import type {
  CoverSpec,
  GuideResult,
  GuideStyle,
} from "../types";

interface CreativeSheetProps {
  open: boolean;
  bundle: JournalBundle;
  stats: JournalStats;
  series: JournalTrackSeries[];
  onClose: () => void;
}

const SIZES = [
  { label: "3:4", width: 1080, height: 1440 },
  { label: "4:5", width: 1080, height: 1350 },
  { label: "1:1", width: 1080, height: 1080 },
  { label: "9:16", width: 1080, height: 1920 },
];

function safeFilename(value: string): string {
  return (value.trim() || "routeflow-work").replace(/[\\/:*?"<>|]/g, "-").slice(0, 60);
}

export function CreativeSheet({
  open,
  bundle,
  stats,
  series,
  onClose,
}: CreativeSheetProps) {
  const t = useT();
  const [tab, setTab] = useState<"guide" | "cover">("guide");
  const [style, setStyle] = useState<GuideStyle>("xiaohongshu");
  const [instruction, setInstruction] = useState("");
  const [consent, setConsent] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [guide, setGuide] = useState<GuideResult | null>(null);
  const [guideError, setGuideError] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "ok" | "failed">("idle");
  const [coverTitle, setCoverTitle] = useState(bundle.journal.title);
  const [coverSubtitle, setCoverSubtitle] = useState(
    formatDateRange(stats.dateFrom, stats.dateTo, bundle.journal.timezoneId),
  );
  const [palette, setPalette] = useState<CoverSpec["palette"]>("warm");
  const [sizeIndex, setSizeIndex] = useState(0);
  const [showLegend, setShowLegend] = useState(true);
  const [coverNotice, setCoverNotice] = useState("");
  const [excludedDays, setExcludedDays] = useState<Set<string>>(new Set());
  const [sourceStale, setSourceStale] = useState(false);
  const [saveNotice, setSaveNotice] = useState("");
  const { closing, dismiss } = useSheetDismiss(open, onClose);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  useSheetDrag({ open, sheetRef, onDismiss: dismiss, disabled: closing });
  useHardwareBack(open, dismiss, 140);
  const abortRef = useRef<AbortController | null>(null);
  const generationRef = useRef(0);
  const fingerprintRef = useRef("");
  const guideWorkIdRef = useRef<string | null>(null);
  const coverWorkIdRef = useRef<string | null>(null);
  const dayKeys = useMemo(
    () =>
      [...new Set(
        bundle.blocks
          .filter((block) => block.visible && block.dayKey)
          .map((block) => block.dayKey as string),
      )].sort(),
    [bundle.blocks],
  );

  const coverSpec: CoverSpec = useMemo(
    () => ({
      template: palette === "mono" ? "mono" : "coordinate-atlas",
      width: SIZES[sizeIndex].width,
      height: SIZES[sizeIndex].height,
      title: coverTitle,
      subtitle: coverSubtitle || null,
      showDateRange: true,
      showLegend,
      showScale: true,
      palette,
      privacy: { hideExactCoordinates: true, trimEndpointsMeters: 0 },
      rendererVersion: 1,
    }),
    [palette, sizeIndex, coverTitle, coverSubtitle, showLegend],
  );
  const coverSvg = useMemo(
    () => buildCoverSvg(coverSpec, series),
    [coverSpec, series],
  );
  const coverPreview = useMemo(
    () =>
      `data:image/svg+xml;charset=utf-8,${encodeURIComponent(coverSvg)}`,
    [coverSvg],
  );

  useEffect(() => {
    if (!open) return;
    let alive = true;
    guideWorkIdRef.current = null;
    coverWorkIdRef.current = null;
    setSourceStale(false);
    setSaveNotice("");
    void sourceFingerprint(bundle, series).then(async (fingerprint) => {
      if (!alive) return;
      fingerprintRef.current = fingerprint;
      const [guideSnapshot, coverSnapshot] = await Promise.all([
        creativeRepository.loadLatest(bundle.journal.id, "guide"),
        creativeRepository.loadLatest(bundle.journal.id, "cover"),
      ]);
      if (!alive) return;
      if (guideSnapshot) {
        guideWorkIdRef.current = guideSnapshot.work.id;
        const content = guideSnapshot.version.content as {
          kind?: string;
          result?: GuideResult;
        };
        if (content?.kind === "guide" && content.result) {
          setGuide(content.result);
        }
      }
      if (coverSnapshot) {
        coverWorkIdRef.current = coverSnapshot.work.id;
        const content = coverSnapshot.version.content as {
          kind?: string;
          spec?: CoverSpec;
        };
        if (content?.kind === "cover" && content.spec) {
          const spec = content.spec;
          setCoverTitle(spec.title);
          setCoverSubtitle(spec.subtitle ?? "");
          setPalette(spec.palette);
          setShowLegend(spec.showLegend);
          const savedSize = SIZES.findIndex(
            (size) => size.width === spec.width && size.height === spec.height,
          );
          if (savedSize >= 0) setSizeIndex(savedSize);
        }
      }
      const stale =
        [guideSnapshot, coverSnapshot].some(
          (snapshot) =>
            snapshot && snapshot.work.sourceFingerprint !== fingerprint,
        );
      setSourceStale(stale);
    }).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [open, bundle.journal.id]);

  if (!open) return null;

  const persistGuide = async (result: GuideResult) => {
    if (!fingerprintRef.current) return;
    try {
      if (guideWorkIdRef.current) {
        await creativeRepository.updateActiveVersion(
          guideWorkIdRef.current,
          { kind: "guide", result },
          result.title,
        );
      } else {
        const snapshot = await creativeRepository.appendVersion({
          journalId: bundle.journal.id,
          journalRevision: bundle.journal.revision,
          sourceFingerprint: fingerprintRef.current,
          kind: "guide",
          title: result.title,
          origin: "ai",
          content: { kind: "guide", result },
        });
        guideWorkIdRef.current = snapshot.work.id;
      }
      setSaveNotice(t("已保存到本机"));
    } catch {
      setSaveNotice(t("作品保存失败，编辑内容仍保留在页面。"));
    }
  };

  const persistCover = async () => {
    if (!fingerprintRef.current) return;
    try {
      if (coverWorkIdRef.current) {
        await creativeRepository.updateActiveVersion(
          coverWorkIdRef.current,
          { kind: "cover", spec: coverSpec },
          coverTitle,
        );
      } else {
        const snapshot = await creativeRepository.appendVersion({
          journalId: bundle.journal.id,
          journalRevision: bundle.journal.revision,
          sourceFingerprint: fingerprintRef.current,
          kind: "cover",
          title: coverTitle,
          origin: "template",
          content: { kind: "cover", spec: coverSpec },
        });
        coverWorkIdRef.current = snapshot.work.id;
      }
      setSaveNotice(t("封面配置已保存到本机"));
    } catch {
      setSaveNotice(t("封面保存失败，请重试。"));
    }
  };

  const generate = async () => {
    if (!consent) {
      setGuideError(t("请先确认本次发送范围。"));
      return;
    }
    const request = buildGuideRequest(bundle, {
      style,
      targetLength: 800,
      customInstruction: instruction,
      allowedDays: new Set(dayKeys.filter((key) => !excludedDays.has(key))),
    });
    if (request.facts.length === 0) {
      setGuideError(t("没有可发送的可见文字或地点。"));
      return;
    }
    const token = generationRef.current + 1;
    generationRef.current = token;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setGenerating(true);
    setGuideError(null);
    try {
      const result = await api.generateGuide(request, controller.signal);
      if (generationRef.current === token) {
        setGuide(result);
        void persistGuide(result);
      }
    } catch (caught) {
      if (generationRef.current !== token || controller.signal.aborted) return;
      setGuideError(
        caught instanceof Error
          ? caught.message
          : t("生成失败，日志仍完整保存在本机。"),
      );
    } finally {
      if (generationRef.current === token) setGenerating(false);
    }
  };

  const cancelGeneration = () => {
    generationRef.current += 1;
    abortRef.current?.abort();
    setGenerating(false);
    setGuideError(t("已取消本次生成；原日志和编辑内容未改变。"));
  };

  const close = () => {
    generationRef.current += 1;
    abortRef.current?.abort();
    if (guide) void persistGuide(guide);
    if (tab === "cover") void persistCover();
    dismiss();
  };

  const updateSection = (
    sectionIndex: number,
    paragraphIndex: number,
    text: string,
  ) => {
    setGuide((current) => {
      if (!current) return current;
      return {
        ...current,
        sections: current.sections.map((section, index) =>
          index !== sectionIndex
            ? section
            : {
                ...section,
                paragraphs: section.paragraphs.map((paragraph, pIndex) =>
                  pIndex === paragraphIndex ? { ...paragraph, text } : paragraph,
                ),
              },
        ),
      };
    });
  };

  const guideText = guide ? guideToPlainText(guide) : "";

  return createPortal(
    <div className={`rf-creative ${closing ? "is-closing" : ""}`} role="dialog" aria-modal="true" aria-label={t("创作旅行作品")}>
      <button type="button" className="rf-creative__scrim" onClick={close} aria-label={t("关闭")} />
      <div className="rf-creative__sheet" ref={sheetRef}>
        <div className="rf-creative__handle" data-sheet-handle />
        <header className="rf-creative__head" data-sheet-drag-zone>
          <div>
            <h2>{t("创作旅行作品")}</h2>
            <p>{bundle.journal.title}</p>
          </div>
          <button type="button" onClick={close} aria-label={t("关闭")}>
            <Icon name="close" size={18} />
          </button>
        </header>

        <div className="rf-creative__tabs" role="tablist">
          <button type="button" className={tab === "guide" ? "is-active" : ""} onClick={() => setTab("guide")}>
            {t("旅行攻略")}
          </button>
          <button type="button" className={tab === "cover" ? "is-active" : ""} onClick={() => setTab("cover")}>
            {t("坐标地图封面")}
          </button>
        </div>
        {sourceStale && (
          <p className="rf-creative__stale" role="status">
            {t("来源日志内容已变化；已保存作品对应旧版本，请重新生成或重新保存。")}
          </p>
        )}
        {saveNotice && (
          <p className="rf-creative__saved" role="status" aria-live="polite">
            {saveNotice}
          </p>
        )}

        {tab === "guide" ? (
          <div className="rf-creative__body">
            {!guide ? (
              <>
                <div className="rf-creative__field">
                  <span>{t("风格")}</span>
                  <div className="rf-creative__seg">
                    {([
                      ["xiaohongshu", "小红书"],
                      ["practical", "实用攻略"],
                      ["recap", "旅行回顾"],
                      ["custom", "自定义"],
                    ] as const).map(([value, label]) => (
                      <button
                        type="button"
                        key={value}
                        className={style === value ? "is-active" : ""}
                        onClick={() => setStyle(value)}
                      >
                        {t(label)}
                      </button>
                    ))}
                  </div>
                </div>
                {style === "custom" && (
                  <label className="rf-creative__field">
                    <span>{t("写作要求")}</span>
                    <textarea
                      value={instruction}
                      onChange={(event) => setInstruction(event.target.value)}
                      maxLength={1000}
                      rows={3}
                      placeholder={t("例如：语气轻松，写给第一次来杭州的朋友")}
                    />
                  </label>
                )}
                {dayKeys.length > 0 && (
                  <div className="rf-creative__field">
                    <span>{t("发送日期")}</span>
                    <div className="rf-creative__days">
                      {dayKeys.map((dayKey) => {
                        const enabled = !excludedDays.has(dayKey);
                        return (
                          <button
                            type="button"
                            key={dayKey}
                            className={enabled ? "is-active" : ""}
                            aria-pressed={enabled}
                            onClick={() =>
                              setExcludedDays((current) => {
                                const next = new Set(current);
                                if (next.has(dayKey)) next.delete(dayKey);
                                else next.add(dayKey);
                                return next;
                              })
                            }
                          >
                            {formatDayLabel(dayKey, bundle.journal.timezoneId)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                <div className="rf-creative__facts">
                  <strong>{t("本次将发送")}</strong>
                  <span>
                    {t("仅可见文字、日期和各地点名称；不发送照片、精确坐标、地址或隐藏素材。")}
                  </span>
                </div>
                <label className="rf-creative__consent">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(event) => setConsent(event.target.checked)}
                  />
                  {t("我确认将上述最少内容发送给 AI 写作服务。")}
                </label>
                {guideError && <p className="rf-creative__error">{guideError}</p>}
                <button
                  type="button"
                  className={`rf-creative__primary ${generating ? "is-cancel" : ""}`}
                  onClick={generating ? cancelGeneration : () => void generate()}
                >
                  {generating ? t("取消生成") : t("生成攻略草稿")}
                </button>
              </>
            ) : (
              <div className="rf-creative__editor">
                <input
                  className="rf-creative__title-input"
                  value={guide.title}
                  onChange={(event) =>
                    setGuide({ ...guide, title: event.target.value })
                  }
                  aria-label={t("作品标题")}
                />
                <textarea
                  value={guide.intro}
                  onChange={(event) =>
                    setGuide({ ...guide, intro: event.target.value })
                  }
                  rows={3}
                  placeholder={t("引言")}
                />
                {guide.sections.map((section, sectionIndex) => (
                  <section key={`${section.heading}-${sectionIndex}`}>
                    <input
                      value={section.heading}
                      onChange={(event) =>
                        setGuide({
                          ...guide,
                          sections: guide.sections.map((item, index) =>
                            index === sectionIndex
                              ? { ...item, heading: event.target.value }
                              : item,
                          ),
                        })
                      }
                      aria-label={t("段落标题")}
                    />
                    {section.paragraphs.map((paragraph, paragraphIndex) => (
                      <textarea
                        key={paragraphIndex}
                        value={paragraph.text}
                        onChange={(event) =>
                          updateSection(sectionIndex, paragraphIndex, event.target.value)
                        }
                        rows={3}
                      />
                    ))}
                  </section>
                ))}
                {guide.hashtags.length > 0 && (
                  <p className="rf-creative__tags">{guide.hashtags.join(" ")}</p>
                )}
                <p className="rf-creative__notice">
                  {t("AI 只负责表达；请自行核对地点、时间和体验，手动修改不会标记为已核实事实。")}
                </p>
                {guideError && <p className="rf-creative__error">{guideError}</p>}
                <div className="rf-creative__actions">
                  <button
                    type="button"
                    onClick={async () => {
                      const ok = await copyJournalText(guideText);
                      setCopyState(ok ? "ok" : "failed");
                    }}
                  >
                    {copyState === "ok"
                      ? t("已复制")
                      : copyState === "failed"
                        ? t("复制失败")
                        : t("复制文案")}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      downloadTextFile(
                        `${safeFilename(guide.title)}.md`,
                        `# ${guide.title}\n\n${guideText.replace(/^.*\n/, "")}`,
                        "text/markdown;charset=utf-8",
                      )
                    }
                  >
                    {t("下载 Markdown")}
                  </button>
                  <button type="button" onClick={() => setGuide(null)}>
                    {t("重新生成")}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="rf-creative__body rf-creative__body--cover">
            <div className="rf-creative__cover-preview">
              <img src={coverPreview} alt={t("坐标地图封面预览")} />
            </div>
            <div className="rf-creative__cover-fields">
              <label>
                <span>{t("标题")}</span>
                <input value={coverTitle} onChange={(event) => setCoverTitle(event.target.value)} maxLength={40} />
              </label>
              <label>
                <span>{t("副标题")}</span>
                <input value={coverSubtitle} onChange={(event) => setCoverSubtitle(event.target.value)} maxLength={64} />
              </label>
              <label>
                <span>{t("比例")}</span>
                <select value={sizeIndex} onChange={(event) => setSizeIndex(Number(event.target.value))}>
                  {SIZES.map((size, index) => (
                    <option key={size.label} value={index}>
                      {size.label} · {size.width}×{size.height}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>{t("配色")}</span>
                <select value={palette} onChange={(event) => setPalette(event.target.value as CoverSpec["palette"])}>
                  <option value="warm">{t("暖象牙")}</option>
                  <option value="ocean">{t("海雾")}</option>
                  <option value="mono">{t("夜间墨")}</option>
                </select>
              </label>
              <label className="rf-creative__cover-check">
                <input type="checkbox" checked={showLegend} onChange={(event) => setShowLegend(event.target.checked)} />
                {t("显示旅程图例")}
              </label>
            </div>
            <p className="rf-creative__notice">
              {t("封面只使用本机真实记录轨迹；断开段不连接，不包含高德底图、精确坐标标签或虚构道路。")}
            </p>
            {coverNotice && <p className="rf-creative__error">{coverNotice}</p>}
            <div className="rf-creative__actions">
              <button
                type="button"
                onClick={() => {
                  void persistCover();
                  downloadSvg(safeFilename(coverTitle), coverSvg);
                }}
              >
                {t("下载 SVG")}
              </button>
              <button
                type="button"
                onClick={async () => {
                  void persistCover();
                  const ok = await downloadSvgPng(
                    safeFilename(coverTitle),
                    coverSvg,
                    coverSpec.width,
                    coverSpec.height,
                  );
                  setCoverNotice(ok ? "" : t("当前设备无法生成 PNG，请使用 SVG。"));
                }}
              >
                {t("下载 PNG")}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
