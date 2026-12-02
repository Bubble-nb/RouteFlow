import type { Stop, StopStatus } from "../../types/trip";

export interface ExecutionProgress {
  total: number;
  visited: number;
  skipped: number;
  remaining: number;
}

export function executionProgress(stops: Stop[]): ExecutionProgress {
  const visited = stops.filter((stop) => stop.status === "visited").length;
  const skipped = stops.filter((stop) => stop.status === "skipped").length;
  return {
    total: stops.length,
    visited,
    skipped,
    remaining: Math.max(0, stops.length - visited - skipped),
  };
}

export function isActionable(stop: Stop): boolean {
  return stop.status === "pending" || stop.status === "en_route";
}

/** First actionable stop, or the next one after a completed target. */
export function nextActionStop(stops: Stop[], afterId?: string | null): Stop | null {
  const actionable = stops.filter(isActionable);
  if (actionable.length === 0) return null;
  if (!afterId) return actionable[0];
  const index = stops.findIndex((stop) => stop.id === afterId);
  if (index < 0) return actionable[0];
  const ordered = [...stops.slice(index + 1), ...stops.slice(0, index + 1)];
  return ordered.find(isActionable) ?? null;
}

export function resolveActionStop(
  stops: Stop[],
  storedId: string | null | undefined,
): Stop | null {
  const stored = storedId ? stops.find((stop) => stop.id === storedId && isActionable(stop)) : null;
  return stored ?? nextActionStop(stops);
}

export function withStopStatus(stops: Stop[], stopId: string, status: StopStatus): Stop[] {
  return stops.map((stop) => (stop.id === stopId ? { ...stop, status } : stop));
}
