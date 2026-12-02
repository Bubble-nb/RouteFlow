export type GuideStyle = "xiaohongshu" | "practical" | "recap" | "custom";

export interface GuideFact {
  ref: string;
  day: string | null;
  place: string | null;
  text: string | null;
  sourceKind: "user_note" | "recorded_location" | "manual_location" | "planned";
}

export interface GuideRequest {
  requestId: string;
  style: GuideStyle;
  language: string;
  targetLength: number;
  customInstruction: string | null;
  facts: GuideFact[];
  warnings: string[];
}

export interface GuideParagraph {
  text: string;
  kind: "recorded" | "suggestion";
  factRefs: string[];
}

export interface GuideSection {
  heading: string;
  paragraphs: GuideParagraph[];
}

export interface GuideResult {
  title: string;
  intro: string;
  sections: GuideSection[];
  hashtags: string[];
  warnings: string[];
}

export type CoverTemplate = "coordinate-atlas" | "mono";
export type CoverPalette = "warm" | "ocean" | "mono";

export interface CoverSpec {
  template: CoverTemplate;
  width: number;
  height: number;
  title: string;
  subtitle: string | null;
  showDateRange: boolean;
  showLegend: boolean;
  showScale: boolean;
  palette: CoverPalette;
  privacy: { hideExactCoordinates: boolean; trimEndpointsMeters: number };
  rendererVersion: number;
}
