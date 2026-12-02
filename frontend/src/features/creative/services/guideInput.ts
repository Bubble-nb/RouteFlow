import type { JournalBundle } from "../../journals/types";
import type { GuideFact, GuideRequest, GuideStyle } from "../types";
import { createId } from "../../../lib/id";

export interface GuideOptions {
  style: GuideStyle;
  targetLength: number;
  customInstruction: string;
  /** Day keys the user explicitly allows. Undated notes are always included. */
  allowedDays?: ReadonlySet<string>;
}

/**
 * Build the minimized AI DTO from visible journal content only.
 * Photos, exact coordinates, addresses and hidden blocks never enter.
 */
export function buildGuideRequest(
  bundle: JournalBundle,
  options: GuideOptions,
): GuideRequest {
  const visibleMomentIds = new Set(
    bundle.moments
      .filter(({ link, moment }) => link.visible && moment?.status === "saved")
      .map(({ link }) => link.momentId),
  );
  const facts: GuideFact[] = [];
  let refIndex = 1;
  const nextRef = () => `F${String(refIndex++).padStart(3, "0")}`;

  for (const block of bundle.blocks) {
    if (!block.visible) continue;
    if (
      block.dayKey &&
      options.allowedDays &&
      !options.allowedDays.has(block.dayKey)
    ) {
      continue;
    }
    if (block.content.type === "heading") continue;
    if (block.content.type === "journey-map") continue;
    if (block.content.type === "text") {
      const text = block.content.text.trim();
      if (text) {
        facts.push({
          ref: nextRef(),
          day: block.dayKey,
          place: null,
          text,
          sourceKind: "user_note",
        });
      }
      continue;
    }
    const momentId = block.content.momentId;
    if (!visibleMomentIds.has(momentId)) continue;
    const entry = bundle.moments.find(({ link }) => link.momentId === momentId);
    if (!entry?.moment) continue;
    const caption =
      block.content.captionOverride === null
        ? entry.moment.text
        : block.content.captionOverride;
    const text = caption?.trim() || null;
    const place = entry.moment.location?.placeName ?? null;
    if (!text && !place) continue;
    facts.push({
      ref: nextRef(),
      day: block.dayKey,
      place,
      text,
      sourceKind: entry.moment.location ? "recorded_location" : "user_note",
    });
  }

  return {
    requestId: createId(),
    style: options.style,
    language: "zh-CN",
    targetLength: options.targetLength,
    customInstruction:
      options.style === "custom" ? options.customInstruction.trim() || null : null,
    facts,
    warnings: [],
  };
}

export function guideToPlainText(result: {
  title: string;
  intro: string;
  sections: Array<{ heading: string; paragraphs: Array<{ text: string }> }>;
  hashtags: string[];
}): string {
  const lines = [result.title, ""];
  if (result.intro) lines.push(result.intro, "");
  for (const section of result.sections) {
    lines.push(`## ${section.heading}`, "");
    for (const paragraph of section.paragraphs) lines.push(paragraph.text, "");
  }
  if (result.hashtags.length) lines.push(result.hashtags.join(" "));
  return lines.join("\n").trim() + "\n";
}
