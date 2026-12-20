import { badgePrice } from "./format";
import type { BadgeMode } from "./settings";

// The toolbar badge: four characters at most - the pinned coin's change or
// price, else nothing; "···" when the figure is stale. Chrome takes colours as values, not CSS variables, so these
// are the brand's (BRAND.md), darkened under light text.

export interface Badge {
  text: string;
  color: string;
}

const COLORS = {
  up: "#1E6B47",
  down: "#A13A33",
  upColorblind: "#2E6FB0",
  downColorblind: "#B8622C",
  neutral: "#3A3A36",
};

export function badgeFor(input: {
  mode: BadgeMode;
  /** The pinned coin's day change (fraction) and price; undefined when stale. */
  change?: number;
  price?: number;
  colorblind: boolean;
}): Badge {
  if (input.mode === "none") return { text: "", color: COLORS.neutral };
  if (input.mode === "price") {
    return input.price === undefined
      ? { text: "···", color: COLORS.neutral }
      : { text: badgePrice(input.price), color: COLORS.neutral };
  }
  const change = input.change;
  if (change === undefined || !Number.isFinite(change))
    return { text: "···", color: COLORS.neutral };
  const v = change * 100;
  const text = `${v >= 0 ? "+" : "−"}${Math.abs(v) >= 10 ? Math.abs(v).toFixed(0) : Math.abs(v).toFixed(1)}`;
  const up = v >= 0;
  const color = input.colorblind
    ? up
      ? COLORS.upColorblind
      : COLORS.downColorblind
    : up
      ? COLORS.up
      : COLORS.down;
  return { text, color };
}
