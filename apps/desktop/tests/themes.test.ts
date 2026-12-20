import { describe, expect, it } from "vitest";
import tokens from "../../../.claude/brand/pewterdesk-tokens.css?raw";
import boot from "../public/boot.js?raw";
import { DEFAULT_THEME, isLightTheme, THEMES } from "../src/hooks/useAppearance";

describe("themes", () => {
  it("boot.js knows every theme but Pewter (bare :root), so none flashes on startup", () => {
    // boot.js runs before any module loads, so it keeps its own copy of the list.
    const list = boot.match(/\[([^\]]*)\]\.includes\(theme\)/)?.[1] ?? "";
    const bootThemes = [...list.matchAll(/"(\w+)"/g)].map((m) => m[1]);
    expect(bootThemes.sort()).toEqual(THEMES.filter((t) => t !== "dark").sort());
  });

  it("boot.js starts on the same default theme as the app", () => {
    expect(boot).toContain(`localStorage.getItem("pd.theme") ?? "${DEFAULT_THEME}"`);
    expect(THEMES[0]).toBe(DEFAULT_THEME);
  });

  it("every theme has tokens in the brand file", () => {
    for (const theme of THEMES) expect(tokens, theme).toContain(`[data-theme="${theme}"]`);
  });

  it("tells high-impact news from medium in every theme", () => {
    const colour = (theme: string, token: string) => {
      const block = tokens.split(`[data-theme="${theme}"]`)[1]?.split("}")[0] ?? "";
      const hex = new RegExp(`--pd-${token}: #([0-9a-f]{6})`).exec(block)?.[1] ?? "";
      return [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
    };
    for (const theme of THEMES.filter((t) => t !== "dark")) {
      const high = colour(theme, "warning");
      const medium = colour(theme, "info");
      const apart = Math.hypot(...high.map((v, i) => v - (medium[i] ?? 0)));
      expect(apart, theme).toBeGreaterThan(60);
    }
  });

  it("reads on every ground, in the themes checked when they were added", () => {
    const lum = (hex: string) => {
      const [r = 0, g = 0, b = 0] = [1, 3, 5].map((i) => {
        const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: string, b: string) =>
      (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    for (const theme of [
      "tokyonight",
      "nord",
      "gruvbox",
      "rosepine",
      "terminal",
      "midnight",
      "sakura",
      "glacier",
      "jungle",
      "blueprint",
      "marigold",
      "acid",
    ]) {
      const block = tokens.split(`[data-theme="${theme}"]`)[1]?.split("}")[0] ?? "";
      const v = (token: string) =>
        new RegExp(`--pd-${token}: (#[0-9a-f]{6})`).exec(block)?.[1] ?? "";
      for (const on of ["bg", "surface", "surface-raised"]) {
        for (const text of ["text", "pewter", "brass-text", "buy", "sell", "warning", "info"]) {
          expect(contrast(v(text), v(on)), `${theme} ${text} on ${on}`).toBeGreaterThanOrEqual(4.5);
        }
        expect(contrast(v("pewter-dim"), v(on)), `${theme} dim on ${on}`).toBeGreaterThanOrEqual(3);
      }
      for (const fill of ["brass", "buy", "sell"]) {
        expect(contrast(v(`on-${fill}`), v(fill)), `${theme} on-${fill}`).toBeGreaterThanOrEqual(
          4.5,
        );
      }
    }
  });

  it("only the light-background themes take the light logo", () => {
    expect(THEMES.filter(isLightTheme)).toEqual([
      "parchment",
      "white",
      "sakura",
      "glacier",
      "marigold",
    ]);
  });
});
