import { getDatabase } from "../../../database/database";
import type {
  JournalBlock,
  JournalBlockContent,
  JournalJourney,
  JournalMoment,
  Journey,
  Moment,
  MomentMedia,
  TravelJournal,
} from "../../../database/types";
import { createId } from "../../../lib/id";
import { userRepository } from "../../../repositories/userRepository";
import { dayKeyOf, resolvedTimeZone } from "../services/journalDates";
import type { JournalBundle } from "../types";

export interface CreateJournalInput {
  title?: string;
  journeyIds: string[];
  manualMomentIds?: string[];
  excludedMomentIds?: string[];
  timezoneId?: string;
}

export interface JournalPatch {
  title?: string;
  introduction?: string | null;
  conclusion?: string | null;
  status?: "draft" | "saved";
  sortMode?: "chronological" | "manual";
  cover?: TravelJournal["cover"];
  timezoneId?: string;
}

function now(): string {
  return new Date().toISOString();
}

async function listBlocks(journalId: string): Promise<JournalBlock[]> {
  const db = await getDatabase();
  const blocks = await db.getAllFromIndex("journal_blocks", "by-journalId", journalId);
  return blocks.sort((a, b) => a.sortOrder - b.sortOrder);
}

async function listJourneyLinks(journalId: string): Promise<JournalJourney[]> {
  const db = await getDatabase();
  const links = await db.getAllFromIndex("journal_journeys", "by-journalId", journalId);
  return links.sort((a, b) => a.sortOrder - b.sortOrder);
}

async function listMomentLinks(journalId: string): Promise<JournalMoment[]> {
  const db = await getDatabase();
  return db.getAllFromIndex("journal_moments", "by-journalId", journalId);
}

export const journalRepository = {
  async list(): Promise<TravelJournal[]> {
    const db = await getDatabase();
    const journals = await db.getAll("travel_journals");
    return journals.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async getById(id: string): Promise<TravelJournal | null> {
    const db = await getDatabase();
    return (await db.get("travel_journals", id)) ?? null;
  },

  async getBundle(id: string): Promise<JournalBundle | null> {
    const db = await getDatabase();
    const journal = await db.get("travel_journals", id);
    if (!journal) return null;
    const [journeyLinks, momentLinks, blocks] = await Promise.all([
      listJourneyLinks(id),
      listMomentLinks(id),
      listBlocks(id),
    ]);
    const journeys = await Promise.all(
      journeyLinks.map(async (link) => ({
        link,
        journey: (await db.get("journeys", link.journeyId)) ?? null,
      })),
    );
    const moments = await Promise.all(
      momentLinks.map(async (link) => ({
        link,
        moment: (await db.get("moments", link.momentId)) ?? null,
      })),
    );
    const mediaByMoment: Record<string, MomentMedia[]> = {};
    for (const item of moments) {
      if (!item.moment) continue;
      mediaByMoment[item.moment.id] = await db.getAllFromIndex(
        "momentMedia",
        "by-momentId",
        item.moment.id,
      );
    }
    return { journal, journeys, moments, blocks, mediaByMoment };
  },

  async createDraft(input: CreateJournalInput): Promise<TravelJournal> {
    const db = await getDatabase();
    const owner = await userRepository.getOrCreate();
    const timestamp = now();
    const timezoneId = input.timezoneId || resolvedTimeZone();
    const excluded = new Set(input.excludedMomentIds ?? []);
    const selectedJourneys: Journey[] = [];
    for (const id of [...new Set(input.journeyIds)]) {
      const journey = await db.get("journeys", id);
      if (!journey || journey.status !== "ended") {
        throw new Error("JOURNAL_SOURCE_NOT_READY");
      }
      selectedJourneys.push(journey);
    }
    if (selectedJourneys.length === 0 && (input.manualMomentIds ?? []).length === 0) {
      throw new Error("JOURNAL_EMPTY");
    }
    selectedJourneys.sort(
      (a, b) => a.startedAt.localeCompare(b.startedAt) || a.id.localeCompare(b.id),
    );

    const chosenMoments = new Map<string, { moment: Moment; origin: "journey" | "manual" }>();
    for (const journey of selectedJourneys) {
      const links = await db.getAllFromIndex("journey_moments", "by-journeyId", journey.id);
      for (const link of links) {
        if (excluded.has(link.momentId) || chosenMoments.has(link.momentId)) continue;
        const moment = await db.get("moments", link.momentId);
        if (moment && moment.status === "saved") {
          chosenMoments.set(moment.id, { moment, origin: "journey" });
        }
      }
    }
    for (const id of [...new Set(input.manualMomentIds ?? [])]) {
      if (excluded.has(id) || chosenMoments.has(id)) continue;
      const moment = await db.get("moments", id);
      if (moment && moment.status === "saved") {
        chosenMoments.set(moment.id, { moment, origin: "manual" });
      }
    }

    const pointsByDay = new Map<string, Set<string>>();
    const journeyDays = new Set<string>();
    for (const journey of selectedJourneys) {
      const points = await db.getAllFromIndex(
        "track_points",
        "by-journeyId",
        journey.id,
      );
      for (const point of points) {
        if (point.quality !== "accepted") continue;
        const key = dayKeyOf(point.observedAt, timezoneId);
        if (!key) continue;
        journeyDays.add(key);
        const set = pointsByDay.get(key) ?? new Set<string>();
        set.add(journey.id);
        pointsByDay.set(key, set);
      }
    }

    const momentsByDay = new Map<string, Moment[]>();
    for (const { moment } of chosenMoments.values()) {
      const key = dayKeyOf(moment.occurredAt, timezoneId);
      if (!key) continue;
      const list = momentsByDay.get(key) ?? [];
      list.push(moment);
      momentsByDay.set(key, list);
    }
    const allDays = [...new Set([...journeyDays, ...momentsByDay.keys()])].sort();
    if (allDays.length === 0) {
      throw new Error("JOURNAL_EMPTY");
    }

    const momentMedia = new Map<string, string[]>();
    for (const id of chosenMoments.keys()) {
      const media = await db.getAllFromIndex("momentMedia", "by-momentId", id);
      momentMedia.set(id, media.map((item) => item.id));
    }

    const blocks: JournalBlock[] = [];
    let order = 0;
    const push = (
      dayKey: string,
      content: JournalBlockContent,
    ) => {
      blocks.push({
        id: createId(),
        journalId: "",
        dayKey,
        sortOrder: order,
        content,
        visible: true,
      });
      order += 1;
    };
    allDays.forEach((dayKey, dayIndex) => {
      push(dayKey, {
        type: "heading",
        text: `Day ${dayIndex + 1}`,
      });
      const journeyIds = [...(pointsByDay.get(dayKey) ?? [])];
      if (journeyIds.length > 0) {
        push(dayKey, { type: "journey-map", journeyIds });
      }
      const dayMoments = (momentsByDay.get(dayKey) ?? []).sort(
        (a, b) => a.occurredAt.localeCompare(b.occurredAt) || a.id.localeCompare(b.id),
      );
      for (const moment of dayMoments) {
        push(dayKey, {
          type: "moment",
          momentId: moment.id,
          captionOverride: null,
          mediaIds: momentMedia.get(moment.id) ?? [],
        });
      }
    });

    const journal: TravelJournal = {
      id: createId(),
      ownerId: owner.id,
      schemaVersion: 1,
      revision: 1,
      title:
        input.title?.trim() ||
        (selectedJourneys.length === 1 ? selectedJourneys[0].title : "旅行日志"),
      introduction: null,
      conclusion: null,
      status: "draft",
      timezoneId,
      sortMode: "chronological",
      cover: { type: "auto" },
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    for (const block of blocks) block.journalId = journal.id;

    const journeyLinks: JournalJourney[] = selectedJourneys.map((journey, index) => ({
      id: createId(),
      journalId: journal.id,
      journeyId: journey.id,
      sortOrder: index,
      addedAt: timestamp,
    }));
    const momentLinks: JournalMoment[] = [...chosenMoments.values()].map(
      ({ moment, origin }) => ({
        id: createId(),
        journalId: journal.id,
        momentId: moment.id,
        origin,
        visible: true,
        addedAt: timestamp,
      }),
    );

    const tx = db.transaction(
      ["travel_journals", "journal_journeys", "journal_moments", "journal_blocks"],
      "readwrite",
    );
    await tx.objectStore("travel_journals").put(journal);
    for (const link of journeyLinks) await tx.objectStore("journal_journeys").put(link);
    for (const link of momentLinks) await tx.objectStore("journal_moments").put(link);
    for (const block of blocks) await tx.objectStore("journal_blocks").put(block);
    await tx.done;
    return journal;
  },

  async update(
    id: string,
    patch: JournalPatch,
    expectedRevision?: number,
  ): Promise<TravelJournal> {
    const db = await getDatabase();
    const journal = await db.get("travel_journals", id);
    if (!journal) throw new Error("JOURNAL_NOT_FOUND");
    if (expectedRevision !== undefined && journal.revision !== expectedRevision) {
      throw new Error("JOURNAL_REVISION_CONFLICT");
    }
    const next: TravelJournal = {
      ...journal,
      ...patch,
      title: patch.title !== undefined ? patch.title.trim().slice(0, 120) : journal.title,
      introduction:
        patch.introduction !== undefined
          ? patch.introduction?.trim() || null
          : journal.introduction,
      conclusion:
        patch.conclusion !== undefined
          ? patch.conclusion?.trim() || null
          : journal.conclusion,
      revision: journal.revision + 1,
      updatedAt: now(),
    };
    const tx = db.transaction("travel_journals", "readwrite");
    await tx.objectStore("travel_journals").put(next);
    await tx.done;
    return next;
  },

  async updateBlock(
    blockId: string,
    patch: Partial<Pick<JournalBlock, "content" | "visible" | "dayKey">>,
    expectedRevision?: number,
  ): Promise<void> {
    const db = await getDatabase();
    const block = await db.get("journal_blocks", blockId);
    if (!block) throw new Error("JOURNAL_BLOCK_NOT_FOUND");
    const journal = await db.get("travel_journals", block.journalId);
    if (!journal) throw new Error("JOURNAL_NOT_FOUND");
    if (expectedRevision !== undefined && journal.revision !== expectedRevision) {
      throw new Error("JOURNAL_REVISION_CONFLICT");
    }
    const tx = db.transaction(["journal_blocks", "travel_journals"], "readwrite");
    await tx.objectStore("journal_blocks").put({ ...block, ...patch });
    await tx.objectStore("travel_journals").put({
      ...journal,
      revision: journal.revision + 1,
      updatedAt: now(),
    });
    await tx.done;
  },

  async addTextBlock(journalId: string, dayKey: string | null, text = ""): Promise<JournalBlock> {
    const db = await getDatabase();
    const blocks = await listBlocks(journalId);
    const relevant = blocks.filter((block) => block.dayKey === dayKey);
    const insertAfter = relevant.length
      ? relevant[relevant.length - 1].sortOrder
      : blocks.length
        ? blocks[blocks.length - 1].sortOrder
        : -1;
    const block: JournalBlock = {
      id: createId(),
      journalId,
      dayKey,
      sortOrder: insertAfter + 1,
      content: { type: "text", text },
      visible: true,
    };
    const tx = db.transaction(["journal_blocks", "travel_journals"], "readwrite");
    const shifted = blocks.filter((item) => item.sortOrder > insertAfter);
    for (const item of shifted) {
      await tx.objectStore("journal_blocks").put({
        ...item,
        sortOrder: item.sortOrder + 1,
      });
    }
    await tx.objectStore("journal_blocks").put(block);
    const journal = await tx.objectStore("travel_journals").get(journalId);
    if (journal) {
      await tx.objectStore("travel_journals").put({
        ...journal,
        revision: journal.revision + 1,
        updatedAt: now(),
      });
    }
    await tx.done;
    return block;
  },

  async deleteBlock(blockId: string): Promise<void> {
    const db = await getDatabase();
    const block = await db.get("journal_blocks", blockId);
    if (!block) return;
    const tx = db.transaction(["journal_blocks", "travel_journals"], "readwrite");
    await tx.objectStore("journal_blocks").delete(blockId);
    const journal = await tx.objectStore("travel_journals").get(block.journalId);
    if (journal) {
      await tx.objectStore("travel_journals").put({
        ...journal,
        revision: journal.revision + 1,
        updatedAt: now(),
      });
    }
    await tx.done;
  },

  async reorderBlocks(journalId: string, orderedIds: string[]): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction(["journal_blocks", "travel_journals"], "readwrite");
    for (const [index, id] of orderedIds.entries()) {
      const block = await tx.objectStore("journal_blocks").get(id);
      if (block && block.journalId === journalId) {
        await tx.objectStore("journal_blocks").put({ ...block, sortOrder: index });
      }
    }
    const journal = await tx.objectStore("travel_journals").get(journalId);
    if (journal) {
      await tx.objectStore("travel_journals").put({
        ...journal,
        revision: journal.revision + 1,
        updatedAt: now(),
      });
    }
    await tx.done;
  },

  async setMomentVisible(
    journalId: string,
    momentId: string,
    visible: boolean,
  ): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction(
      ["journal_moments", "journal_blocks", "travel_journals"],
      "readwrite",
    );
    const link = await tx
      .objectStore("journal_moments")
      .get([journalId, momentId]);
    if (link) await tx.objectStore("journal_moments").put({ ...link, visible });
    const blocks = await tx
      .objectStore("journal_blocks")
      .index("by-journalId")
      .getAll(journalId);
    for (const block of blocks) {
      if (block.content.type === "moment" && block.content.momentId === momentId) {
        await tx.objectStore("journal_blocks").put({ ...block, visible });
      }
    }
    const journal = await tx.objectStore("travel_journals").get(journalId);
    if (journal) {
      await tx.objectStore("travel_journals").put({
        ...journal,
        revision: journal.revision + 1,
        updatedAt: now(),
      });
    }
    await tx.done;
  },

  async removeMoment(journalId: string, momentId: string): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction(
      ["journal_moments", "journal_blocks", "travel_journals"],
      "readwrite",
    );
    await tx.objectStore("journal_moments").delete([journalId, momentId]);
    const blocks = await tx
      .objectStore("journal_blocks")
      .index("by-journalId")
      .getAll(journalId);
    for (const block of blocks) {
      if (block.content.type === "moment" && block.content.momentId === momentId) {
        await tx.objectStore("journal_blocks").delete(block.id);
      }
    }
    const journal = await tx.objectStore("travel_journals").get(journalId);
    if (journal) {
      await tx.objectStore("travel_journals").put({
        ...journal,
        revision: journal.revision + 1,
        updatedAt: now(),
      });
    }
    await tx.done;
  },

  async addManualMoment(journalId: string, momentId: string): Promise<void> {
    const db = await getDatabase();
    const [journal, moment, existing] = await Promise.all([
      db.get("travel_journals", journalId),
      db.get("moments", momentId),
      db.get("journal_moments", [journalId, momentId]),
    ]);
    if (!journal) throw new Error("JOURNAL_NOT_FOUND");
    if (!moment || moment.status !== "saved") throw new Error("JOURNAL_SOURCE_MISSING");
    if (existing) {
      if (!existing.visible) {
        await this.setMomentVisible(journalId, momentId, true);
      }
      return;
    }
    const media = await db.getAllFromIndex("momentMedia", "by-momentId", momentId);
    const blocks = await listBlocks(journalId);
    const dayKey = dayKeyOf(moment.occurredAt, journal.timezoneId);
    const timestamp = now();
    const link: JournalMoment = {
      id: createId(),
      journalId,
      momentId,
      origin: "manual",
      visible: true,
      addedAt: timestamp,
    };
    const block: JournalBlock = {
      id: createId(),
      journalId,
      dayKey,
      sortOrder: blocks.length,
      content: {
        type: "moment",
        momentId,
        captionOverride: null,
        mediaIds: media.map((item) => item.id),
      },
      visible: true,
    };
    const tx = db.transaction(
      ["travel_journals", "journal_moments", "journal_blocks"],
      "readwrite",
    );
    await tx.objectStore("journal_moments").put(link);
    await tx.objectStore("journal_blocks").put(block);
    await tx.objectStore("travel_journals").put({
      ...journal,
      revision: journal.revision + 1,
      updatedAt: timestamp,
    });
    await tx.done;
  },

  async duplicate(id: string): Promise<TravelJournal> {
    const db = await getDatabase();
    const bundle = await this.getBundle(id);
    if (!bundle) throw new Error("JOURNAL_NOT_FOUND");
    const timestamp = now();
    const next: TravelJournal = {
      ...bundle.journal,
      id: createId(),
      revision: 1,
      title: `${bundle.journal.title} 副本`,
      status: "draft",
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    const tx = db.transaction(
      ["travel_journals", "journal_journeys", "journal_moments", "journal_blocks"],
      "readwrite",
    );
    await tx.objectStore("travel_journals").put(next);
    for (const { link } of bundle.journeys) {
      await tx.objectStore("journal_journeys").put({
        ...link,
        id: createId(),
        journalId: next.id,
        addedAt: timestamp,
      });
    }
    for (const { link } of bundle.moments) {
      await tx.objectStore("journal_moments").put({
        ...link,
        id: createId(),
        journalId: next.id,
        addedAt: timestamp,
      });
    }
    for (const block of bundle.blocks) {
      await tx.objectStore("journal_blocks").put({
        ...block,
        id: createId(),
        journalId: next.id,
      });
    }
    await tx.done;
    return next;
  },

  async delete(id: string): Promise<void> {
    const db = await getDatabase();
    const tx = db.transaction(
      ["travel_journals", "journal_journeys", "journal_moments", "journal_blocks"],
      "readwrite",
    );
    const journeyLinks = await tx
      .objectStore("journal_journeys")
      .index("by-journalId")
      .getAll(id);
    for (const link of journeyLinks) {
      await tx.objectStore("journal_journeys").delete([id, link.journeyId]);
    }
    const momentLinks = await tx
      .objectStore("journal_moments")
      .index("by-journalId")
      .getAll(id);
    for (const link of momentLinks) {
      await tx.objectStore("journal_moments").delete([id, link.momentId]);
    }
    const blocks = await tx
      .objectStore("journal_blocks")
      .index("by-journalId")
      .getAll(id);
    for (const block of blocks) {
      await tx.objectStore("journal_blocks").delete(block.id);
    }
    await tx.objectStore("travel_journals").delete(id);
    await tx.done;
  },

  async listByJourney(journeyId: string): Promise<string[]> {
    const db = await getDatabase();
    const links = await db.getAllFromIndex(
      "journal_journeys",
      "by-journeyId",
      journeyId,
    );
    return [...new Set(links.map((link) => link.journalId))];
  },

  async listByMoment(momentId: string): Promise<string[]> {
    const db = await getDatabase();
    const links = await db.getAllFromIndex("journal_moments", "by-momentId", momentId);
    return [...new Set(links.map((link) => link.journalId))];
  },
};
