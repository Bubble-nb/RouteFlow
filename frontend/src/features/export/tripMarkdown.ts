import { formatDateRange, MODE_LABEL } from "../../lib/format";
import type { Trip } from "../../types/trip";

export function tripToMarkdown(trip: Trip): string {
  const lines: string[] = [`# ${trip.title}`, ""];

  const meta = [
    trip.cities.length > 0 ? trip.cities.join(" · ") : null,
    formatDateRange(trip.startDate, trip.endDate) || null,
    `${trip.days.reduce((sum, day) => sum + day.stops.length, 0)} 站`,
  ].filter(Boolean);
  if (meta.length > 0) lines.push(meta.join(" · "), "");

  trip.days.forEach((day) => {
    const title = day.title || `Day ${day.dayNumber}`;
    lines.push(`## Day ${day.dayNumber} · ${title}`);
    if (day.date) lines.push(`> ${day.date}`);
    lines.push("");
    day.stops.forEach((stop, index) => {
      const detail = [
        stop.arrivalTime,
        stop.stayMinutes !== null ? `停留 ${stop.stayMinutes} 分钟` : null,
        MODE_LABEL[stop.transportToNext],
      ]
        .filter(Boolean)
        .join(" · ");
      lines.push(`${index + 1}. **${stop.name}**${detail ? ` — ${detail}` : ""}`);
      if (stop.address) lines.push(`   ${stop.address}`);
      if (stop.notes) lines.push(`   ${stop.notes}`);
    });
    if (day.stops.length === 0) lines.push("_这一天还没有地点。_");
    lines.push("");
  });

  if (trip.unassignedStops.length > 0) {
    lines.push("## 未分配地点", "");
    trip.unassignedStops.forEach((stop) => {
      lines.push(`- ${stop.name}${stop.address ? ` — ${stop.address}` : ""}`);
    });
    lines.push("");
  }

  lines.push("---", "由 RouteFlow 导出");
  return lines.join("\n");
}

export function downloadText(filename: string, text: string, type = "text/markdown"): void {
  const blob = new Blob([text], { type: `${type};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}
