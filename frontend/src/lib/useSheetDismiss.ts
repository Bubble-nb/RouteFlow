import { useEffect, useRef, useState } from "react";

/**
 * Gives every bottom sheet the same downward drawer dismissal. The parent keeps
 * `open` true until the animation finishes, then receives `onDismissed`.
 */
export function useSheetDismiss(
  open: boolean,
  onDismissed: () => void,
  duration = 280,
) {
  const [closing, setClosing] = useState(false);
  const timerRef = useRef<number | null>(null);
  const dismissRef = useRef(onDismissed);
  dismissRef.current = onDismissed;

  useEffect(() => {
    if (open) setClosing(false);
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [open]);

  const dismiss = () => {
    if (closing) return;
    setClosing(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      dismissRef.current();
    }, duration);
  };

  return { closing, dismiss };
}
