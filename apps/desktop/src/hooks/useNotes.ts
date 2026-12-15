import { useEffect, useSyncExternalStore } from "react";
import { CloudError, cloudClient } from "../api/cloudClient";
import { dataUrl, forgetImage, keepImage, readImage, urlBytes } from "../lib/noteImages";
import {
  byRecent,
  imageType,
  isEmptyNote,
  mergeNotes,
  type Note,
  type NoteImage,
  newNoteId,
  restoreNote,
} from "../lib/notes";

/** How long a note waits after a change before it's written to the cloud. */
const SAVE_MS = 800;
const KEY = "pd.notes";

export type NotesSync =
  /** Not signed in: kept on this machine only. */
  | { state: "local" }
  | { state: "syncing" }
  | { state: "synced" }
  | { state: "error"; error: string };

interface NotesState {
  notes: readonly Note[];
  sync: NotesSync;
}

/**
 * The notes panel's notes: one store for the session. Every change is kept
 * on this machine at once (`pd.notes`), so notes are there signed out and
 * after a restart; signed in to PewterDesk Cloud, each is written there a
 * moment after it changes, and the two copies are merged on sign-in (the
 * later change wins; a note deleted here stays deleted).
 */
let state: NotesState = { notes: [], sync: { state: "local" } };
/** Ids deleted here and not yet deleted in the cloud. */
let deleted = new Set<string>();
/** Pictures' cloud paths removed here and not yet deleted there. */
let deletedImages = new Set<string>();
/** Pictures going up now, by id. */
const uploading = new Set<string>();
let signedIn = false;
let onSignedOut: (() => void) | undefined;
const listeners = new Set<() => void>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function set(next: Partial<NotesState>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

function load() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as {
      notes?: unknown[];
      deleted?: unknown[];
      deletedImages?: unknown[];
    };
    const notes = (raw.notes ?? []).flatMap((n) => {
      const id = (n as { id?: unknown })?.id;
      const note = restoreNote(id, n);
      return note ? [note] : [];
    });
    deleted = new Set((raw.deleted ?? []).filter((x): x is string => typeof x === "string"));
    deletedImages = new Set(
      (raw.deletedImages ?? []).filter((x): x is string => typeof x === "string"),
    );
    state = { ...state, notes: notes.sort(byRecent) };
  } catch {
    // Unreadable: no notes yet.
  }
}

function keep() {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({
        notes: state.notes,
        deleted: [...deleted],
        deletedImages: [...deletedImages],
      }),
    );
  } catch {
    // Full or off: kept for this session.
  }
}

if (typeof window !== "undefined") {
  load();
  // The main window and the floating notes window keep one set of notes:
  // a change kept by the other is read here too.
  window.addEventListener("storage", (e) => {
    if (e.key !== KEY) return;
    load();
    for (const listener of listeners) listener();
  });
}

function failed(e: unknown): string {
  if (e instanceof CloudError && e.signedOut) {
    // The session ended: notes stay here, and go up again on the next sign-in.
    signedIn = false;
    set({ sync: { state: "local" } });
    onSignedOut?.();
  }
  return e instanceof Error ? e.message : String(e);
}

const upload = (n: Note) => {
  const { id, ...data } = n;
  return cloudClient.put("notes", { id, data });
};

function write(n: Note) {
  if (!signedIn) return;
  // An empty note isn't worth a row; it's dropped when the panel moves on.
  if (isEmptyNote(n)) return;
  set({ sync: { state: "syncing" } });
  upload(n).then(
    () => {
      set({ sync: { state: "synced" } });
      void pushImages();
    },
    (e) => set({ sync: { state: "error", error: failed(e) } }),
  );
}

/**
 * Signed in, every picture not in the cloud yet goes up (from this
 * machine's copy), and its note is saved again with the path Rust gave it.
 */
async function pushImages() {
  for (const n of state.notes) {
    for (const img of n.images) {
      if (!signedIn) return;
      if (img.path || uploading.has(img.id)) continue;
      const url = await readImage(img.id);
      if (!url) continue;
      uploading.add(img.id);
      try {
        const path = await cloudClient.upload(urlBytes(url));
        // The note as it is now: it may have changed, or lost the picture, meanwhile.
        const now = state.notes.find((x) => x.id === n.id);
        if (!now?.images.some((i) => i.id === img.id)) {
          deletedImages.add(path);
          keep();
          continue;
        }
        saveNote({
          ...now,
          images: now.images.map((i) => (i.id === img.id ? { ...i, path } : i)),
          updatedAt: Date.now(),
        });
      } catch (e) {
        set({ sync: { state: "error", error: failed(e) } });
        return;
      } finally {
        uploading.delete(img.id);
      }
    }
  }
}

/** Signed in, pictures removed here are deleted from the cloud too. */
async function flushDeletedImages() {
  for (const path of [...deletedImages]) {
    if (!signedIn) return;
    try {
      await cloudClient.removeAttachment(path);
    } catch (e) {
      // Signed out: tried again next time. Anything else (already gone,
      // another account's): nothing more to do.
      if (e instanceof CloudError && e.signedOut) return void failed(e);
    }
    deletedImages.delete(path);
    keep();
  }
}

async function signIn() {
  signedIn = true;
  set({ sync: { state: "syncing" } });
  try {
    const rows = await cloudClient.list<unknown>("notes");
    const cloud = rows.flatMap((r) => {
      const n = restoreNote(r.id, r.data);
      return n ? [n] : [];
    });
    const { notes, toPush } = mergeNotes(state.notes, cloud, deleted);
    set({ notes });
    keep();
    for (const id of [...deleted]) {
      if (cloud.some((n) => n.id === id)) await cloudClient.remove("notes", id);
      deleted.delete(id);
    }
    for (const n of toPush) if (!isEmptyNote(n)) await upload(n);
    keep();
    set({ sync: { state: "synced" } });
    void flushDeletedImages();
    void pushImages();
  } catch (e) {
    set({ sync: { state: "error", error: failed(e) } });
  }
}

/** Puts `note` in (new or changed): kept here at once, written to the cloud shortly. */
export function saveNote(note: Note) {
  const others = state.notes.filter((n) => n.id !== note.id);
  set({ notes: [note, ...others].sort(byRecent) });
  keep();
  clearTimeout(timers.get(note.id));
  timers.set(
    note.id,
    setTimeout(() => {
      timers.delete(note.id);
      write(note);
    }, SAVE_MS),
  );
}

/** Deletes a note, here and (signed in) in the cloud. */
export function removeNote(id: string) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  const had = state.notes.find((n) => n.id === id);
  set({ notes: state.notes.filter((n) => n.id !== id) });
  for (const img of had?.images ?? []) dropImage(img);
  // An empty note never went up: nothing to delete there.
  if (!had || isEmptyNote(had)) {
    keep();
    return;
  }
  deleted.add(id);
  keep();
  if (!signedIn) return;
  cloudClient.remove("notes", id).then(
    () => {
      deleted.delete(id);
      keep();
    },
    (e) => set({ sync: { state: "error", error: failed(e) } }),
  );
}

/** A picture gone from its note: off this machine, and (when it went up) the cloud. */
function dropImage(img: NoteImage) {
  void forgetImage(img.id);
  if (!img.path) return;
  deletedImages.add(img.path);
  keep();
  if (signedIn) void flushDeletedImages();
}

/**
 * Pictures from files (picked, pasted or dropped), kept on this machine,
 * for a note to take: PNG or JPEG, up to 5 MB, checked by their bytes, not
 * their names. `room` is how many more the note can hold. What was taken,
 * and how many files weren't.
 */
export async function takeImages(
  files: Iterable<File>,
  room: number,
): Promise<{ images: NoteImage[]; refused: number }> {
  const images: NoteImage[] = [];
  let refused = 0;
  for (const file of files) {
    if (images.length >= room) {
      refused++;
      continue;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const type = imageType(bytes);
    if (!type) {
      refused++;
      continue;
    }
    const id = newNoteId();
    await keepImage(id, await dataUrl(bytes, type));
    images.push({ id, type });
  }
  return { images, refused };
}

/**
 * Pictures taken out of a note's text a moment ago, by id: held (bytes and
 * all) until the note is left, so Undo can put them back. `releaseImages`
 * then lets go of those no note shows.
 */
const held = new Map<string, NoteImage>();

/** Holds pictures a note no longer shows, for Undo. */
export function holdImages(images: Iterable<NoteImage>) {
  for (const img of images) held.set(img.id.toLowerCase(), img);
}

/** A picture held for Undo, by id. */
export const heldImage = (id: string): NoteImage | undefined => held.get(id.toLowerCase());

/** Lets go of held pictures that no note shows now: off this machine, and the cloud. */
export function releaseImages() {
  const shown = new Set(state.notes.flatMap((n) => n.images.map((i) => i.id.toLowerCase())));
  for (const [id, img] of held) {
    held.delete(id);
    if (!shown.has(id)) dropImage(img);
  }
}

/**
 * A picture to show, as a `data:` URL: this machine's copy, or (signed in)
 * the cloud's, then kept here. Nothing when neither has it.
 */
export async function noteImageUrl(img: NoteImage): Promise<string | undefined> {
  const held = await readImage(img.id);
  if (held || !img.path || !signedIn) return held;
  try {
    const url = await cloudClient.attachment(img.path);
    await keepImage(img.id, url);
    return url;
  } catch {
    return undefined;
  }
}

/** Whether notes are in the cloud now (a picture on another machine can be fetched). */
export const notesSignedIn = () => signedIn;

// Writes still waiting go out at once if the window is closing.
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => {
    for (const [id, timer] of timers) {
      clearTimeout(timer);
      const n = state.notes.find((x) => x.id === id);
      if (n) write(n);
    }
    timers.clear();
  });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const snapshot = () => state;

/** Every note's text as it stands, for what reads them outside the panel (the quotes). */
export const currentNoteTexts = (): string[] => state.notes.map((n) => n.text);

/**
 * The notes, and whether they're in the cloud. `cloud` is whether the
 * trader is signed in to PewterDesk Cloud; `lost` is told when a call finds
 * the session gone.
 */
export function useNotes(cloud: boolean, lost?: () => void) {
  const current = useSyncExternalStore(subscribe, snapshot);
  useEffect(() => {
    if (lost) onSignedOut = lost;
  }, [lost]);
  useEffect(() => {
    if (cloud && !signedIn) void signIn();
    if (!cloud && signedIn) {
      signedIn = false;
      set({ sync: { state: "local" } });
    }
  }, [cloud]);
  return { notes: current.notes, sync: current.sync, save: saveNote, remove: removeNote };
}
