import { describe, expect, it } from "vitest";
import {
  escapeHtml,
  gonePage,
  isShare,
  pageHeaders,
  type Share,
  sharePage,
  shareTitle,
} from "./_page.js";

const CLOUD = "https://abc.supabase.co";
const share: Share = {
  id: "aB3dE6gH9k",
  data: {
    venue: "bybit",
    market: "BTCUSDT",
    symbol: "BTC-USDT",
    interval: "15m",
    width: 1600,
    height: 900,
  },
  created_at: "2026-12-09T12:00:00Z",
};

describe("a shared chart's page", () => {
  it("names the chart and points link previews at its picture", () => {
    expect(shareTitle(share)).toBe("BTC-USDT · 15m · Bybit");
    const html = sharePage(share, CLOUD);
    expect(html).toContain(
      '<meta property="og:title" content="BTC-USDT · 15m · Bybit chart image">',
    );
    expect(html).toContain(
      `<meta property="og:image" content="${CLOUD}/storage/v1/object/public/shares/aB3dE6gH9k.png">`,
    );
    expect(html).toContain('<meta property="og:image:width" content="1600">');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
    expect(html).toContain('content="https://pewterdesk.vercel.app/x/aB3dE6gH9k"');
  });

  it("escapes every label and runs no script", () => {
    const bad: Share = {
      ...share,
      data: { ...share.data, symbol: '<script>alert(1)</script>"', venue: "<b>" },
    };
    const html = sharePage(bad, CLOUD);
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;script&gt;");
    expect(escapeHtml(`"'&`)).toBe("&quot;&#39;&amp;");
    expect(pageHeaders(CLOUD, "no-store")["content-security-policy"]).toContain(
      "default-src 'none'",
    );
  });

  it("leaves out a size that isn't one", () => {
    const html = sharePage({ ...share, data: { ...share.data, width: "x", height: -1 } }, CLOUD);
    expect(html).not.toContain("og:image:width");
  });

  it("takes only a share it can show", () => {
    expect(isShare(share)).toBe(true);
    expect(isShare(null)).toBe(false);
    expect(isShare({ id: "../etc", data: {} })).toBe(false);
    expect(isShare({ id: "aB3dE6gH9k" })).toBe(false);
    expect(gonePage()).toContain("isn't shared");
  });
});
