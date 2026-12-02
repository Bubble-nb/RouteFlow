import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { Icon } from "../../../components/Icon";
import type { Moment } from "../../../database/types";
import { MomentImage } from "../../moments/components/MomentImage";
import { useSheetDrag } from "../../../lib/useSheetDrag";
import type { TrackTimeMatch } from "../services/trackTimeQuery";

interface JourneyTimeSheetProps {
  times: TrackTimeMatch[];
  moments: Moment[];
  onClose: () => void;
  onSelectMoment: (moment: Moment) => void;
}

function clock(iso: string, seconds = true): string {
  return new Date(iso).toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    ...(seconds ? { second: "2-digit" } : {}),
    hour12: false,
  });
}

export function JourneyTimeSheet({
  times,
  moments,
  onClose,
  onSelectMoment,
}: JourneyTimeSheetProps) {
  const [closing, setClosing] = useState(false);
  const timerRef = useRef<number | null>(null);
  const sheetRef = useRef<HTMLElement | null>(null);
  useEffect(() => () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
  }, []);
  const dismiss = () => {
    if (closing) return;
    setClosing(true);
    timerRef.current = window.setTimeout(onClose, 300);
  };
  useSheetDrag({
    open: true,
    sheetRef,
    onDismiss: dismiss,
    disabled: closing,
  });
  return createPortal(
    <div className={`rf-journey-query ${closing ? "is-closing" : ""}`} role="dialog" aria-modal="true" aria-label="轨迹时间">
      <button
        type="button"
        className="rf-journey-query__scrim"
        onClick={dismiss}
        aria-label="关闭"
      />
      <section className="rf-journey-query__sheet" ref={sheetRef}>
        <div className="rf-sheet__grab" data-sheet-handle>
          <span />
        </div>
        <header className="rf-journey-query__head" data-sheet-drag-zone>
          <div>
            <strong>这个位置</strong>
            <span>点击轨迹后记录的真实时间</span>
          </div>
          <button type="button" onClick={dismiss} aria-label="关闭">
            <Icon name="close" size={18} />
          </button>
        </header>

        {times.length === 0 ? (
          <p className="rf-journey-query__empty">这里没有可查询的连续轨迹。</p>
        ) : (
          <div className="rf-journey-query__times">
            {times.map((match) => (
              <div key={`${match.segmentId}-${match.fromSeq}`}>
                <strong>
                  {match.source === "interpolated" ? "约 " : ""}
                  {clock(match.estimatedAt)}
                </strong>
                <span>
                  {match.source === "interpolated"
                    ? `${clock(match.observedFromAt)}–${clock(match.observedToAt)} 之间`
                    : "实际定位记录"}
                  {` · 距点击点 ${match.distanceMeters}m`}
                </span>
              </div>
            ))}
          </div>
        )}

        {moments.length > 0 && (
          <div className="rf-journey-query__moments">
            <h2>附近的照片记录</h2>
            <div className="rf-journey-query__grid">
              {moments.map((moment) => (
                <button
                  type="button"
                  key={moment.id}
                  onClick={() => onSelectMoment(moment)}
                >
                  {moment.mediaIds[0] ? (
                    <MomentImage mediaId={moment.mediaIds[0]} alt="" />
                  ) : (
                    <span className="rf-journey-query__text">
                      {moment.text || "记录"}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>,
    document.body,
  );
}
