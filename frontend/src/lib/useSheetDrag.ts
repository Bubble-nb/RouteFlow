import { useEffect, useRef, type RefObject } from "react";

interface UseSheetDragOptions {
  open: boolean;
  sheetRef: RefObject<HTMLElement | null>;
  onDismiss: () => void;
  disabled?: boolean;
  threshold?: number;
  /** Trace sheets opt out of the upward rubber band so a pull at rest cannot
   *  visibly lift and then snap the drawer back. */
  allowUpward?: boolean;
}

const HANDLE_PRESS_CLASS = "is-handle-pressed";

/**
 * Gives every bottom drawer the same Apple-style pull gesture.
 *
 * - Drag from the grabber or the sheet's header.
 * - The sheet follows the finger while dragging down; pulling up has a
 *   short rubber band.
 * - A slow drag past the threshold, or a quick downward flick, drops the
 *   sheet all the way down and dismisses it.
 * - Anything smaller springs back with a light Apple spring.
 * - The grabber gets a press-in animation even for a simple tap.
 */
export function useSheetDrag({
  open,
  sheetRef,
  onDismiss,
  disabled = false,
  threshold = 110,
  allowUpward = true,
}: UseSheetDragOptions): void {
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  useEffect(() => {
    if (!open || disabled) return;
    const sheet = sheetRef.current;
    if (!sheet) return;

    let pointerId: number | null = null;
    let startY = 0;
    let startX = 0;
    let lastY = 0;
    let lastTime = 0;
    let startedAt = 0;
    let velocity = 0;
    let offset = 0;
    let moved = false;
    let handle: HTMLElement | null = null;
    let pressTimer: number | null = null;
    let settleTimer: number | null = null;
    let dismissing = false;
    let classObserver: MutationObserver | null = null;

    const isClosing = () =>
      sheet.classList.contains("is-closing") ||
      Boolean(sheet.closest(".is-closing"));

    const findHandle = () =>
      sheet.querySelector<HTMLElement>("[data-sheet-handle]");

    const pressHandle = () => {
      handle = findHandle();
      if (!handle) return;
      if (pressTimer !== null) {
        window.clearTimeout(pressTimer);
        pressTimer = null;
      }
      handle.classList.add(HANDLE_PRESS_CLASS);
    };

    const releaseHandle = (delay = 0) => {
      if (pressTimer !== null) window.clearTimeout(pressTimer);
      pressTimer = window.setTimeout(() => {
        handle?.classList.remove(HANDLE_PRESS_CLASS);
        handle = null;
        pressTimer = null;
      }, delay);
    };

    const clearSettleTimer = () => {
      if (settleTimer !== null) {
        window.clearTimeout(settleTimer);
        settleTimer = null;
      }
    };

    const resetStyles = () => {
      sheet.style.transition = "";
      sheet.style.transform = "";
      sheet.style.opacity = "";
      sheet.style.willChange = "";
      // Re-adding the entrance animation replays the rise and makes the whole
      // drawer fly in from the bottom again. Keep it suppressed after any
      // grabber tap/drag; the class observer below restores the CSS animation
      // only when a close state is actually added, so exit animations survive.
      sheet.style.animation = isClosing() ? "" : "none";
    };

    const springBack = (delay = 0) => {
      releaseHandle(delay);
      clearSettleTimer();
      sheet.style.transition =
        "transform 430ms cubic-bezier(0.22, 1.18, 0.36, 1)";
      sheet.style.transform = "translate3d(0, 0, 0)";
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        if (sheetRef.current === sheet && pointerId === null) resetStyles();
      }, 450);
    };

    const releaseCapture = () => {
      if (pointerId !== null) {
        try {
          sheet.releasePointerCapture(pointerId);
        } catch {
          // The pointer may already be gone.
        }
        pointerId = null;
      }
    };

    const begin = (event: PointerEvent) => {
      if (pointerId !== null || dismissing) return;
      if (event.pointerType === "mouse" && event.button !== 0) return;
      if (!event.isPrimary) return;
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (
        target.closest(
          "input, textarea, select, button, a, [contenteditable='true'], [data-no-sheet-drag]",
        )
      ) {
        return;
      }
      const onHandle = Boolean(target.closest("[data-sheet-handle]"));
      const onDragZone = Boolean(target.closest("[data-sheet-drag-zone]"));
      if (!onHandle && !onDragZone) return;

      pointerId = event.pointerId;
      startY = lastY = event.clientY;
      startX = event.clientX;
      lastTime = startedAt = performance.now();
      velocity = 0;
      offset = 0;
      moved = false;
      pressHandle();
      sheet.classList.add("is-sheet-dragging");
      // Entrance animations use fill-mode: both, which otherwise keeps
      // overriding the inline transform and makes the sheet feel stuck.
      sheet.style.animation = "none";
      sheet.style.willChange = "transform";
      sheet.style.transition = "none";
      try {
        sheet.setPointerCapture(event.pointerId);
      } catch {
        // Older WebViews may not support capture; window listeners still work.
      }
    };

    const move = (event: PointerEvent) => {
      if (pointerId === null || event.pointerId !== pointerId) return;
      const now = performance.now();
      const totalY = event.clientY - startY;
      const totalX = event.clientX - startX;
      if (!moved) {
        if (Math.abs(totalY) < 6 && Math.abs(totalX) < 6) return;
        if (Math.abs(totalX) > Math.abs(totalY) * 1.4) {
          releaseCapture();
          sheet.classList.remove("is-sheet-dragging");
          springBack();
          return;
        }
        moved = true;
      }
      let dy = totalY;
      if (dy < 0) dy = allowUpward ? Math.max(-18, dy * 0.32) : 0;
      offset = dy;
      const dt = now - lastTime;
      if (dt > 0) {
        const instant = (event.clientY - lastY) / dt;
        velocity = velocity * 0.6 + instant * 0.4;
      }
      lastY = event.clientY;
      lastTime = now;
      sheet.style.transform = `translate3d(0, ${dy.toFixed(2)}px, 0)`;
      if (event.cancelable) event.preventDefault();
    };

    const finish = (event: PointerEvent, cancelled = false) => {
      if (pointerId === null || event.pointerId !== pointerId) return;
      releaseCapture();
      sheet.classList.remove("is-sheet-dragging");
      const now = performance.now();
      const draggedFor = now - startedAt;
      const required =
        threshold > 0
          ? Math.min(threshold, Math.max(64, sheet.offsetHeight * 0.3))
          : 110;
      // Coalesced pointer moves can leave the smoothed velocity at zero;
      // the average over the whole gesture keeps a quick flick reliable.
      const averageVelocity = offset / Math.max(1, draggedFor);
      const flingVelocity = Math.max(velocity, averageVelocity);
      const shouldDismiss =
        !cancelled &&
        moved &&
        (offset > required ||
          (offset > 8 && flingVelocity > 0.62));

      if (shouldDismiss) {
        dismissing = true;
        releaseHandle();
        const duration = flingVelocity > 0.9 ? 190 : 250;
        sheet.style.transition =
          `transform ${duration}ms cubic-bezier(0.32, 0.72, 0, 1), opacity ${duration}ms ease`;
        sheet.style.transform = "translate3d(0, 105%, 0)";
        sheet.style.opacity = "0.92";
        window.setTimeout(() => {
          dismissRef.current();
        }, Math.max(0, duration - 20));
      } else if (moved) {
        springBack();
      } else {
        // A tap still gets a complete press-in/press-out on the grabber.
        springBack(Math.max(0, 120 - draggedFor));
      }
    };

    const cancel = (event: PointerEvent) => finish(event, true);

    // The drag disables the entrance animation inline. If a close button then
    // adds a closing class, clear that inline lock so the exit animation can
    // run instead of the sheet being stuck/instantly unmounted.
    classObserver = new MutationObserver(() => {
      if (isClosing()) sheet.style.animation = "";
    });
    classObserver.observe(sheet, {
      attributes: true,
      attributeFilter: ["class"],
    });
    let ancestor = sheet.parentElement;
    while (ancestor && ancestor !== document.body) {
      classObserver.observe(ancestor, {
        attributes: true,
        attributeFilter: ["class"],
      });
      ancestor = ancestor.parentElement;
    }

    sheet.addEventListener("pointerdown", begin);
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);

    return () => {
      classObserver?.disconnect();
      sheet.removeEventListener("pointerdown", begin);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      releaseCapture();
      if (pressTimer !== null) window.clearTimeout(pressTimer);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      sheet.classList.remove("is-sheet-dragging");
      sheet.querySelector<HTMLElement>(`[data-sheet-handle].${HANDLE_PRESS_CLASS}`)
        ?.classList.remove(HANDLE_PRESS_CLASS);
    };
  }, [open, disabled, sheetRef, threshold, allowUpward]);
}
