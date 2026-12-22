// The chart's "Go to date": a day and an optional time, typed on this
// machine's clock (the chart draws in its time zone), turned into the UTC
// seconds the chart works in. Plain logic; the panel is `ChartGoTo.tsx`.

const pad = (n: number) => String(n).padStart(2, "0");

/** A date input's value ("2025-01-21") for `ms` on this machine's clock. */
export function dayInput(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * UTC seconds of `day` ("YYYY-MM-DD") at `time` ("HH:MM", midnight when
 * empty) on this machine's clock, or undefined when either doesn't read.
 */
export function localMoment(day: string, time = ""): number | undefined {
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day.trim());
  if (!d) return undefined;
  const t = time.trim() === "" ? ["", "0", "0"] : /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (!t) return undefined;
  const [y, m, dd, hh, mm] = [d[1], d[2], d[3], t[1], t[2]].map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  if (m < 1 || m > 12 || dd < 1 || dd > 31 || hh > 23 || mm > 59) return undefined;
  const at = new Date(y, m - 1, dd, hh, mm);
  // 31 February rolls into March: not a date.
  if (at.getMonth() !== m - 1 || at.getDate() !== dd) return undefined;
  return Math.floor(at.getTime() / 1000);
}

/**
 * Where a replay starts so the moment asked for is still to come: the newest
 * candle shown is the one before it, and playing reveals the date's own.
 */
export const replayStartFor = (time: number) => time - 1;

/** Candles the "last N" field takes: a handful at least, and no more than a chart holds well. */
export const LAST_CANDLES_MIN = 5;
export const LAST_CANDLES_MAX = 5000;

/** A typed count of candles, or undefined when it isn't one the chart can show. */
export function candleCount(text: string): number | undefined {
  const n = Number(text.trim());
  return Number.isInteger(n) && n >= LAST_CANDLES_MIN && n <= LAST_CANDLES_MAX ? n : undefined;
}

/**
 * The logical range (bar indexes) that shows the newest `n` of `count` bars,
 * with `margin` empty bars kept right of the newest, as the chart opens.
 */
export function lastCandlesRange(count: number, n: number, margin: number) {
  const to = count - 1 + margin;
  return { from: Math.max(-0.5, count - n - 0.5), to };
}

/** How long `n` candles of `intervalMs` cover: in days from a day up, else in hours. */
export function candleSpan(n: number, intervalMs: number): { days: number } | { hours: number } {
  const hours = (n * intervalMs) / 3_600_000;
  return hours >= 24 ? { days: Math.round(hours / 24) } : { hours: Math.max(1, Math.round(hours)) };
}
