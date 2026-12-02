import type { JournalBundle, JournalStats } from "../types";
import { formatDateRange, formatTime } from "./journalDates";

function visibleBundle(bundle: JournalBundle): JournalBundle {
  const visibleMoments = new Map(
    bundle.moments
      .filter(({ link, moment }) => link.visible && moment)
      .map(({ link, moment }) => [link.momentId, { link, moment }] as const),
  );
  return {
    ...bundle,
    moments: [...visibleMoments.values()],
    blocks: bundle.blocks.filter((block) => {
      if (!block.visible) return false;
      if (block.content.type === "moment") {
        return visibleMoments.has(block.content.momentId);
      }
      return true;
    }),
  };
}

function momentText(bundle: JournalBundle, momentId: string): string {
  const item = bundle.moments.find(({ link }) => link.momentId === momentId);
  return item?.moment?.text?.trim() || "";
}

export function journalToPlainText(
  bundle: JournalBundle,
  stats: JournalStats,
): string {
  const visible = visibleBundle(bundle);
  const lines: string[] = [visible.journal.title, ""];
  const range = formatDateRange(stats.dateFrom, stats.dateTo, visible.journal.timezoneId);
  lines.push(range);
  if (stats.journeyCount) {
    lines.push(
      `${stats.journeyCount} 段旅程 · ${stats.momentCount} 条记录 · ${stats.photoCount} 张照片`,
    );
  }
  lines.push("");
  if (visible.journal.introduction) {
    lines.push(visible.journal.introduction, "");
  }
  for (const block of visible.blocks) {
    const content = block.content;
    if (content.type === "heading") {
      lines.push("", content.text, "");
    } else if (content.type === "text") {
      if (content.text.trim()) lines.push(content.text.trim(), "");
    } else if (content.type === "moment") {
      const item = visible.moments.find(({ link }) => link.momentId === content.momentId);
      if (!item?.moment) continue;
      const text =
        content.captionOverride === null
          ? momentText(visible, content.momentId)
          : content.captionOverride.trim();
      const time = formatTime(item.moment.occurredAt, visible.journal.timezoneId);
      lines.push(`[${time}]${text ? ` ${text}` : ""}`);
      if (content.mediaIds.length > 0) {
        lines.push(`（${content.mediaIds.length} 张照片保存在 RouteFlow 本机）`);
      }
    }
  }
  if (visible.journal.conclusion) {
    lines.push("", visible.journal.conclusion);
  }
  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trim()}\n`;
}

export function journalToMarkdown(
  bundle: JournalBundle,
  stats: JournalStats,
): string {
  const visible = visibleBundle(bundle);
  const lines: string[] = [`# ${visible.journal.title}`, ""];
  lines.push(`_${formatDateRange(stats.dateFrom, stats.dateTo, visible.journal.timezoneId)}_`);
  lines.push("");
  if (stats.journeyCount) {
    lines.push(
      `${stats.journeyCount} 段旅程 · ${stats.momentCount} 条记录 · ${stats.photoCount} 张照片`,
    );
    lines.push("");
  }
  if (visible.journal.introduction) {
    lines.push(visible.journal.introduction, "");
  }
  for (const block of visible.blocks) {
    const content = block.content;
    if (content.type === "heading") {
      lines.push("", `## ${content.text}`, "");
    } else if (content.type === "text") {
      if (content.text.trim()) lines.push(content.text.trim(), "");
    } else if (content.type === "moment") {
      const item = visible.moments.find(({ link }) => link.momentId === content.momentId);
      if (!item?.moment) continue;
      const text =
        content.captionOverride === null
          ? momentText(visible, content.momentId)
          : content.captionOverride.trim();
      const time = formatTime(item.moment.occurredAt, visible.journal.timezoneId);
      lines.push(`**${time}**${text ? ` — ${text}` : ""}`);
      if (content.mediaIds.length > 0) {
        lines.push(`*(${content.mediaIds.length} 张照片保存在本机 RouteFlow 中)*`);
      }
      lines.push("");
    }
  }
  if (visible.journal.conclusion) {
    lines.push("---", "", visible.journal.conclusion);
  }
  return `${lines.join("\n").replace(/\n{3,}/g, "\n\n").trim()}\n`;
}

export function journalToJson(
  bundle: JournalBundle,
  stats: JournalStats,
): string {
  return JSON.stringify(
    {
      app: "RouteFlow",
      kind: "journal",
      exportedAt: new Date().toISOString(),
      schemaVersion: bundle.journal.schemaVersion,
      journal: bundle.journal,
      stats,
      journeys: bundle.journeys,
      moments: bundle.moments.map((item) => ({
        link: item.link,
        moment: item.moment,
        media: bundle.mediaByMoment[item.link.momentId] ?? [],
      })),
      blocks: bundle.blocks,
      note: "图片与轨迹二进制不在此文件中；完整恢复请使用 RouteFlow 工作区备份。",
    },
    null,
    2,
  );
}

export function downloadTextFile(
  filename: string,
  content: string,
  mimeType = "text/plain;charset=utf-8",
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 8000);
}

export async function copyJournalText(content: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(content);
      return true;
    }
  } catch {
    // Fall back to a selected textarea below.
  }
  const textarea = document.createElement("textarea");
  textarea.value = content;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  textarea.style.left = "-9999px";
  document.body.appendChild(textarea);
  textarea.select();
  const copied = document.execCommand("copy");
  textarea.remove();
  return copied;
}
