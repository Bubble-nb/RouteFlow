type BackHandler = () => void;

interface RegisteredHandler {
  id: number;
  priority: number;
  handler: BackHandler;
}

const handlers: RegisteredHandler[] = [];
let nextId = 1;

/**
 * Lets a screen intercept the Android hardware back button before the WebView
 * history is touched. Highest priority wins; equal priorities resolve to the
 * most recently opened layer.
 */
export function registerHardwareBack(
  handler: BackHandler,
  priority = 0,
): () => void {
  const entry: RegisteredHandler = { id: nextId, priority, handler };
  nextId += 1;
  handlers.push(entry);
  return () => {
    const index = handlers.lastIndexOf(entry);
    if (index >= 0) handlers.splice(index, 1);
  };
}

export function installHardwareBackBridge(): void {
  if (typeof window === "undefined") return;
  const target = window as typeof window & {
    __routeflowBack?: () => "handled" | "unhandled";
  };
  target.__routeflowBack = () => {
    if (handlers.length === 0) return "unhandled";
    let top = handlers[0];
    for (const entry of handlers) {
      if (
        entry.priority > top.priority ||
        (entry.priority === top.priority && entry.id > top.id)
      ) {
        top = entry;
      }
    }
    top.handler();
    return "handled";
  };
}
