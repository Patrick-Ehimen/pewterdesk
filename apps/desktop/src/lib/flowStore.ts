import type { BookSample, FlowMinute } from "@pewterdesk/ui";
import { RECORD_FULL_MS, RECORD_KEEP_MS, RECORD_THIN_MS } from "./flowRecord";

/**
 * The order flow recorder's storage on this machine: each market's book
 * samples and its trades by the minute, in IndexedDB (local storage is too
 * small), under the market's key (`venue:market`). Public market data only,
 * nothing of an account. Kept `RECORD_KEEP_MS`; where IndexedDB can't open,
 * a recording lasts the session.
 */

const DB = "pewterdesk-flow";
const BOOKS = "books";
const MINUTES = "minutes";

interface BookRow {
  key: string;
  time: number;
  bid: number;
  ask: number;
  prices: Float32Array;
  sizes: Float32Array;
}

interface MinuteRow extends FlowMinute {
  key: string;
}

let opening: Promise<IDBDatabase | undefined> | undefined;

function db(): Promise<IDBDatabase | undefined> {
  opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(BOOKS, { keyPath: ["key", "time"] });
        req.result.createObjectStore(MINUTES, { keyPath: ["key", "start"] });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
  return opening;
}

/** Runs `work` in one transaction over `stores`; resolves when it's done (or failed). */
async function within(
  stores: string[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => void,
): Promise<boolean> {
  const d = await db();
  if (!d) return false;
  return new Promise((resolve) => {
    try {
      const tx = d.transaction(stores, mode);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
      work(tx);
    } catch {
      resolve(false);
    }
  });
}

/** Every row of `store` under `key` from `from` on, oldest first. */
async function rows<T>(store: string, key: string, from: number): Promise<T[]> {
  const out: T[] = [];
  await within([store], "readonly", (tx) => {
    const req = tx
      .objectStore(store)
      .getAll(IDBKeyRange.bound([key, from], [key, Number.MAX_SAFE_INTEGER]));
    req.onsuccess = () => out.push(...(req.result as T[]));
  });
  return out;
}

const toFloat32 = (a: Float32Array | Float64Array) =>
  a instanceof Float32Array ? a : Float32Array.from(a);

export function saveSamples(key: string, samples: readonly BookSample[]): Promise<boolean> {
  if (samples.length === 0) return Promise.resolve(true);
  return within([BOOKS], "readwrite", (tx) => {
    const store = tx.objectStore(BOOKS);
    for (const s of samples) {
      const row: BookRow = {
        key,
        time: s.time,
        bid: s.bid,
        ask: s.ask,
        prices: toFloat32(s.prices),
        sizes: toFloat32(s.sizes),
      };
      store.put(row);
    }
  });
}

export async function loadSamples(key: string, from: number): Promise<BookSample[]> {
  const got = await rows<BookRow>(BOOKS, key, from);
  return got
    .filter((r) => r.prices instanceof Float32Array && r.sizes instanceof Float32Array)
    .map((r) => ({ time: r.time, bid: r.bid, ask: r.ask, prices: r.prices, sizes: r.sizes }));
}

export function saveMinutes(key: string, minutes: readonly FlowMinute[]): Promise<boolean> {
  if (minutes.length === 0) return Promise.resolve(true);
  return within([MINUTES], "readwrite", (tx) => {
    const store = tx.objectStore(MINUTES);
    for (const m of minutes) {
      const row: MinuteRow = { key, ...m };
      store.put(row);
    }
  });
}

export async function loadMinutes(key: string, from: number): Promise<FlowMinute[]> {
  const got = await rows<MinuteRow>(MINUTES, key, from);
  return got
    .filter((r) => Array.isArray(r.prices) && Array.isArray(r.buys) && Array.isArray(r.sells))
    .map(({ start, prices, buys, sells, complete }) => ({
      start,
      prices,
      buys,
      sells,
      complete: complete === true,
    }));
}

/**
 * Drops `key`'s rows past the keep and thins its samples older than an
 * hour to one per `RECORD_THIN_MS`, as `thinSamples` does in memory.
 */
export function pruneStore(key: string, now: number): Promise<boolean> {
  const oldest = now - RECORD_KEEP_MS;
  const full = now - RECORD_FULL_MS;
  return within([BOOKS, MINUTES], "readwrite", (tx) => {
    const past = IDBKeyRange.bound([key, 0], [key, oldest], false, true);
    tx.objectStore(BOOKS).delete(past);
    tx.objectStore(MINUTES).delete(past);
    let slot = Number.NaN;
    const thin = tx
      .objectStore(BOOKS)
      .openCursor(IDBKeyRange.bound([key, oldest], [key, full], false, true));
    thin.onsuccess = () => {
      const cursor = thin.result;
      if (!cursor) return;
      const at = Math.floor((cursor.value as BookRow).time / RECORD_THIN_MS);
      if (at === slot) cursor.delete();
      else slot = at;
      cursor.continue();
    };
  });
}

/**
 * Drops every market's rows past the keep, those no longer recorded
 * included: once a session, as it walks every row.
 */
export function pruneAll(now: number): Promise<boolean> {
  const oldest = now - RECORD_KEEP_MS;
  return within([BOOKS, MINUTES], "readwrite", (tx) => {
    for (const name of [BOOKS, MINUTES]) {
      const walk = tx.objectStore(name).openCursor();
      walk.onsuccess = () => {
        const cursor = walk.result;
        if (!cursor) return;
        const row = cursor.value as { time?: number; start?: number };
        if ((row.time ?? row.start ?? 0) < oldest) cursor.delete();
        cursor.continue();
      };
    }
  });
}
