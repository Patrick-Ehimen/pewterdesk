// Where the bar replay's controls sit on the chart, once dragged: a share of
// the room the chart leaves them (as the starred tools' bar), so they stay on
// the chart at any size. Kept on this machine for every chart; nothing kept
// means the default, centred near the foot of the chart.

const KEY = "pd.replayBar";

export interface ReplayBarPlace {
  /** 0 at the left and top of the chart, 1 at the right and bottom. */
  x: number;
  y: number;
}

const share = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : undefined;

/** A kept place, as far as it reads. */
export function replayBarFrom(raw: unknown): ReplayBarPlace | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const s = raw as Record<string, unknown>;
  const x = share(s.x);
  const y = share(s.y);
  return x === undefined || y === undefined ? undefined : { x, y };
}

export function loadReplayBar(): ReplayBarPlace | undefined {
  try {
    return replayBarFrom(JSON.parse(localStorage.getItem(KEY) ?? "null"));
  } catch {
    return undefined;
  }
}

/** `undefined` forgets it: back to the default. */
export function saveReplayBar(place: ReplayBarPlace | undefined) {
  try {
    if (place) localStorage.setItem(KEY, JSON.stringify(place));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage unavailable; the bar just won't remember.
  }
}
