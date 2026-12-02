import type { IconName } from "../components/Icon";
import { getLanguage } from "../stores/settingsStore";
import type { TransportMode, Trip } from "../types/trip";

export const MODE_LABEL: Record<TransportMode, string> = {
  walking: "步行",
  cycling: "骑行",
  driving: "驾车",
  transit: "公交",
  unknown: "未定",
};

export const MODE_ICON: Record<TransportMode, IconName> = {
  walking: "walk",
  cycling: "bike",
  driving: "car",
  transit: "transit",
  unknown: "walk",
};

export function formatDistance(meters: number | null | undefined): string {
  if (meters == null) return "—";
  return meters >= 1000 ? `${(meters / 1000).toFixed(1)} km` : `${Math.round(meters)} m`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null) return "—";
  const minutes = Math.round(seconds / 60);
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (getLanguage() === "en") return rest ? `${hours} h ${rest} min` : `${hours} h`;
    return rest ? `${hours} 小时 ${rest} 分` : `${hours} 小时`;
  }
  return getLanguage() === "en" ? `${minutes} min` : `${minutes} 分钟`;
}

export function formatDayTitle(dayNumber: number): string {
  return getLanguage() === "en" ? `Day ${dayNumber}` : `第 ${dayNumber} 天`;
}

export function stopUnit(count: number): string {
  return getLanguage() === "en" ? (count === 1 ? "stop" : "stops") : "站";
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "";
  if (getLanguage() === "en") {
    return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date);
  }
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

export function formatDateRange(
  start: string | null | undefined,
  end: string | null | undefined,
): string {
  if (!start && !end) return "";
  if (start && end && start !== end) {
    return `${formatShortDate(start)} – ${formatShortDate(end)}`;
  }
  return formatShortDate(start ?? end);
}

export function formatToday(): string {
  const date = new Date();
  if (getLanguage() === "en") {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      weekday: "short",
    }).format(date);
  }
  const weekdays = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
  return `${date.getMonth() + 1}月${date.getDate()}日 · ${weekdays[date.getDay()]}`;
}

export function isoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00`);
  date.setDate(date.getDate() + days);
  return isoDate(date);
}

export function totalStops(trip: Trip): number {
  return trip.days.reduce((sum, day) => sum + day.stops.length, 0);
}

export function visitedStops(trip: Trip): number {
  return trip.days.reduce(
    (sum, day) => sum + day.stops.filter((stop) => stop.status === "visited").length,
    0,
  );
}
