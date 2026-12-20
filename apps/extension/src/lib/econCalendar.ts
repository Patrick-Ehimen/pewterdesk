// The week's economic calendar, from Forex Factory's public export, as the
// app's `econ_calendar.rs` reads it: one read-only GET to one fixed URL, a
// size cap, every field plain bounded text, and no links. Kept an hour in
// this machine's storage; a failed read is tried again after 5 minutes.
// The host needs the trader's say-so (an optional host permission, asked
// for on a click), since the export sends no CORS header.

import type { CalendarEvent, CalendarImpact } from "../../../desktop/src/api/venueClient";

export const FEED = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";
/** What `chrome.permissions` is asked for: the feed's host and nothing else. */
export const FEED_ORIGINS = ["https://nfs.faireconomy.media/*"];

const FRESH_MS = 60 * 60_000;
const RETRY_MS = 5 * 60_000;
const TIMEOUT_MS = 12_000;
const MAX_BYTES = 512 * 1024;
const MAX_EVENTS = 500;
const MAX_TITLE = 120;
const MAX_FIGURE = 24;
const KEY = "calendar:week";

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  rsquo: "\u2019",
  lsquo: "\u2018",
  rdquo: "\u201d",
  ldquo: "\u201c",
  mdash: "\u2014",
  ndash: "\u2013",
  hellip: "\u2026",
};

/** `text` with its entities read ("&amp;" to "&"); unknown ones left as they are. */
export function readEntities(text: string): string {
  return text.replace(
    /&(#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-z]{2,6});/g,
    (whole, name: string) => {
      if (name.startsWith("#")) {
        const code =
          name[1] === "x" || name[1] === "X"
            ? Number.parseInt(name.slice(2), 16)
            : Number.parseInt(name.slice(1), 10);
        return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff)
          ? String.fromCodePoint(code)
          : whole;
      }
      return ENTITIES[name] ?? whole;
    },
  );
}

/** Plain text: entities read, tags dropped, control characters and runs of space as one, at most `max` characters. */
export function plain(text: string, max: number): string {
  let bare = "";
  let inTag = false;
  for (const ch of readEntities(text)) {
    if (ch === "<") inTag = true;
    else if (ch === ">" && inTag) {
      inTag = false;
      bare += " ";
    } else if (!inTag) bare += ch;
  }
  // Control characters count as space, then every run of space is one.
  const spaced = [...readEntities(bare)]
    .map((ch) => {
      const code = ch.codePointAt(0) ?? 0;
      return code < 0x20 || (code >= 0x7f && code <= 0x9f) ? " " : ch;
    })
    .join("");
  const words = spaced.split(/\s+/).filter(Boolean);
  return [...words.join(" ")].slice(0, max).join("");
}

const ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(Z|[+-]\d{2}:\d{2})$/;

/** An ISO 8601 time with its offset, as milliseconds; anything else is undefined. */
export function isoTime(date: string): number | undefined {
  const m = ISO.exec(date.trim());
  if (!m) return undefined;
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map(Number) as number[];
  if (
    year === undefined ||
    month === undefined ||
    day === undefined ||
    hour === undefined ||
    minute === undefined ||
    second === undefined
  )
    return undefined;
  if (
    year < 1970 ||
    year > 2200 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 60
  )
    return undefined;
  const millis = Number((m[7] ?? "").slice(0, 3).padEnd(3, "0"));
  const zone = m[8] ?? "Z";
  const offset =
    zone === "Z"
      ? 0
      : (zone[0] === "-" ? -1 : 1) * (Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4, 6)));
  return Date.UTC(year, month - 1, day, hour, minute, second, millis) - offset * 60_000;
}

function currency(code: unknown): string | undefined {
  if (typeof code !== "string") return undefined;
  const c = code.trim();
  if (c.toLowerCase() === "all") return "All";
  return /^[A-Za-z]{3}$/.test(c) ? c.toUpperCase() : undefined;
}

function impact(rating: unknown): CalendarImpact | undefined {
  const r = typeof rating === "string" ? rating.trim().toLowerCase() : "";
  return r === "high" || r === "medium" || r === "low" || r === "holiday" ? r : undefined;
}

function figure(text: unknown): string | null {
  const f = typeof text === "string" ? plain(text, MAX_FIGURE) : "";
  return f || null;
}

/** The feed's events, soonest first. An entry that can't be read is left out, not the week. */
export function parseEvents(json: string): CalendarEvent[] {
  const raw: unknown = JSON.parse(json);
  if (!Array.isArray(raw)) throw new Error("not a list");
  const out: CalendarEvent[] = [];
  for (const value of raw.slice(0, MAX_EVENTS)) {
    if (!value || typeof value !== "object") continue;
    const e = value as Record<string, unknown>;
    const title = typeof e.title === "string" ? plain(e.title, MAX_TITLE) : "";
    const cur = currency(e.country);
    const time = typeof e.date === "string" ? isoTime(e.date) : undefined;
    const imp = impact(e.impact);
    if (!title || !cur || time === undefined || !imp) continue;
    out.push({
      title,
      currency: cur,
      time,
      impact: imp,
      forecast: figure(e.forecast),
      previous: figure(e.previous),
    });
  }
  return out.sort((a, b) => a.time - b.time);
}

/** The body as text, or undefined past the size cap. */
async function capped(response: Response): Promise<string | undefined> {
  const reader = response.body?.getReader();
  if (!reader) return undefined;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      void reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(all);
}

interface Kept {
  at: number;
  events: CalendarEvent[];
}

/** Whether the trader has let the extension read the feed's host. */
export const calendarAllowed = () =>
  chrome.permissions.contains({ origins: FEED_ORIGINS }).catch(() => false);

/** Asks Chrome for the feed's host; only from a click. */
export const allowCalendar = () =>
  chrome.permissions.request({ origins: FEED_ORIGINS }).catch(() => false);

let failedAt = 0;

/**
 * This week's events: the kept copy while it's under an hour old, else a
 * fresh read (the kept copy again if that fails, however old).
 */
export async function weekEvents(): Promise<{ events: CalendarEvent[]; at: number }> {
  const kept = (await chrome.storage.local.get(KEY))[KEY] as Kept | undefined;
  const now = Date.now();
  if (kept && now - kept.at < FRESH_MS) return kept;
  if (now - failedAt < RETRY_MS) {
    if (kept) return kept;
    throw new Error("unavailable");
  }
  try {
    const response = await fetch(FEED, {
      redirect: "error",
      credentials: "omit",
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status !== 200) throw new Error(`status ${response.status}`);
    const text = await capped(response);
    if (text === undefined) throw new Error("too large");
    const fresh: Kept = { at: now, events: parseEvents(text) };
    await chrome.storage.local.set({ [KEY]: fresh });
    return fresh;
  } catch (e) {
    failedAt = now;
    if (kept) return kept;
    throw e;
  }
}
