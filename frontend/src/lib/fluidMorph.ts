import { useLayoutEffect, type RefObject } from "react";

interface MorphOrigin {
  rect: DOMRect;
  at: number;
}

let lastOrigin: MorphOrigin | null = null;

export function rememberMorphOrigin(rect: DOMRect): void {
  lastOrigin = { rect, at: performance.now() };
}

function takeMorphOrigin(maxAge = 1000): DOMRect | null {
  const origin = lastOrigin;
  lastOrigin = null;
  if (!origin || performance.now() - origin.at > maxAge) return null;
  return origin.rect;
}

interface FluidMorphOptions {
  radius?: number;
  duration?: number;
}

/**
 * A capsule-to-sheet morph. The originating button is remembered on
 * pointerdown; when a panel opens, a temporary glass surface grows from that
 * capsule to the panel's exact bounds. Width, height and border-radius are
 * animated with one heavily damped curve, then the real panel fades in.
 */
export function useFluidMorph(
  open: boolean,
  panelRef: RefObject<HTMLElement | null>,
  options: FluidMorphOptions = {},
): void {
  useLayoutEffect(() => {
    if (!open || !panelRef.current) return;
    if (document.documentElement.dataset.reduceMotion === "true") return;

    const origin = takeMorphOrigin();
    const panel = panelRef.current;
    if (!origin || !panel) return;

    const duration = options.duration ?? 560;
    const radius = options.radius ?? 28;
    const previous = {
      transition: panel.style.transition,
      transform: panel.style.transform,
      animation: panel.style.animation,
      opacity: panel.style.opacity,
    };

    // Measure the final open panel, not its off-screen starting transform.
    panel.style.transition = "none";
    panel.style.transform = "translateY(0)";
    panel.style.animation = "none";
    panel.style.opacity = "0";
    const target = panel.getBoundingClientRect();

    const surface = document.createElement("div");
    surface.className = "rf-morph-surface";
    surface.setAttribute("aria-hidden", "true");
    Object.assign(surface.style, {
      left: `${origin.left}px`,
      top: `${origin.top}px`,
      width: `${origin.width}px`,
      height: `${origin.height}px`,
      borderRadius: `${Math.min(origin.width, origin.height) / 2}px`,
    });
    document.body.append(surface);

    const start = {
      left: `${origin.left}px`,
      top: `${origin.top}px`,
      width: `${origin.width}px`,
      height: `${origin.height}px`,
      borderRadius: `${Math.min(origin.width, origin.height) / 2}px`,
    };
    const end = {
      left: `${target.left}px`,
      top: `${target.top}px`,
      width: `${target.width}px`,
      height: `${target.height}px`,
      borderRadius: `${radius}px`,
    };

    const surfaceAnimation = surface.animate(
      [
        { ...start, opacity: 1 },
        { ...start, opacity: 1, offset: 0.08 },
        { ...end, opacity: 1, offset: 0.82 },
        { ...end, opacity: 0 },
      ],
      {
        duration,
        easing: "cubic-bezier(0.16, 1, 0.3, 1)",
        fill: "both",
      },
    );
    const panelAnimation = panel.animate(
      [
        { opacity: 0, offset: 0 },
        { opacity: 0, offset: 0.52 },
        { opacity: 1, offset: 0.9 },
        { opacity: 1 },
      ],
      {
        duration,
        easing: "cubic-bezier(0.16, 1, 0.3, 1)",
        fill: "both",
      },
    );

    let cancelled = false;
    void Promise.all([surfaceAnimation.finished, panelAnimation.finished])
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) {
          surface.remove();
          panel.style.transition = previous.transition;
          panel.style.transform = previous.transform;
          panel.style.animation = "none";
          panel.style.opacity = previous.opacity;
        }
      });

    return () => {
      cancelled = true;
      surfaceAnimation.cancel();
      panelAnimation.cancel();
      surface.remove();
      panel.style.transition = previous.transition;
      panel.style.transform = previous.transform;
      panel.style.animation = "none";
      panel.style.opacity = previous.opacity;
    };
    // The morph is intentionally tied to the open transition only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, panelRef]);
}
