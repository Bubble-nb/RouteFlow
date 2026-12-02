const DAY_MS = 86_400_000;
const RELATIVE_DAYS = ["", "昨天", "两天前", "三天前"];

function two(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * Xiaohongshu-style comment timestamps:
 * 今天 10:31 / 昨天 10:33 / 两天前 10:34 / 三天前 10:36, then calendar dates.
 * Three days is the last relative label; older posts show month/day + time,
 * and posts from a previous year include the year. "Today" is decided by the
 * local calendar day, not a rolling 24 hours.
 */
export function formatCommentTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dateStart = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const dayDiff = Math.round((todayStart.getTime() - dateStart.getTime()) / DAY_MS);
  const clock = `${two(date.getHours())}:${two(date.getMinutes())}`;

  if (dayDiff <= 0) return `今天 ${clock}`;
  if (dayDiff <= 3) return `${RELATIVE_DAYS[dayDiff]} ${clock}`;
  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${clock}`;
  }
  return `${date.getFullYear()} 年 ${date.getMonth() + 1} 月 ${date.getDate()} 日 ${clock}`;
}
