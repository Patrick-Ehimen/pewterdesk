import { describe, expect, it } from "vitest";
import { dataUrl, isCardLogo, sniff } from "./cardLogo";

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
const html = new TextEncoder().encode("<html><script>alert(1)</script>");

describe("card logos", () => {
  it("knows an image by its bytes, and SVG only where it's allowed", () => {
    expect(sniff(png)).toBe("image/png");
    expect(sniff(new Uint8Array([0xff, 0xd8, 0xff, 0]))).toBe("image/jpeg");
    expect(sniff(svg)).toBeUndefined();
    expect(sniff(svg, true)).toBe("image/svg+xml");
    expect(sniff(html, true)).toBeUndefined();
  });

  it("draws only data: images of a known type", () => {
    const url = dataUrl(png, "image/png");
    expect(url.startsWith("data:image/png;base64,")).toBe(true);
    expect(isCardLogo(url)).toBe(true);
    expect(isCardLogo("https://evil.example/x.png")).toBe(false);
    expect(isCardLogo("data:text/html;base64,PGh0bWw+")).toBe(false);
    expect(isCardLogo('data:image/png;base64,AA" onerror="x')).toBe(false);
    expect(isCardLogo(`data:image/png;base64,${"A".repeat(400_000)}`)).toBe(false);
  });
});
