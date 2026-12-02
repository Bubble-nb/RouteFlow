import type {
  JournalBlock,
  JournalJourney,
  JournalMoment,
  Journey,
  Moment,
  MomentMedia,
  TravelJournal,
} from "../../database/types";

export interface JournalBundle {
  journal: TravelJournal;
  journeys: Array<{ link: JournalJourney; journey: Journey | null }>;
  moments: Array<{ link: JournalMoment; moment: Moment | null }>;
  blocks: JournalBlock[];
  mediaByMoment: Record<string, MomentMedia[]>;
}

export interface JournalListItem {
  journal: TravelJournal;
  journeyCount: number;
  momentCount: number;
  dateFrom: string | null;
  dateTo: string | null;
  coverMediaId: string | null;
}

export interface JournalStats {
  journeyCount: number;
  momentCount: number;
  photoCount: number;
  dayCount: number;
  dateFrom: string | null;
  dateTo: string | null;
  distanceMeters: number;
  gapCount: number;
  photoCoverId: string | null;
}
