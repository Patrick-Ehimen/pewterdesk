// The pewterdesk mark (the depth ladder) as SVG elements, for the hover card
// and the lookup pill. Its bars and colours are read from the brand's own
// files at build time, so the mark is the logo itself: it never takes the
// theme's accent (BRAND.md: don't recolor the mid bar). Built as elements, not
// markup, and inline, so no page's CSP stops it loading.

import darkRaw from "@pewterdesk/assets/logo/pewterdesk-mark-dark-bg.svg?raw";
import lightRaw from "@pewterdesk/assets/logo/pewterdesk-mark-light-bg.svg?raw";

const SVG = "http://www.w3.org/2000/svg";
const KEEP = new Set(["x", "y", "width", "height", "rx", "fill"]);

type Bar = Record<string, string>;

/** The `<rect>`s of one of the mark's files: geometry and a plain hex fill only. */
export function barsOf(raw: string): Bar[] {
  return [...raw.matchAll(/<rect\s([^>]*?)\/?>/g)].map((m) => {
    const bar: Bar = {};
    for (const [, k, v] of (m[1] ?? "").matchAll(/([a-z]+)="([^"]*)"/g)) {
      if (!k || v === undefined || !KEEP.has(k)) continue;
      if (k === "fill" ? /^#[0-9a-fA-F]{6}$/.test(v) : /^[0-9.]+$/.test(v)) bar[k] = v;
    }
    return bar;
  });
}

const BARS = { dark: barsOf(darkRaw), light: barsOf(lightRaw) };

/** Both versions of the mark; the card's tone shows the one for its background. */
export function brandMark(): SVGSVGElement[] {
  return (["dark", "light"] as const).map((tone) => {
    const s = document.createElementNS(SVG, "svg");
    s.setAttribute("viewBox", "0 0 56 56");
    s.setAttribute("class", `mark mark-${tone}`);
    for (const bar of BARS[tone]) {
      const r = document.createElementNS(SVG, "rect");
      for (const [k, v] of Object.entries(bar)) r.setAttribute(k, v);
      s.append(r);
    }
    return s;
  });
}

/** "light" when `el`'s background is light, so the mark for light backgrounds shows. */
export function toneOf(el: Element): "light" | "dark" {
  const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(getComputedStyle(el).backgroundColor);
  if (!m) return "dark";
  const [r, g, b] = [m[1], m[2], m[3]].map((c) => Number(c) / 255) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.5 ? "light" : "dark";
}
