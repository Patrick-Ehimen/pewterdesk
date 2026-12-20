// The logos that ship with the app (assets/tokens/, built by
// scripts/token-logos.py), mostly Bybit's stocks and ETFs, by base coin
// (`AAL.png`), as the desktop's bundledLogos.ts reads them. A `*.badge.svg`
// is the ticker's letters on a disc, which the extension draws itself, so
// those are left out. Only the addresses are bundled into the script; each
// image loads when its coin is first shown.

import { coinOf } from "./coins";

const FILES = import.meta.glob<string>("../../../../assets/tokens/*.{png,svg}", {
  query: "?url",
  import: "default",
  eager: true,
});

/** Bundled logo addresses by coin (`1000BTT.svg` is BTT's). */
export function bundledLogos(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [path, url] of Object.entries(FILES)) {
    const file = path.slice(path.lastIndexOf("/") + 1);
    if (file.endsWith(".badge.svg")) continue;
    const { coin, units } = coinOf(file.slice(0, file.indexOf(".")));
    if (units === 1 || !out[coin]) out[coin] = url;
  }
  return out;
}
