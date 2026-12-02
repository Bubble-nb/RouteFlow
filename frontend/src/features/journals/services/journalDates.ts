export function resolvedTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Shanghai";
  } catch {
    return "Asia/Shanghai";
  }
}

export function dayKeyOf(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function formatDayLabel(dayKey: string, timeZone: string): string {
  if (!dayKey) return "日期未知";
  const date = new Date(`${dayKey}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return dayKey;
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    month: "long",
    day: "numeric",
    weekday: "short",
  }).format(date);
}

export function formatTime(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export function formatDateRange(
  from: string | null,
  to: string | null,
  timeZone: string,
): string {
  if (!from) return "还没有记录日期";
  const fromDate = new Date(from);
  if (Number.isNaN(fromDate.getTime())) return "还没有记录日期";
  const toDate = to ? new Date(to) : null;
  const sameYear =
    !toDate ||
    Number.isNaN(toDate.getTime()) ||
    fromDate.getFullYear() === toDate.getFullYear();
  const options: Intl.DateTimeFormatOptions =
    from.slice(0, 10) === to?.slice(0, 10)
      ? { timeZone, year: sameYear ? undefined : "numeric", month: "long", day: "numeric" }
      : { timeZone, year: sameYear ? undefined : "numeric", month: "short", day: "numeric" };
  const start = new Intl.DateTimeFormat("zh-CN", options).format(fromDate);
  if (!toDate || Number.isNaN(toDate.getTime())) return start;
  return `${start} – ${new Intl.DateTimeFormat("zh-CN", options).format(toDate)}`;
}

export function dayKeysBetween(
  journeyStartedAt: string | null,
  journeyEndedAt: string | null,
  timeZone: string,
): string[] {
  if (!journeyStartedAt) return [];
  const start = new Date(journeyStartedAt);
  const end = new Date(journeyEndedAt ?? journeyStartedAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return [];
  const keys: string[] = [];
  const cursor = new Date(start);
  cursor.setUTCHours(12, 0, 0, 0);
  const limit = Math.min(40, Math.ceil((end.getTime() - start.getTime()) / 86400000) + 2);
  for (let index = 0; index < limit; index += 1) {
    const key = dayKeyOf(cursor.toISOString(), timeZone);
    if (key && keys[keys.length - 1] !== key) keys.push(key);
    if (cursor.getTime() > end.getTime()) break;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return keys;
}
