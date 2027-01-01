import { FONT_OPTIONS } from "openalgo-charts/draw";

// Three typefaces of the app's own for the drawing tools' Font setting, beside
// the library's Sans, Serif and Mono. They come with the app (@fontsource,
// imported in styles.css), so nothing is fetched and they look the same on
// every machine. Their names are the typefaces' own, the same in any language.

const FONTS = [
  { value: '"Space Grotesk", ui-sans-serif, system-ui, sans-serif', label: "Space Grotesk" },
  { value: '"Playfair Display", ui-serif, Georgia, serif', label: "Playfair Display" },
  { value: '"Caveat", ui-rounded, cursive', label: "Caveat" },
];

/** Adds them to the one list every tool's Font setting reads. */
export function registerChartFonts() {
  const options = FONT_OPTIONS as { value: string; label: string }[];
  for (const font of FONTS) {
    if (!options.some((o) => o.value === font.value)) options.push(font);
  }
}

/** Whether a setting's value is a typeface, so its option can be shown in it. */
export const isFont = (value: string) => FONT_OPTIONS.some((o) => o.value === value);
/** Whether it's one of ours. */
export const isOwnFont = (value: string) => FONTS.some((o) => o.value === value);

/** Calls back as typefaces arrive: a canvas paints with a stand-in until then. */
export function onFontsLoaded(repaint: () => void) {
  document.fonts.addEventListener("loadingdone", repaint);
  return () => document.fonts.removeEventListener("loadingdone", repaint);
}
