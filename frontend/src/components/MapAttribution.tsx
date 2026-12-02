import { useT } from "../lib/i18n";

interface MapAttributionProps {
  className?: string;
}

/** Quiet, text-only map attribution in the product's own type system. */
export function MapAttribution({ className = "" }: MapAttributionProps) {
  const t = useT();
  return (
    <p className={`rf-map-attribution ${className}`.trim()}>
      {t("地图数据 © 高德地图")}
    </p>
  );
}
