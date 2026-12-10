// The page a shared chart's link opens (`/x/<id>`), built on the server so
// link previews (Telegram's, X's) read its title and picture without running
// a script. Plain HTML, no script at all; every label escaped. The share is
// read by its id alone, through `shared_chart` (supabase/migrations/
// 20261209000000_shares.sql). Files starting with "_" aren't functions of
// their own on Vercel.

/** A share's id: ten letters and digits, as Rust makes them. */
export const SHARE_ID = /^[A-Za-z0-9]{10}$/;

const SITE = "https://pewterdesk.vercel.app";

const VENUES: Record<string, string> = {
  hyperliquid: "Hyperliquid",
  aster: "Aster",
  bybit: "Bybit",
  binance: "Binance",
  blofin: "BloFin",
};

/** A share as the store returns it. */
export interface Share {
  id: string;
  data: {
    venue?: unknown;
    market?: unknown;
    symbol?: unknown;
    interval?: unknown;
    width?: unknown;
    height?: unknown;
  };
  created_at?: unknown;
}

export const escapeHtml = (s: string): string =>
  s.replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c,
  );

const text = (v: unknown, max = 60): string => (typeof v === "string" ? v.slice(0, max) : "");
const size = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isInteger(v) && v > 0 && v < 10_000 ? v : undefined;

/** Whether `v` is a share the page can show. */
export function isShare(v: unknown): v is Share {
  if (typeof v !== "object" || v === null) return false;
  const s = v as Record<string, unknown>;
  return (
    typeof s.id === "string" && SHARE_ID.test(s.id) && typeof s.data === "object" && s.data !== null
  );
}

/** The picture's public address in the cloud's `shares` bucket. */
export const imageUrl = (cloud: string, id: string) =>
  `${cloud}/storage/v1/object/public/shares/${id}.png`;

/** "BTC-USDT · 15m · Bybit" */
export function shareTitle(share: Share): string {
  const d = share.data;
  const venue = VENUES[text(d.venue)] ?? text(d.venue);
  return [text(d.symbol, 40), text(d.interval, 8), venue].filter(Boolean).join(" · ") || "Chart";
}

const STYLE = `
:root { color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0; min-height: 100vh; display: flex; flex-direction: column;
  background: #111110; color: #ecebe6;
  font: 14px/1.5 "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", sans-serif; }
header, footer { display: flex; align-items: center; gap: 12px; padding: 16px 24px; }
header a.brand { color: #ecebe6; text-decoration: none; font-weight: 600; letter-spacing: .02em; }
header a.brand span { color: #c9a45c; }
main { flex: 1; width: 100%; max-width: 1280px; margin: 0 auto; padding: 8px 24px 24px; }
h1 { margin: 0 0 4px; font-size: 18px; font-weight: 600; }
.meta { margin: 0 0 16px; color: #a3a7a6; font-size: 13px; }
figure { margin: 0; border: 1px solid #2a2a27; border-radius: 10px; overflow: hidden; background: #1a1a18; }
figure img { display: block; width: 100%; height: auto; }
.gone { margin: 15vh auto; max-width: 420px; text-align: center; color: #a3a7a6; }
.gone h1 { color: #ecebe6; }
footer { justify-content: center; color: #6e7271; font-size: 12px; }
a { color: #c9a45c; }
`;

function frame(head: string, body: string): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
${head}
<style>${STYLE}</style>
</head>
<body>
<header><a class="brand" href="/">pewter<span>desk</span></a></header>
${body}
<footer>Shared from&nbsp;<a href="/">PewterDesk</a>&nbsp;· a trading terminal for crypto derivatives</footer>
</body>
</html>`;
}

/** The page for `share`, its picture in `cloud`'s bucket. */
export function sharePage(share: Share, cloud: string): string {
  const title = shareTitle(share);
  const image = imageUrl(cloud, share.id);
  const url = `${SITE}/x/${share.id}`;
  const w = size(share.data.width);
  const h = size(share.data.height);
  const day = typeof share.created_at === "string" ? new Date(share.created_at) : undefined;
  const when =
    day && !Number.isNaN(day.getTime())
      ? day.toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })
      : "";
  const description = `${title} chart image, shared from PewterDesk.`;
  const head = `<title>${escapeHtml(title)} · PewterDesk</title>
<meta name="description" content="${escapeHtml(description)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="PewterDesk">
<meta property="og:title" content="${escapeHtml(`${title} chart image`)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${escapeHtml(url)}">
<meta property="og:image" content="${escapeHtml(image)}">
<meta property="og:image:type" content="image/png">
${w ? `<meta property="og:image:width" content="${w}">` : ""}
${h ? `<meta property="og:image:height" content="${h}">` : ""}
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(`${title} chart image`)}">
<meta name="twitter:image" content="${escapeHtml(image)}">`;
  const body = `<main>
<h1>${escapeHtml(title)}</h1>
<p class="meta">Chart image${when ? ` · ${escapeHtml(when)}` : ""}</p>
<figure><a href="${escapeHtml(image)}"><img src="${escapeHtml(image)}" alt="${escapeHtml(title)} chart"${
    w && h ? ` width="${w}" height="${h}"` : ""
  }></a></figure>
</main>`;
  return frame(head, body);
}

/** The page for a link that shows nothing: never shared, or taken down. */
export function gonePage(): string {
  return frame(
    "<title>Chart not found · PewterDesk</title>",
    `<main class="gone"><h1>This chart isn't shared</h1>
<p>The link may be mistyped, or its owner took the chart down.</p></main>`,
  );
}

/** The page's headers: no script, images from the cloud only. */
export function pageHeaders(cloud: string, cache: string): Record<string, string> {
  return {
    "content-type": "text/html; charset=utf-8",
    "cache-control": cache,
    "content-security-policy": `default-src 'none'; img-src 'self' ${cloud}; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  };
}
