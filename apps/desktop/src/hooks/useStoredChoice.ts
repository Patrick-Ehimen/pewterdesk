import { useEffect, useState } from "react";

/**
 * The choices made while the app runs, by key. Read before browser storage,
 * so a choice holds when its page comes back even if storage couldn't keep
 * it (the market caches fill it); storage carries it across restarts.
 */
const remembered = new Map<string, string>();
/** Each key's hooks on screen, told when the choice is made from elsewhere. */
const listeners = new Map<string, Set<(value: string) => void>>();

/**
 * Makes the choice under `key` from outside its view (the palette's function
 * codes): kept as the view would keep it, and taken up by one on screen.
 */
export function setStoredChoice(key: string, value: string) {
  remembered.set(key, value);
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage unavailable or full: it holds for this session.
  }
  for (const listen of listeners.get(key) ?? []) listen(value);
}

/**
 * A small UI preference kept in browser storage, e.g. a view mode. Only
 * values in `allowed` are read back; anything else falls back.
 */
export function useStoredChoice<T extends string>(key: string, allowed: readonly T[], fallback: T) {
  const [value, setValue] = useState<T>(() => {
    const read = (saved: string | null | undefined) => allowed.find((a) => a === saved);
    try {
      return read(remembered.get(key)) ?? read(localStorage.getItem(key)) ?? fallback;
    } catch {
      return read(remembered.get(key)) ?? fallback;
    }
  });
  useEffect(() => {
    const listen = (next: string) => {
      const found = allowed.find((a) => a === next);
      if (found !== undefined) setValue(found);
    };
    let set = listeners.get(key);
    if (!set) {
      set = new Set();
      listeners.set(key, set);
    }
    set.add(listen);
    return () => {
      set.delete(listen);
    };
  }, [key, allowed]);
  useEffect(() => {
    remembered.set(key, value);
    try {
      localStorage.setItem(key, value);
    } catch {
      // Storage unavailable or full: it holds for this session, not a restart.
    }
  }, [key, value]);
  return [value, setValue] as const;
}
