import { type RefObject, useCallback, useLayoutEffect } from "react";

/** The steps a chart's toolbar takes to fit, each on top of the last (`data-fit`, in the styles). */
const STEPS = ["", "icons", "tight"] as const;

/**
 * Keeps a chart's toolbar inside its width, by what's really in it (it
 * depends on the starred intervals and types, the language and the chart's
 * size): whole if there's room, then its words left to their icons, then
 * closer together without the quick chart types, which stay in their menu.
 * Past that it scrolls. Set on the element itself, measured before it
 * paints, so nothing is seen to jump.
 */
export function useFitToolbar(ref: RefObject<HTMLElement | null>) {
  const fit = useCallback(() => {
    const el = ref.current;
    if (!el || el.clientWidth === 0) return;
    for (const step of STEPS) {
      el.dataset.fit = step;
      if (el.scrollWidth <= el.clientWidth) return;
    }
  }, [ref]);
  // After every render: a pick, a count or a tag changes what's in it.
  useLayoutEffect(fit);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(fit);
    seen.observe(el);
    return () => seen.disconnect();
  }, [ref, fit]);
}
