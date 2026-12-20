// The watchlist's named lists (design/extension 01d), after the app's
// watchlists: Starred, plus the trader's own (Majors, Memes, ...), each a
// name and its coins in the trader's order. Kept in `chrome.storage.local`
// under `lists`; the list on screen is `settings.watchList`.

export interface WatchList {
  id: string;
  name: string;
  coins: string[];
}

/** The starred coins' list, which can't be renamed or deleted. */
export const STARRED = "starred";

/** At most this many lists, and this long a name. */
export const MAX_LISTS = 20;
export const MAX_NAME = 24;

export const DEFAULT_LISTS: WatchList[] = [
  { id: "majors", name: "Majors", coins: ["BTC", "ETH", "SOL", "XRP", "BNB"] },
  { id: "memes", name: "Memes", coins: ["DOGE", "PEPE", "WIF", "BONK", "FARTCOIN"] },
];

/** Why a name can't be used, or undefined when it can. */
export function nameProblem(
  name: string,
  lists: readonly WatchList[],
  except?: string,
): "empty" | "long" | "taken" | undefined {
  const n = name.trim();
  if (!n) return "empty";
  if (n.length > MAX_NAME) return "long";
  const lower = n.toLowerCase();
  if (lower === "starred") return "taken";
  if (lists.some((l) => l.id !== except && l.name.toLowerCase() === lower)) return "taken";
  return undefined;
}

/** A fresh id for a list, unlike any in `lists`. */
function freshId(lists: readonly WatchList[]): string {
  const ids = new Set(lists.map((l) => l.id));
  let id: string;
  do id = `l${Math.random().toString(36).slice(2, 8)}`;
  while (ids.has(id) || id === STARRED);
  return id;
}

/** `lists` with a new, empty list named `name` at the end, and its id; unchanged if it can't be made. */
export function addList(
  lists: readonly WatchList[],
  name: string,
  coins: string[] = [],
): { lists: WatchList[]; id?: string } {
  if (nameProblem(name, lists) || lists.length >= MAX_LISTS) return { lists: [...lists] };
  const id = freshId(lists);
  return { lists: [...lists, { id, name: name.trim(), coins: [...coins] }], id };
}

export function renameList(lists: readonly WatchList[], id: string, name: string): WatchList[] {
  if (nameProblem(name, lists, id)) return [...lists];
  return lists.map((l) => (l.id === id ? { ...l, name: name.trim() } : l));
}

export function removeList(lists: readonly WatchList[], id: string): WatchList[] {
  return lists.filter((l) => l.id !== id);
}

/** `lists` with list `id` moved one place up (`-1`) or down (`1`). */
export function moveList(lists: readonly WatchList[], id: string, by: -1 | 1): WatchList[] {
  const out = [...lists];
  const i = out.findIndex((l) => l.id === id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= out.length) return out;
  [out[i], out[j]] = [out[j] as WatchList, out[i] as WatchList];
  return out;
}

/** `coins` with `coin` added at the end, or taken out if it's there. */
export function toggleCoin(coins: readonly string[], coin: string): string[] {
  return coins.includes(coin) ? coins.filter((c) => c !== coin) : [...coins, coin];
}
