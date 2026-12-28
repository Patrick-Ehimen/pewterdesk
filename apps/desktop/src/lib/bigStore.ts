import type { BigDay } from "./bigHistory";

/**
 * Past days' big trades on this machine, in IndexedDB: a row per market and
 * day, so no day's file is downloaded twice. Public market data only,
 * nothing of an account. Where IndexedDB can't open, they last the session.
 */

const DB = "pewterdesk-big";
const DAYS = "days";
/** Longer than the most a chart shows. */
const KEEP_DAYS = 35;

interface Row extends BigDay {
  key: string;
}

let opening: Promise<IDBDatabase | undefined> | undefined;

function db(): Promise<IDBDatabase | undefined> {
  opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => {
        req.result
          .createObjectStore(DAYS, { keyPath: ["key", "date"] })
          .createIndex("date", "date");
      };
      req.onsuccess = () => {
        resolve(req.result);
        prune(req.result);
      };
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
  return opening;
}

function prune(d: IDBDatabase) {
  try {
    const before = new Date(Date.now() - KEEP_DAYS * 86_400_000).toISOString().slice(0, 10);
    const req = d
      .transaction(DAYS, "readwrite")
      .objectStore(DAYS)
      .index("date")
      .openCursor(IDBKeyRange.upperBound(before));
    req.onsuccess = () => {
      req.result?.delete();
      req.result?.continue();
    };
  } catch {
    // They go another time.
  }
}

export async function loadBigDays(key: string): Promise<BigDay[]> {
  const d = await db();
  if (!d) return [];
  return new Promise((resolve) => {
    try {
      const req = d
        .transaction(DAYS)
        .objectStore(DAYS)
        .getAll(IDBKeyRange.bound([key, ""], [key, "~"]));
      req.onsuccess = () => resolve(req.result as Row[]);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveBigDay(key: string, day: BigDay): Promise<void> {
  const d = await db();
  try {
    d?.transaction(DAYS, "readwrite")
      .objectStore(DAYS)
      .put({ ...day, key } satisfies Row);
  } catch {
    // Storage unavailable or full: it's kept while the app is open.
  }
}
