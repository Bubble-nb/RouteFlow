import type { Stop } from "../types/trip";

interface MiniRouteProps {
  stops: Stop[];
  variant?: "hero" | "thumb";
  className?: string;
}

export function MiniRoute({ stops, variant = "hero", className }: MiniRouteProps) {
  const width = 100;
  const height = 40;
  const points = stops
    .map((stop) => stop.coordinates)
    .filter((point): point is NonNullable<typeof point> => Boolean(point));

  if (points.length < 2) {
    return (
      <svg viewBox="0 0 100 40" className={`rf-mini ${className ?? ""}`} aria-hidden="true">
        <rect width="100" height="40" fill="var(--rf-mini-bg, #F2F0EA)" />
        <path
          d="M0 14H100M0 28H100M32 0V40M68 0V40"
          stroke="var(--rf-mini-grid, #FFFFFF)"
          strokeWidth="0.8"
          opacity="0.65"
        />
      </svg>
    );
  }

  const xs = points.map((point) => point.longitude);
  const ys = points.map((point) => point.latitude);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const padX = variant === "hero" ? 10 : 7;
  const padY = variant === "hero" ? 7 : 7;
  const scale = Math.min(
    (width - padX * 2) / Math.max(1e-6, maxX - minX),
    (height - padY * 2) / Math.max(1e-6, maxY - minY),
  );
  const offsetX = (width - (maxX - minX) * scale) / 2 - minX * scale;
  const offsetY = (height - (maxY - minY) * scale) / 2 - minY * scale;
  const projected = points.map((point) => [
    point.longitude * scale + offsetX,
    point.latitude * scale + offsetY,
  ]);
  const route = projected
    .map((point, index) => `${index === 0 ? "M" : "L"}${point[0].toFixed(1)} ${point[1].toFixed(1)}`)
    .join(" ");
  const dots = projected
    .map(
      (point) =>
        `<circle class="rf-mini-dot" cx="${point[0].toFixed(1)}" cy="${point[1].toFixed(1)}" r="${variant === "hero" ? "1.2" : "1"}" fill="var(--rf-mini-route, #1F5B79)" stroke="var(--rf-mini-dot-ring, #fff)" stroke-width=".5"/>`,
    )
    .join("");

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid slice"
      className={`rf-mini ${className ?? ""}`}
      aria-hidden="true"
    >
      <rect width={width} height={height} fill="var(--rf-mini-bg, #F2F0EA)" />
      <path
        d="M0 12H100M0 28H100M26 0V40M64 0V40"
        stroke="var(--rf-mini-grid, #FFFFFF)"
        strokeWidth="0.8"
        opacity="0.65"
      />
      <path
        d={route}
        fill="none"
        stroke="var(--rf-mini-casing, #FFFFFF)"
        strokeWidth={variant === "hero" ? 2.2 : 2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d={route}
        pathLength={1}
        className="rf-mini-route"
        fill="none"
        stroke="var(--rf-mini-route, #1F5B79)"
        strokeWidth={variant === "hero" ? 1.05 : 0.95}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <g dangerouslySetInnerHTML={{ __html: dots }} />
    </svg>
  );
}
