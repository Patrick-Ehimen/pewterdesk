/**
 * Notes' pictures on this machine: each one's bytes as a `data:` URL (the
 * webview's CSP allows those for images, not `blob:`), in IndexedDB under
 * the picture's id - local storage is too small for photos. Kept here
 * signed in or not, so a note's pictures show without the network; the
 * cloud's copy is for other machines. Where IndexedDB can't open, they
 * last this session.
 */

const DB = "pewterdesk-notes";
const STORE = "images";

let opening: Promise<IDBDatabase | undefined> | undefined;
const memory = new Map<string, string>();

function db(): Promise<IDBDatabase | undefined> {
  opening ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
  return opening;
}

function run<T>(
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T | undefined> {
  return db().then(
    (d) =>
      new Promise<T | undefined>((resolve) => {
        if (!d) return resolve(undefined);
        try {
          const req = op(d.transaction(STORE, mode).objectStore(STORE));
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      }),
  );
}

/** A picture's `data:` URL, or nothing if this machine doesn't have it. */
export async function readImage(id: string): Promise<string | undefined> {
  const held = memory.get(id);
  if (held) return held;
  const url = await run<unknown>("readonly", (s) => s.get(id));
  return typeof url === "string" && url.startsWith("data:image/") ? url : undefined;
}

export async function keepImage(id: string, url: string): Promise<void> {
  // Held in memory only where IndexedDB didn't take it.
  const key = await run<IDBValidKey>("readwrite", (s) => s.put(url, id));
  if (key === undefined) memory.set(id, url);
}

export async function forgetImage(id: string): Promise<void> {
  memory.delete(id);
  await run("readwrite", (s) => s.delete(id));
}

/** `bytes` as a `data:` URL of `type`. */
export function dataUrl(bytes: Uint8Array<ArrayBuffer>, type: "png" | "jpeg"): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([bytes], { type: `image/${type}` }));
  });
}

/** A `data:` URL's bytes again, to upload. */
export function urlBytes(url: string): Uint8Array {
  const b64 = url.slice(url.indexOf(",") + 1);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
