import { getDatabase } from "../../../database/database";
import type { TrackPoint } from "../../../database/types";
import { haversineMeters } from "../../journey/services/geo";
import { dayKeyOf } from "./journalDates";
import type { JournalBundle, JournalStats } from "../types";

function addRange(
  range: { from: string | null; to: string | null },
  iso: string | null | undefined,
) {
  if (!iso) return;
  if (!range.from || iso < range.from) range.from = iso;
  if (!range.to || iso > range.to) range.to = iso;
}

function distanceForPoints(points: TrackPoint[]): number {
  const grouped = new Map<string, TrackPoint[]>();
  for (const point of points) {
    if (point.quality !== "accepted" || !point.display) continue;
    const list = grouped.get(point.segmentId) ?? [];
    list.push(point);
    grouped.set(point.segmentId, list);
  }
  let total = 0;
  for (const list of grouped.values()) {
    list.sort((a, b) => a.seq - b.seq);
    let previous: TrackPoint | null = null;
    for (const point of list) {
      if (previous?.display && point.display) {
        total += haversineMeters(previous.display, point.display);
      }
      previous = point;
    }
  }
  return total;
}

export async function computeJournalStats(bundle: JournalBundle): Promise<JournalStats> {
  const db = await getDatabase();
  const range: { from: string | null; to: string | null } = { from: null, to: null };
  const days = new Set<string>();
  let distanceMeters = 0;
  let gapCount = 0;
  const visibleMoments = new Set<string>();
  const photoIds = new Set<string>();
  let autoCoverId: string | null = null;

  const blockVisible = new Map(
    bundle.blocks.map((block) => [block.id, block.visible] as const),
  );
  const momentVisibility = new Map(
    bundle.moments.map(({ link }) => [link.momentId, link.visible] as const),
  );

  for (const { link, journey } of bundle.journeys) {
    if (!journey || journey.status === "deleted") continue;
    addRange(range, journey.startedAt);
    addRange(range, journey.endedAt);
    void link;
    const [points, gaps] = await Promise.all([
      db.getAllFromIndex("track_points", "by-journeyId", journey.id),
      db.getAllFromIndex("journey_gaps", "by-journeyId", journey.id),
    ]);
    distanceMeters += distanceForPoints(points);
    gapCount += gaps.length;
    for (const point of points) {
      if (!point.display || point.quality !== "accepted") continue;
      const key = dayKeyOf(point.observedAt, bundle.journal.timezoneId);
      if (key) days.add(key);
    }
  }

  for (const { link, moment } of bundle.moments) {
    if (!moment || !link.visible) continue;
    addRange(range, moment.occurredAt);
    const key = dayKeyOf(moment.occurredAt, bundle.journal.timezoneId);
    if (key) days.add(key);
  }

  for (const block of bundle.blocks) {
    if (!blockVisible.get(block.id)) continue;
    if (block.content.type !== "moment") continue;
    if (!momentVisibility.get(block.content.momentId)) continue;
    visibleMoments.add(block.content.momentId);
    for (const mediaId of block.content.mediaIds) {
      if (!photoIds.has(mediaId)) {
        photoIds.add(mediaId);
        autoCoverId ??= mediaId;
      }
    }
  }

  let coverMediaId = autoCoverId;
  const cover = bundle.journal.cover;
  if (cover.type === "media") {
    const exists = Object.values(bundle.mediaByMoment)
      .flat()
      .some((media) => media.id === cover.mediaId);
    coverMediaId = exists ? cover.mediaId : autoCoverId;
  } else if (cover.type === "text") {
    coverMediaId = null;
  }

  return {
    journeyCount: bundle.journeys.filter(
      (item) => item.journey && item.journey.status !== "deleted",
    ).length,
    momentCount: visibleMoments.size,
    photoCount: photoIds.size,
    dayCount: days.size,
    dateFrom: range.from,
    dateTo: range.to,
    distanceMeters,
    gapCount,
    photoCoverId: coverMediaId,
  };
}
