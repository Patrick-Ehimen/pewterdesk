// The app's notifications, through one door: everything worth telling the
// user (an order, a fill, a position change, a fired alert, a liquidation
// warning) goes to `notifyEvent`, which records it in the notification
// centre and delivers it where the settings say: a toast in the app, a
// desktop notification when the app isn't in front, a sound. Kept on this
// machine in browser storage, and in PewterDesk Cloud once the trader signs
// in (`notesCloud.ts`), so they survive a reinstall and follow the trader.

import { type ToastTone, toast } from "@pewterdesk/ui";
import { desktopNotify } from "./notify";
import { FIXED_SOUNDS, playSound, SOUNDS, type SoundId, type SoundKind } from "./sound";

/**
 * What a notification is about; each has its own settings and sound. Alerts
 * are split by where they come from, so each can sound different: the
 * trader's own market alerts, followed traders, the scans and watches, and
 * the Ideas page's levels. Quotes are a trading quote now and then
 * (`useTradingQuotes`).
 */
export const NOTE_TYPES = [
  "order",
  "fill",
  "position",
  "alert",
  "trader",
  "scan",
  "idea",
  "quote",
  "risk",
] as const;
export type NoteType = (typeof NOTE_TYPES)[number];

/** Where a notification can be delivered. */
export const NOTE_CHANNELS = ["toast", "desktop", "sound"] as const;
export type NoteChannel = (typeof NOTE_CHANNELS)[number];

/** One entry in the notification centre. */
export interface AppNote {
  id: string;
  type: NoteType;
  title: string;
  body?: string;
  tone: ToastTone;
  /** Milliseconds since the Unix epoch. */
  time: number;
  read: boolean;
  /** The market it's about, to jump to: a venue id and `Market::id`. */
  venue?: string;
  market?: string;
}

export interface NoteSettings {
  /** Do not disturb: everything is still recorded, but only liquidation risk is delivered. */
  dnd: boolean;
  types: Record<NoteType, Record<NoteChannel, boolean>>;
  /** The sound each type plays, when its sound is on. */
  sounds: Record<NoteType, SoundId>;
}

export const DEFAULT_NOTE_SETTINGS: NoteSettings = {
  dnd: false,
  types: {
    order: { toast: true, desktop: false, sound: true },
    fill: { toast: true, desktop: true, sound: true },
    position: { toast: true, desktop: true, sound: true },
    alert: { toast: true, desktop: true, sound: true },
    trader: { toast: true, desktop: true, sound: true },
    scan: { toast: true, desktop: true, sound: true },
    idea: { toast: true, desktop: true, sound: true },
    quote: { toast: true, desktop: true, sound: false },
    risk: { toast: true, desktop: true, sound: true },
  },
  sounds: {
    order: "order",
    fill: "fill",
    position: "fill",
    alert: "alert",
    trader: "marimba",
    scan: "pulse",
    idea: "chime",
    quote: "bell",
    risk: "siren",
  },
};

const LOG_KEY = "pd.notifications.log";
const SETTINGS_KEY = "pd.notifications.settings";
/** The old single switch for desktop notifications, read once to carry it over. */
const LEGACY_KEY = "pd.notifications";
/** Notifications kept in the centre; older ones drop off. */
export const MAX_NOTES = 200;

type Store = Pick<Storage, "getItem" | "setItem">;

function storage(): Store | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isType = (v: unknown): v is NoteType => NOTE_TYPES.some((t) => t === v);
const isSplitAlert = (type: NoteType) => type === "trader" || type === "scan" || type === "idea";
const isTone = (v: unknown): v is ToastTone =>
  v === "neutral" || v === "buy" || v === "sell" || v === "warn";

function isNote(v: unknown): v is AppNote {
  return (
    isRecord(v) &&
    typeof v.id === "string" &&
    isType(v.type) &&
    typeof v.title === "string" &&
    (v.body === undefined || typeof v.body === "string") &&
    isTone(v.tone) &&
    typeof v.time === "number" &&
    typeof v.read === "boolean"
  );
}

export function loadNotes(store: Store | undefined = storage()): AppNote[] {
  try {
    const saved: unknown = JSON.parse(store?.getItem(LOG_KEY) ?? "[]");
    return Array.isArray(saved) ? saved.filter(isNote).slice(0, MAX_NOTES) : [];
  } catch {
    return [];
  }
}

export function loadNoteSettings(store: Store | undefined = storage()): NoteSettings {
  const defaults = DEFAULT_NOTE_SETTINGS;
  try {
    const saved: unknown = JSON.parse(store?.getItem(SETTINGS_KEY) ?? "null");
    if (!isRecord(saved)) {
      // Before per-type settings there was one switch: off meant no desktop notifications.
      if (store?.getItem(LEGACY_KEY) !== "off") return defaults;
      const types = { ...defaults.types };
      for (const type of NOTE_TYPES) types[type] = { ...types[type], desktop: false };
      return { ...defaults, types };
    }
    const savedTypes = isRecord(saved.types) ? saved.types : {};
    const types = { ...defaults.types };
    for (const type of NOTE_TYPES) {
      // The kinds split out of "alert" start as alerts were set.
      const row = savedTypes[type] ?? (isSplitAlert(type) ? savedTypes.alert : undefined);
      if (!isRecord(row)) continue;
      const next = { ...types[type] };
      for (const channel of NOTE_CHANNELS) {
        if (typeof row[channel] === "boolean") next[channel] = row[channel];
      }
      types[type] = next;
    }
    const savedSounds = isRecord(saved.sounds) ? saved.sounds : {};
    const sounds = { ...defaults.sounds };
    for (const type of NOTE_TYPES) {
      const sound = SOUNDS.find((id) => id === savedSounds[type]);
      if (sound) sounds[type] = sound;
    }
    return { dnd: saved.dnd === true, types, sounds };
  } catch {
    return defaults;
  }
}

/**
 * Where a notification of `type` goes under `settings`. `only`, when
 * given, narrows it further (an alert's own choice of channels). Do not
 * disturb holds back everything but liquidation risk.
 */
export function channelsFor(
  settings: NoteSettings,
  type: NoteType,
  only?: readonly NoteChannel[],
): NoteChannel[] {
  if (settings.dnd && type !== "risk") return [];
  return NOTE_CHANNELS.filter((c) => settings.types[type][c] && (!only || only.includes(c)));
}

/** `notes` with a new one at the front, capped. */
export function withNote(notes: readonly AppNote[], note: AppNote): AppNote[] {
  return [note, ...notes].slice(0, MAX_NOTES);
}

// The live state: one store for the session, shared by whatever shows it.

let notes: readonly AppNote[] = loadNotes();
let settings: NoteSettings = loadNoteSettings();
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}
function persist(key: string, value: unknown) {
  try {
    storage()?.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or off: it lasts this session.
  }
}

export function subscribeNotes(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
export const currentNotes = () => notes;
export const currentNoteSettings = () => settings;

export function setNoteSettings(next: NoteSettings) {
  settings = next;
  persist(SETTINGS_KEY, next);
  emit();
}

export function markNotesRead(ids?: readonly string[]) {
  const which = ids && new Set(ids);
  if (!notes.some((n) => !n.read && (!which || which.has(n.id)))) return;
  notes = notes.map((n) => (!n.read && (!which || which.has(n.id)) ? { ...n, read: true } : n));
  persist(LOG_KEY, notes);
  emit();
}

/**
 * Takes in notifications kept in the cloud: new ones join the centre, in
 * time order, and one read on either side is read. Nothing is delivered
 * again: they're records, not new events.
 */
export function mergeNotes(remote: readonly AppNote[]) {
  const byId = new Map(notes.map((n) => [n.id, n]));
  let changed = false;
  for (const r of remote.filter(isNote)) {
    const held = byId.get(r.id);
    if (!held) {
      byId.set(r.id, r);
      changed = true;
    } else if (r.read && !held.read) {
      byId.set(r.id, { ...held, read: true });
      changed = true;
    }
  }
  if (!changed) return;
  notes = [...byId.values()].sort((a, b) => b.time - a.time).slice(0, MAX_NOTES);
  persist(LOG_KEY, notes);
  emit();
}

export function clearNotes() {
  if (notes.length === 0) return;
  notes = [];
  persist(LOG_KEY, notes);
  emit();
}

export interface NoteInput {
  type: NoteType;
  title: string;
  body?: string;
  tone?: ToastTone;
  /** The sound to play, if this type's sound is on. */
  sound?: SoundKind;
  venue?: string;
  market?: string;
  /** Narrows delivery to these channels (an alert's own choice). */
  only?: readonly NoteChannel[];
  /** Keeps it off the desktop even if the type allows it (something else shows it there). */
  noDesktop?: boolean;
}

/**
 * Records a notification and delivers it where the settings say. Callable
 * from anywhere, React or not.
 */
export function notifyEvent(input: NoteInput): void {
  const tone = input.tone ?? "neutral";
  const channels = channelsFor(settings, input.type, input.only);
  notes = withNote(notes, {
    id: crypto.randomUUID(),
    type: input.type,
    title: input.title,
    body: input.body,
    tone,
    time: Date.now(),
    // Unread until it's opened in the centre, or marked read or cleared there,
    // even when a toast showed it: a toast goes by and is easy to miss.
    read: false,
    venue: input.venue,
    market: input.market,
  });
  persist(LOG_KEY, notes);
  emit();
  if (channels.includes("toast")) toast({ title: input.title, body: input.body, tone });
  if (channels.includes("desktop") && !input.noDesktop) {
    void desktopNotify(input.title, input.body);
  }
  if (channels.includes("sound") && input.sound) playSound(soundFor(settings, input));
}

/**
 * The sound a notification plays: a refusal, a cancel or a save keeps its
 * own, so it's heard for what it is; anything else plays its type's sound
 * as set in Settings.
 */
export function soundFor(
  current: NoteSettings,
  input: Pick<NoteInput, "type" | "sound">,
): SoundId | SoundKind {
  if (input.sound && FIXED_SOUNDS.includes(input.sound)) return input.sound;
  return current.sounds[input.type];
}
