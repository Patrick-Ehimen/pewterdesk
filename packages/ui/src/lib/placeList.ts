/** Off the window's edges, and between a field and its list, in px. */
const GAP = 4;
const EDGE = 8;

/**
 * Where a list of `list`'s size goes by `anchor`: under it, above where there's
 * no room below and more above, and always inside the window.
 */
export function placeBy(
  anchor: { top: number; bottom: number; left: number },
  list: { width: number; height: number },
  room: { width: number; height: number },
): { top: number; left: number } {
  const below = anchor.bottom + GAP;
  const above = anchor.top - GAP - list.height;
  const fits = below + list.height <= room.height - EDGE;
  const top = !fits && anchor.top > room.height - anchor.bottom ? above : below;
  const inside = (at: number, size: number, max: number) =>
    Math.max(EDGE, Math.min(at, max - size - EDGE));
  return {
    top: inside(top, list.height, room.height),
    left: inside(anchor.left, list.width, room.width),
  };
}

/** Puts a `position: fixed` list by its field, whatever box its fixed position counts from. */
export function placeList(list: HTMLElement, anchor: Element) {
  list.style.top = "0px";
  list.style.left = "0px";
  // A dialog with a transform of its own holds fixed things in it: take its corner off.
  const origin = list.getBoundingClientRect();
  const at = placeBy(anchor.getBoundingClientRect(), origin, {
    width: window.innerWidth,
    height: window.innerHeight,
  });
  list.style.top = `${at.top - origin.top}px`;
  list.style.left = `${at.left - origin.left}px`;
}
