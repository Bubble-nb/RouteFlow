import type { JournalBundle } from "../../journals/types";
import type { JournalTrackSeries } from "../../journals/components/JournalMap";

function stableMaterial(
  bundle: JournalBundle,
  series: JournalTrackSeries[],
): string {
  const blocks = [...bundle.blocks]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((block) => ({
      id: block.id,
      dayKey: block.dayKey,
      visible: block.visible,
      content: block.content,
    }));
  const moments = [...bundle.moments]
    .sort((a, b) => a.link.momentId.localeCompare(b.link.momentId))
    .map(({ link, moment }) => ({
      id: link.momentId,
      visible: link.visible,
      text: moment?.text ?? null,
      occurredAt: moment?.occurredAt ?? null,
      place: moment?.location?.placeName ?? null,
      mediaIds: moment?.mediaIds ?? [],
    }));
  const tracks = series.map((item) => ({
    journeyId: item.journeyId,
    points: item.points
      .filter((point) => point.quality === "accepted")
      .map((point) => [
        point.id,
        point.segmentId,
        point.display?.longitude ?? null,
        point.display?.latitude ?? null,
      ]),
  }));
  return JSON.stringify({
    title: bundle.journal.title,
    timezoneId: bundle.journal.timezoneId,
    blocks,
    moments,
    tracks,
  });
}

function fallbackHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a-${(hash >>> 0).toString(16)}`;
}

export async function sourceFingerprint(
  bundle: JournalBundle,
  series: JournalTrackSeries[],
): Promise<string> {
  const material = stableMaterial(bundle, series);
  try {
    if (crypto.subtle) {
      const digest = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(material),
      );
      return [...new Uint8Array(digest)]
        .map((byte) => byte.toString(16).padStart(2, "0"))
        .join("");
    }
  } catch {
    // Fall through to a deterministic local hash.
  }
  return fallbackHash(material);
}
