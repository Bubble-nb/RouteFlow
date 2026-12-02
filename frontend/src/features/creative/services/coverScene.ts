import type { TrackPoint } from "../../../database/types";
import type { JournalTrackSeries } from "../../journals/components/JournalMap";
import type { CoverSpec } from "../types";

const COLORS = ["#267BFF", "#7C5CE5", "#149E9B", "#DE8A3A", "#D34F83", "#4D9C62"];
const EARTH_RADIUS = 6371008.8;

interface Projected {
  x: number;
  y: number;
}

interface Segment {
  points: Projected[];
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function palette(spec: CoverSpec) {
  if (spec.template === "mono" || spec.palette === "mono") {
    return {
      background: "#111820",
      grid: "#263442",
      text: "#F3F5F7",
      secondary: "#A7B1BC",
      route: COLORS[0],
    };
  }
  if (spec.palette === "ocean") {
    return {
      background: "#EDF4F6",
      grid: "#C9D8DC",
      text: "#16333B",
      secondary: "#496B74",
      route: COLORS[0],
    };
  }
  return {
    background: "#F5F2EA",
    grid: "#DCD9D0",
    text: "#25313B",
    secondary: "#68737B",
    route: COLORS[0],
  };
}

function projectedSegments(points: TrackPoint[], width: number, height: number, padding: number) {
  const valid = points.filter((point) => point.quality === "accepted" && point.display);
  if (valid.length === 0) return [] as Segment[];
  const lat0 =
    valid.reduce((sum, point) => sum + (point.display?.latitude ?? 0), 0) / valid.length;
  const lon0 =
    valid.reduce((sum, point) => sum + (point.display?.longitude ?? 0), 0) / valid.length;
  const projected = valid.map((point) => {
    const longitude = point.display?.longitude ?? 0;
    const latitude = point.display?.latitude ?? 0;
    return {
      segmentId: point.segmentId,
      x:
        EARTH_RADIUS *
        ((longitude - lon0) * Math.PI / 180) *
        Math.cos((lat0 * Math.PI) / 180),
      y: EARTH_RADIUS * ((latitude - lat0) * Math.PI / 180),
    };
  });
  const xs = projected.map((point) => point.x);
  const ys = projected.map((point) => point.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(maxX - minX, 1);
  const spanY = Math.max(maxY - minY, 1);
  const scale = Math.min((width - padding * 2) / spanX, (height - padding * 2) / spanY);
  const offsetX = (width - spanX * scale) / 2;
  const offsetY = (height - spanY * scale) / 2;
  const groups = new Map<string, Projected[]>();
  for (const point of projected) {
    const list = groups.get(point.segmentId) ?? [];
    list.push({
      x: offsetX + (point.x - minX) * scale,
      y: height - (offsetY + (point.y - minY) * scale),
    });
    groups.set(point.segmentId, list);
  }
  return [...groups.values()].map((points) => ({ points }));
}

export function buildCoverSvg(spec: CoverSpec, series: JournalTrackSeries[]): string {
  const colors = palette(spec);
  const hasTrack = series.some((item) =>
    item.points.some((point) => point.quality === "accepted" && point.display),
  );
  const top = 130;
  const bottom = spec.showLegend ? 170 : 110;
  const mapHeight = spec.height - top - bottom;
  const svg: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${spec.width} ${spec.height}" width="${spec.width}" height="${spec.height}">`,
    `<rect width="${spec.width}" height="${spec.height}" fill="${colors.background}"/>`,
  ];
  const gridStep = Math.max(48, Math.round(spec.width / 16));
  for (let x = gridStep; x < spec.width; x += gridStep) {
    svg.push(`<line x1="${x}" y1="0" x2="${x}" y2="${spec.height}" stroke="${colors.grid}" stroke-width="1" opacity=".55"/>`);
  }
  for (let y = gridStep; y < spec.height; y += gridStep) {
    svg.push(`<line x1="0" y1="${y}" x2="${spec.width}" y2="${y}" stroke="${colors.grid}" stroke-width="1" opacity=".55"/>`);
  }

  svg.push(`<text x="64" y="72" fill="${colors.secondary}" font-size="20" font-family="system-ui,-apple-system,sans-serif" letter-spacing="4">ROUTEFLOW / TRAVEL JOURNAL</text>`);
  svg.push(`<text x="64" y="122" fill="${colors.text}" font-size="46" font-family="system-ui,-apple-system,sans-serif" font-weight="500">${escapeXml(spec.title.slice(0, 28))}</text>`);
  if (spec.subtitle) {
    svg.push(`<text x="64" y="154" fill="${colors.secondary}" font-size="20" font-family="system-ui,-apple-system,sans-serif">${escapeXml(spec.subtitle.slice(0, 56))}</text>`);
  }

  if (hasTrack) {
    series.forEach((item, index) => {
      const color = COLORS[index % COLORS.length];
      const segments = projectedSegments(item.points, spec.width, mapHeight, 80);
      for (const segment of segments) {
        if (segment.points.length === 1) {
          const point = segment.points[0];
          svg.push(`<circle cx="${point.x.toFixed(1)}" cy="${(point.y + top).toFixed(1)}" r="7" fill="${color}" stroke="${colors.background}" stroke-width="4"/>`);
          continue;
        }
        const d = segment.points
          .map((point, pointIndex) => `${pointIndex === 0 ? "M" : "L"}${point.x.toFixed(1)} ${(point.y + top).toFixed(1)}`)
          .join(" ");
        svg.push(`<path d="${d}" fill="none" stroke="${colors.background}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/>`);
        svg.push(`<path d="${d}" fill="none" stroke="${color}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`);
      }
    });
  } else {
    svg.push(`<text x="${spec.width / 2}" y="${top + mapHeight / 2}" text-anchor="middle" fill="${colors.secondary}" font-size="22" font-family="system-ui,-apple-system,sans-serif">这次日志没有可用的真实轨迹</text>`);
  }

  if (spec.showLegend) {
    let x = 64;
    const y = spec.height - 94;
    series.forEach((item, index) => {
      const color = COLORS[index % COLORS.length];
      svg.push(`<circle cx="${x + 7}" cy="${y - 6}" r="7" fill="${color}"/>`);
      svg.push(`<text x="${x + 22}" y="${y}" fill="${colors.text}" font-size="18" font-family="system-ui,-apple-system,sans-serif">${escapeXml(item.title.slice(0, 16))}</text>`);
      x += Math.min(280, 60 + item.title.length * 20);
    });
  }
  svg.push(`<text x="64" y="${spec.height - 42}" fill="${colors.secondary}" font-size="17" font-family="system-ui,-apple-system,sans-serif">实际记录轨迹示意 · 非导航地图</text>`);
  svg.push("</svg>");
  return svg.join("");
}

export function downloadSvg(name: string, svg: string): void {
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `${name}.svg`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 6000);
}

export async function downloadSvgPng(
  name: string,
  svg: string,
  width: number,
  height: number,
): Promise<boolean> {
  try {
    const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("SVG render failed"));
      image.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas unavailable");
    context.drawImage(image, 0, 0, width, height);
    URL.revokeObjectURL(url);
    const png = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/png"),
    );
    if (!png) return false;
    const pngUrl = URL.createObjectURL(png);
    const anchor = document.createElement("a");
    anchor.href = pngUrl;
    anchor.download = `${name}.png`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(pngUrl), 6000);
    return true;
  } catch {
    return false;
  }
}
