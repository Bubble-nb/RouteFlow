import type { PoiCandidate } from "../types/api";

export type MatchState = "matched" | "ambiguous" | "unmatched";

export interface MatchDecision {
  state: MatchState;
  recommended: PoiCandidate | null;
  ranked: PoiCandidate[];
  score: number;
}

export function normalizePoiName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\s·,，.。()（）[\]【】\-—–_]/g, "")
    .replace(/景区|景点|风景区|博物馆馆/g, "");
}

function cityMatches(city: string | null, candidateCity: string | null): boolean {
  if (!city || !candidateCity) return false;
  return candidateCity.includes(city) || city.includes(candidateCity);
}

function candidateScore(originalName: string, city: string | null, candidate: PoiCandidate): number {
  const target = normalizePoiName(originalName);
  const name = normalizePoiName(candidate.name);
  let score = 0;

  if (name === target) score += 100;
  else if (name.startsWith(target) || target.startsWith(name)) score += 72;
  else if (name.includes(target) || target.includes(name)) score += 48;
  else score += 8;

  if (cityMatches(city, candidate.city)) score += 30;
  if (candidate.address && normalizePoiName(candidate.address).includes(target)) score += 10;
  return score;
}

export function rankCandidates(
  originalName: string,
  city: string | null,
  candidates: PoiCandidate[],
): { candidate: PoiCandidate; score: number }[] {
  return candidates
    .map((candidate, index) => ({
      candidate,
      score: candidateScore(originalName, city, candidate) + Math.max(0, 6 - index),
    }))
    .sort((left, right) => right.score - left.score);
}

/**
 * Recommend a clearly unique exact match; otherwise require a human choice.
 * Search order is only a tie-breaker, never presented as a probability.
 */
export function choosePoiMatch(
  originalName: string,
  city: string | null,
  candidates: PoiCandidate[],
): MatchDecision {
  if (candidates.length === 0) {
    return { state: "unmatched", recommended: null, ranked: [], score: 0 };
  }

  const ranked = rankCandidates(originalName, city, candidates);
  const top = ranked[0];
  const target = normalizePoiName(originalName);
  const exact = ranked.filter((item) => normalizePoiName(item.candidate.name) === target);

  if (exact.length === 1) {
    return { state: "matched", recommended: exact[0].candidate, ranked: ranked.map((item) => item.candidate), score: exact[0].score };
  }

  const cityExact = exact.filter((item) => cityMatches(city, item.candidate.city));
  if (exact.length > 0 && cityExact.length === 1) {
    return {
      state: "matched",
      recommended: cityExact[0].candidate,
      ranked: ranked.map((item) => item.candidate),
      score: cityExact[0].score,
    };
  }

  return {
    state: "ambiguous",
    recommended: top.candidate,
    ranked: ranked.map((item) => item.candidate),
    score: top.score,
  };
}
