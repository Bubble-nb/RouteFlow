import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

import { useSettings } from "../stores/settingsStore";

interface BottomSheetProps {
  children: ReactNode;
}

export function BottomSheet({ children }: BottomSheetProps) {
  const reduceMotion = useSettings((state) => state.reduceMotion);
  const systemReduceMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [height, setHeight] = useState(320);
  const [dragging, setDragging] = useState(false);
  const detentsRef = useRef<[number, number, number]>([320, 520, 760]);
  const dragRef = useRef({ y: 0, height: 0, lastY: 0, lastT: 0, velocity: 0 });

  useEffect(() => {
    const viewport = window.innerHeight;
    detentsRef.current = [Math.min(320, viewport * 0.42), viewport * 0.56, viewport * 0.92];
    setHeight(detentsRef.current[0]);
  }, []);

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    const target = event.target instanceof Element ? event.target : null;
    const dragSurface = target?.closest(".rf-sheet__grab, .rf-sheet__header");
    if (!dragSurface || target?.closest("button, a, input, select, textarea")) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    setDragging(true);
    dragRef.current = {
      y: event.clientY,
      height,
      lastY: event.clientY,
      lastT: performance.now(),
      velocity: 0,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (!dragging) return;
    const [peek, , full] = detentsRef.current;
    const raw = dragRef.current.height + (dragRef.current.y - event.clientY);
    // Rubber-band past the detents instead of a hard stop.
    const resisted =
      raw < peek ? peek - (peek - raw) * 0.22 : raw > full ? full + (raw - full) * 0.22 : raw;
    setHeight(Math.min(full + 90, Math.max(peek - 70, resisted)));
    const now = performance.now();
    dragRef.current.velocity =
      (event.clientY - dragRef.current.lastY) / Math.max(16, now - dragRef.current.lastT);
    dragRef.current.lastY = event.clientY;
    dragRef.current.lastT = now;
  };

  const onPointerUp = () => {
    if (!dragging) return;
    setDragging(false);
    const [peek, half, full] = detentsRef.current;
    let target = [peek, half, full].reduce(
      (best, value) => (Math.abs(value - height) < Math.abs(best - height) ? value : best),
      peek,
    );
    if (dragRef.current.velocity < -0.4) {
      target = height < (peek + half) / 2 ? half : full;
    } else if (dragRef.current.velocity > 0.4) {
      target = height > (half + full) / 2 ? half : peek;
    }
    setHeight(target);
  };

  return (
    <section
      className={`rf-sheet ${dragging ? "is-dragging" : ""}`}
      style={{
        height,
        willChange: "height",
        transition:
          dragging || reduceMotion || systemReduceMotion
            ? "none"
            : "height 460ms cubic-bezier(.22,1,.36,1)",
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div
        className="rf-sheet__grab"
        data-sheet-handle
        role="slider"
        aria-label="拖动调整面板高度"
        tabIndex={0}
      >
        <span />
      </div>
      {children}
    </section>
  );
}
