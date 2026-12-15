import { hasText, imageLine, imageRefs, parseBlocks, plainInline } from "./noteBlocks";

/**
 * The notes panel's notes: the trader's own free text, kept on this machine
 * and, signed in, in PewterDesk Cloud (`notes`). Plain logic, no React.
 */

export interface Note {
  /** A uuid, so the cloud can keep it under the same id. */
  id: string;
  text: string;
  /** Pictures kept with the note (a goal, a chart), in the order added. */
  images: NoteImage[];
  createdAt: number;
  updatedAt: number;
}

/**
 * A picture in a note. Its bytes are kept on this machine under `id`
 * (`noteImages.ts`) and, signed in, in PewterDesk Cloud's private bucket
 * under `path`, which Rust picked; until it's uploaded there's no path.
 */
export interface NoteImage {
  /** A uuid. */
  id: string;
  type: "png" | "jpeg";
  path?: string;
}

/** The most pictures one note keeps. */
export const MAX_NOTE_IMAGES = 20;
/** The largest picture taken, as the cloud allows one. */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

/** A path the cloud gave: the owner's id, then 32 hex digits and the type. */
const IMAGE_PATH = /^[0-9a-f-]{36}\/[0-9a-f]{32}\.(png|jpg)$/i;

function restoreImage(v: unknown): NoteImage | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const d = v as Record<string, unknown>;
  if (typeof d.id !== "string" || !UUID.test(d.id)) return undefined;
  if (d.type !== "png" && d.type !== "jpeg") return undefined;
  const path = typeof d.path === "string" && IMAGE_PATH.test(d.path) ? d.path : undefined;
  return { id: d.id, type: d.type, ...(path ? { path } : {}) };
}

/** What kind of picture `bytes` is, by its first bytes: PNG, JPEG, or neither. */
export function imageType(bytes: Uint8Array): NoteImage["type"] | undefined {
  if (bytes.length <= 16 || bytes.length > MAX_IMAGE_BYTES) return undefined;
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((b, i) => bytes[i] === b)) return "png";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  return undefined;
}

/** A note with no words and no pictures: not worth keeping. */
export const isEmptyNote = (n: Pick<Note, "text" | "images">): boolean =>
  n.text.trim() === "" && n.images.length === 0;

/** The most a note holds: well inside the cloud's 256 KB a row. */
export const MAX_NOTE = 100_000;

export const newNoteId = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) =>
        (Number(c) ^ (Math.floor(Math.random() * 16) >> (Number(c) / 4))).toString(16),
      );

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function newNote(now = Date.now()): Note {
  return { id: newNoteId(), text: "", images: [], createdAt: now, updatedAt: now };
}

/**
 * `text` with a line for each picture it doesn't show yet: notes from
 * before pictures sat in the text kept them in a strip below it, and now
 * show them at the end, where that strip was.
 */
export function withLooseImages(text: string, images: readonly NoteImage[]): string {
  const shown = new Set(imageRefs(text));
  const loose = images.filter((i) => !shown.has(i.id.toLowerCase()));
  if (loose.length === 0) return text;
  const lines = loose.map((i) => imageLine(i.id.toLowerCase()));
  return [text.replace(/\n+$/, ""), ...lines].filter((l, i) => i > 0 || l !== "").join("\n");
}

/**
 * The pictures `text` shows, in its order: each from `known` (the note's
 * own, and any taken out a moment ago and put back by Undo). A line naming
 * a picture none of them has shows as missing and holds nothing here.
 */
export function imagesIn(text: string, known: ReadonlyMap<string, NoteImage>): NoteImage[] {
  return imageRefs(text)
    .flatMap((id) => {
      const img = known.get(id);
      return img ? [img] : [];
    })
    .slice(0, MAX_NOTE_IMAGES);
}

/** A note from storage or the cloud, or nothing if it isn't one. */
export function restoreNote(id: unknown, data: unknown): Note | undefined {
  if (typeof id !== "string" || !UUID.test(id)) return undefined;
  if (typeof data !== "object" || data === null) return undefined;
  const d = data as Record<string, unknown>;
  if (typeof d.text !== "string") return undefined;
  const num = (v: unknown, or: number) => (typeof v === "number" && Number.isFinite(v) ? v : or);
  const updatedAt = num(d.updatedAt, 0);
  const seen = new Set<string>();
  const images = (Array.isArray(d.images) ? d.images : [])
    .flatMap((v) => {
      const img = restoreImage(v);
      if (!img || seen.has(img.id)) return [];
      seen.add(img.id);
      return [img];
    })
    .slice(0, MAX_NOTE_IMAGES);
  return {
    id,
    text: withLooseImages(d.text.slice(0, MAX_NOTE), images),
    images,
    createdAt: num(d.createdAt, updatedAt),
    updatedAt,
  };
}

/** A note's title: its first block with words, without its marks. */
export function noteTitle(text: string): string {
  for (const b of parseBlocks(text)) {
    if (!hasText(b) || b.kind === "code") continue;
    const words = plainInline(b.text.split("\n")[0] ?? "").trim();
    if (words) return words.length > 80 ? `${words.slice(0, 79)}…` : words;
  }
  return "";
}

/** The words after the title, in one line, for the list. */
export function notePreview(text: string): string {
  let titled = false;
  const parts: string[] = [];
  for (const b of parseBlocks(text)) {
    if (!hasText(b)) continue;
    const words = plainInline(b.text.replace(/\n/g, " ")).trim();
    if (!words) continue;
    if (!titled && b.kind !== "code") {
      titled = true;
      continue;
    }
    parts.push(words);
    if (parts.join(" · ").length > 120) break;
  }
  return parts.join(" · ").slice(0, 120);
}

/** Newest change first. */
export const byRecent = (a: Note, b: Note) => b.updatedAt - a.updatedAt;

/** Notes whose text holds every word of `query`, case ignored. */
export function searchNotes(notes: readonly Note[], query: string): Note[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...notes];
  return notes.filter((n) => {
    const text = n.text.toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

// --- Keeping the two copies together ---------------------------------------

/**
 * This machine's notes and the cloud's as one list: for a note on both, the
 * later change wins; one only here is kept to go up; one only in the cloud
 * is taken unless it was deleted here (`deleted`, its id).
 */
export function mergeNotes(
  local: readonly Note[],
  cloud: readonly Note[],
  deleted: ReadonlySet<string>,
): { notes: Note[]; toPush: Note[] } {
  const byId = new Map<string, Note>();
  for (const n of cloud) if (!deleted.has(n.id)) byId.set(n.id, n);
  const toPush: Note[] = [];
  for (const n of local) {
    const there = byId.get(n.id);
    if (!there || n.updatedAt > there.updatedAt) {
      byId.set(n.id, n);
      toPush.push(n);
    }
  }
  return { notes: [...byId.values()].sort(byRecent), toPush };
}
