export const TRAVELER_LEVELS = [
  "初见者",
  "漫游者",
  "留痕者",
  "探索者",
  "寻迹者",
  "远行者",
] as const;

export function travelerLevelName(level: number | null | undefined): string {
  const index = Math.max(1, Math.min(TRAVELER_LEVELS.length, level ?? 1)) - 1;
  return TRAVELER_LEVELS[index];
}
