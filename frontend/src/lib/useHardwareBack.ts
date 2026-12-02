import { useEffect, useRef } from "react";

import { registerHardwareBack } from "./hardwareBack";

/**
 * Closes an open sheet or overlay when Android sends a hardware back press.
 * The handler ref keeps the latest closure without re-registering on every
 * render, so layered sheets keep a stable order.
 */
export function useHardwareBack(
  active: boolean,
  onBack: () => void,
  priority = 0,
): void {
  const handlerRef = useRef(onBack);
  handlerRef.current = onBack;

  useEffect(() => {
    if (!active) return;
    return registerHardwareBack(() => handlerRef.current(), priority);
  }, [active, priority]);
}
