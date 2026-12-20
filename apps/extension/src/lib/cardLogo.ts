// A hover card's coin logo. The card is drawn inside someone else's page,
// whose own CSP decides what images may load (x.com allows its own hosts
// and `data:`), so the logo comes in the card as a `data:` image: the
// service worker fetches it from a fixed logo host (Aster's, or the
// extension's own bundled files), checks it's an image within a size cap,
// and hands the card the bytes. The page never asks a logo host for
// anything, so no logo host learns which page the trader is on.

/** The most a logo may weigh, in bytes. */
export const MAX_LOGO_BYTES = 150_000;

export type LogoType = "image/png" | "image/jpeg" | "image/webp" | "image/svg+xml";

/** An image's type from its first bytes; SVG only where `svg` is allowed (the extension's own files). */
export function sniff(bytes: Uint8Array, svg = false): LogoType | undefined {
  const at = (i: number, ...b: number[]) => b.every((v, j) => bytes[i + j] === v);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (bytes.length > 12 && at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) {
    return "image/webp";
  }
  if (svg) {
    const head = new TextDecoder().decode(bytes.slice(0, 256)).trimStart();
    if (head.startsWith("<svg") || head.startsWith("<?xml")) return "image/svg+xml";
  }
  return undefined;
}

/** The bytes as a `data:` URL. */
export function dataUrl(bytes: Uint8Array, type: LogoType): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return `data:${type};base64,${btoa(binary)}`;
}

/** Whether a card may draw `url`: a base64 `data:` image of a known type, within the cap, nothing else. */
export function isCardLogo(url: unknown): url is string {
  return (
    typeof url === "string" &&
    url.length <= Math.ceil(MAX_LOGO_BYTES / 3) * 4 + 40 &&
    /^data:image\/(png|jpeg|webp|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/.test(url)
  );
}
