import type { Plugin } from "vite";

/**
 * openalgo-charts pans the price axis on touch, even with auto-fit on, and
 * any pan switches auto-fit off, so the chart is left pinned and drifts away
 * as it glides and new candles come in:
 *
 * - a drag, on any vertical wobble (a mouse drag already has a dead zone);
 * - a pinch, by however far the midpoint between the fingers moves up or
 *   down, which is never quite zero.
 *
 * With auto-fit on, a touch drag here pans time only and a pinch zooms time
 * only, the price axis left to auto-fit; with it off, both axes, as the
 * library does. The price axis itself still drags. Each is one condition in
 * the engine's pointer handling, changed as it's loaded; the build stops if a
 * new version of the library no longer has one, so the fix is looked at again.
 */
export function touchKeepsAutoFit(): Plugin {
  const edits: [from: string, to: string][] = [
    [
      '"touch"===e.pointerType||!i.autoScale||Math.abs(s)>3',
      '"touch"===e.pointerType?!i.autoScale:!i.autoScale||Math.abs(s)>3',
    ],
    [
      "n&&0!==s.dy&&!this._host._layout._collapsedShown(this._pinchPane)&&",
      "n&&0!==s.dy&&!this._host._panes[this._pinchPane]?.priceScale.autoScale&&!this._host._layout._collapsedShown(this._pinchPane)&&",
    ],
  ];
  return {
    name: "pd-touch-keeps-auto-fit",
    enforce: "pre",
    transform(code, id) {
      if (!/openalgo-charts\/dist\/openalgo-charts\.mjs(\?|$)/.test(id)) return null;
      let out = code;
      for (const [from, to] of edits) {
        if (out.split(from).length !== 2)
          throw new Error("openalgo-charts: a touch auto-fit condition moved; see vite.touch.ts");
        out = out.replace(from, to);
      }
      return { code: out, map: null };
    },
  };
}
