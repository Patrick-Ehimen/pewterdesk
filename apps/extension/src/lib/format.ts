// Numbers as the extension shows them. Prices and sizes stay en-US in every
// language, as in the app.

const DAY_MS = 86_400_000;
const YEAR_SECS = 365 * 86_400;

export const num = (value: string | number | undefined | null): number =>
  value === undefined || value === null ? Number.NaN : Number(value);

/** Significant digits that suit the price's size: 98,412.5 · 38.214 · 0.01823. */
export function price(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  const digits = abs >= 1000 ? 1 : abs >= 10 ? 3 : abs >= 1 ? 4 : abs >= 0.01 ? 5 : 7;
  return value.toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

/** `value` with as many decimals as `price(ref)` shows: a move beside its price. */
export function priceAs(value: number, ref: number): string {
  if (!Number.isFinite(value) || !Number.isFinite(ref)) return "—";
  const decimals = price(ref).split(".")[1]?.length ?? 0;
  return value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** A signed percentage: +2.41%, −1.84%. `fraction` 0.0241 is +2.41%. */
export function pct(fraction: number, digits = 2): string {
  if (!Number.isFinite(fraction)) return "—";
  const v = fraction * 100;
  const text = Math.abs(v).toFixed(digits);
  return `${v > 0 ? "+" : v < 0 ? "−" : ""}${text}%`;
}

const UNITS = [
  [1e9, "B", 2],
  [1e6, "M", 1],
  [1e3, "k", 1],
  [1, "", 0],
] as const;

/** $412.8M, $1.21B, $9.4k: rounded first, so 999,960 reads $1.0M, not $1000.0k. */
export function usd(value: number): string {
  if (!Number.isFinite(value)) return "—";
  const abs = Math.abs(value);
  for (const [i, [div, unit, digits]] of UNITS.entries()) {
    const scaled = Number((abs / div).toFixed(digits));
    if (scaled < 1 && div > 1) continue;
    const [d, u, g] = (i > 0 && scaled >= 1000 ? UNITS[i - 1] : undefined) ?? [div, unit, digits];
    return `$${(value / d).toFixed(g)}${u}`;
  }
  return "$0";
}

/** A price in at most four characters, for the badge: 98k, 3612, 38.2, .018. */
export function badgePrice(value: number): string {
  if (!Number.isFinite(value)) return "···";
  const abs = Math.abs(value);
  if (abs >= 1e6) return `${(value / 1e6).toFixed(abs >= 1e7 ? 0 : 1)}m`;
  if (abs >= 1e4) return `${(value / 1e3).toFixed(0)}k`;
  if (abs >= 100) return value.toFixed(0);
  if (abs >= 10) return value.toFixed(1);
  if (abs >= 1) return value.toFixed(2);
  return value.toFixed(3).replace(/^0/, "");
}

/** The day's change as a fraction, from the summary's prices. */
export const dayChange = (mark: number, prevDay: number) =>
  prevDay > 0 ? mark / prevDay - 1 : Number.NaN;

/** A funding rate for one interval, annualised, as a fraction. */
export const apr = (rate: number, intervalSecs: number) =>
  intervalSecs > 0 ? rate * (YEAR_SECS / intervalSecs) : Number.NaN;

/** "14:32" in the machine's time zone. */
export const clock = (ms: number) =>
  new Date(ms).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

/** Whether `ms` was in the last day. */
export const withinDay = (ms: number, now = Date.now()) => now - ms < DAY_MS;

/** How long ago `at` was, short: "40 s", "2 min", "3 h". */
export function ago(at: number, now: number): string {
  const s = Math.max(0, Math.round((now - at) / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.round(m / 60)} h`;
}

/** A time of day, 24-hour, with seconds: "14:30:12". */
export function clockSecs(at: number): string {
  const d = new Date(at);
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
