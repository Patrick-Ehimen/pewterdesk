import type { CandleInterval, Market } from "@pewterdesk/core";
import type { Bar } from "openalgo-charts";
import type { Widget } from "openalgo-charts/widget";
import { useEffect, useMemo, useState } from "react";
import { INTERVAL_MS } from "../../lib/chart";
import { chartNow, NAKED, type NakedBack } from "../../lib/chartLevels";
import { type BarSource, barsBefore, MAX_BARS_PAGE, toBar } from "../../lib/openAlgoChart";
import type { Compared } from "./ChartLevelsLayer";
import { barWidth } from "./SessionProfiles";

// The candles the chart's levels need beside its own: daily ones for the
// last day's, week's and month's highs and lows, shorter ones for the past
// days' (or hours') profiles, and other markets' to compare with. Read around
// the newest candle on screen, so a replay of last spring has last spring's.

const HOUR = 3600;
const DAY = 86_400;
const LOOK_MS = 2000;

/** Which candles to read around the chart's newest, in seconds either side of it. */
interface Around {
  interval: CandleInterval;
  back: number;
  /** Read past it, so a replay playing on doesn't ask again at once. */
  ahead: number;
  /** How far the chart may move before they're read again. */
  slack: number;
  /** While live, how old they may get. */
  againMs: number;
}
const DAILY: Around = {
  interval: "1d",
  back: 70 * DAY,
  ahead: 10 * DAY,
  slack: DAY,
  againMs: 20 * 60_000,
};
/** For the naked levels: the stretches looked at, the one going on, and the slack. */
function fineFor(range: NakedBack): Around {
  const { block, blocks, interval } = NAKED[range];
  const short = block < DAY;
  return {
    interval,
    back: (blocks + 2) * block,
    ahead: short ? 6 * block : 10 * DAY,
    slack: block,
    againMs: block <= HOUR ? 2 * 60_000 : short ? 5 * 60_000 : 20 * 60_000,
  };
}

/** Pages of another market's candles read back at most, a thousand each. */
const COMPARE_PAGES = 20;
/** And of half-hour ones for the sessions: over three years. */
const SESSION_PAGES = 60;

const NONE: readonly Bar[] = [];
const firstAndNow = (widget: Widget) => {
  if (widget.isDestroyed) return undefined;
  const bars = widget.series.getData();
  const first = bars[0];
  const last = bars.at(-1);
  if (!first || !last) return undefined;
  return { first: first.time, now: chartNow(last.time, barWidth(bars)) };
};

/** `candles` from `from` to `to` (UTC seconds), a page at a time. */
async function between(
  source: BarSource,
  market: string,
  interval: CandleInterval,
  from: number,
  to: number,
): Promise<Bar[]> {
  let out: Bar[] = [];
  let before = to;
  for (let page = 0; page < 4 && before > from; page++) {
    const wanted = Math.ceil((before - from) / (INTERVAL_MS[interval] / 1000)) + 1;
    const got = await barsBefore(source, market, interval, before, Math.min(MAX_BARS_PAGE, wanted));
    const older = got.filter((b) => b.time < (out[0]?.time ?? Number.POSITIVE_INFINITY));
    const first = older[0];
    if (!first) break;
    out = [...older, ...out];
    before = first.time;
  }
  return out;
}

/** The candles `around` the chart's newest; none without it. */
function useAround(
  widget: Widget | null,
  source: BarSource,
  market: string,
  around: Around | undefined,
): readonly Bar[] {
  const [bars, setBars] = useState<readonly Bar[]>(NONE);
  useEffect(() => {
    setBars(NONE);
    if (!widget || !around) return;
    const { interval, back, ahead, slack, againMs } = around;
    let gone = false;
    let busy = false;
    let read: { from: number; to: number; at: number } | undefined;
    const look = async () => {
      const shown = firstAndNow(widget);
      if (busy || !shown) return;
      const at = Date.now();
      const { now } = shown;
      const fits =
        read &&
        now >= read.from &&
        now < read.to &&
        (at - read.at < againMs || now < read.at / 1000 - slack);
      if (fits) return;
      busy = true;
      try {
        const to = Math.min(Math.ceil(at / 1000), now + ahead);
        const got = await between(source, market, interval, now - back, to);
        if (gone) return;
        // Up to the live candle, the newest read is good until it's read again.
        const live = to * 1000 >= at - 1000;
        read = { from: now - slack, to: live ? Number.POSITIVE_INFINITY : to - slack, at };
        setBars(got);
      } catch {
        // Offline or limited: it's asked for again.
      } finally {
        busy = false;
      }
    };
    void look();
    const every = setInterval(() => void look(), LOOK_MS);
    return () => {
      gone = true;
      clearInterval(every);
    };
  }, [widget, source, market, around]);
  return bars;
}

/** Daily candles while `daysOn`, and those the naked levels need for their range, if any. */
export function useLevelCandles(
  widget: Widget | null,
  source: BarSource,
  market: string,
  daysOn: boolean,
  naked: NakedBack | undefined,
): { days: readonly Bar[]; fine: readonly Bar[] } {
  const around = useMemo(() => (naked ? fineFor(naked) : undefined), [naked]);
  const days = useAround(widget, source, market, daysOn ? DAILY : undefined);
  const fine = useAround(widget, source, market, around);
  return useMemo(() => ({ days, fine }), [days, fine]);
}

/** One market's candles as far back as the chart's go, and its live ones. */
class Series {
  bars: readonly Bar[] = NONE;
  private whole = false;
  private busy = false;
  private pages = 0;
  private readonly stop: () => void;

  constructor(
    private readonly source: BarSource,
    private readonly market: string,
    private readonly interval: CandleInterval,
    private readonly changed: () => void,
    private readonly most = COMPARE_PAGES,
  ) {
    this.stop = source.subscribe(market, interval, (candles) => this.put(candles.map(toBar)));
  }
  close() {
    this.whole = true;
    this.stop();
  }
  private put(fresh: readonly Bar[]) {
    const from = fresh[0]?.time;
    if (from === undefined) return;
    // Only what they overlap is merged: a live candle comes several times a second.
    let at = this.bars.length;
    while (at > 0 && (this.bars[at - 1] as Bar).time >= from) at--;
    const by = new Map(this.bars.slice(at).map((b) => [b.time, b]));
    for (const b of fresh) by.set(b.time, b);
    this.bars = [...this.bars.slice(0, at), ...[...by.values()].sort((a, b) => a.time - b.time)];
    this.changed();
  }
  async reach(from: number, to: number) {
    if (this.busy || this.whole || this.pages >= this.most) return;
    const first = this.bars[0]?.time;
    if (first !== undefined && first <= from) return;
    this.busy = true;
    this.pages++;
    try {
      const got = await barsBefore(
        this.source,
        this.market,
        this.interval,
        first ?? to + 1,
        MAX_BARS_PAGE,
      );
      const older = got.filter((b) => first === undefined || b.time < first);
      // Nothing older: the market wasn't listed yet.
      if (older.length === 0) this.whole = true;
      else this.put(older);
    } catch {
      // Asked for again at the next look.
    } finally {
      this.busy = false;
    }
  }
}

/** Half-hour candles as far back as the chart's go, and the live ones, while `on`. */
export function useSessionCandles(
  widget: Widget | null,
  source: BarSource,
  market: string,
  on: boolean,
): readonly Bar[] {
  const [bars, setBars] = useState<readonly Bar[]>(NONE);
  useEffect(() => {
    setBars(NONE);
    if (!widget || !on) return;
    let due = false;
    const series = new Series(
      source,
      market,
      "30m",
      () => {
        due = true;
      },
      SESSION_PAGES,
    );
    const look = () => {
      const shown = firstAndNow(widget);
      if (shown) void series.reach(shown.first, Math.ceil(Date.now() / 1000));
      if (!due) return;
      due = false;
      setBars(series.bars);
    };
    const every = setInterval(look, 500);
    look();
    return () => {
      clearInterval(every);
      series.close();
    };
  }, [widget, source, market, on]);
  return bars;
}

/** The markets compared, by id, with their candles at the chart's interval. */
export function useCompared(
  widget: Widget | null,
  source: BarSource,
  interval: CandleInterval,
  ids: readonly string[],
  markets: readonly Market[],
): readonly Compared[] {
  const [bars, setBars] = useState<ReadonlyMap<string, readonly Bar[]>>(new Map());
  const wanted = ids.join("|");
  useEffect(() => {
    setBars(new Map());
    if (!widget || !wanted) return;
    let due = false;
    const series = new Map(
      wanted.split("|").map((id) => [
        id,
        new Series(source, id, interval, () => {
          due = true;
        }),
      ]),
    );
    const look = () => {
      const shown = firstAndNow(widget);
      if (shown) {
        const to = Math.ceil(Date.now() / 1000);
        for (const s of series.values()) void s.reach(shown.first, to);
      }
      if (!due) return;
      due = false;
      setBars(new Map([...series].map(([id, s]) => [id, s.bars])));
    };
    const every = setInterval(look, 500);
    look();
    return () => {
      clearInterval(every);
      for (const s of series.values()) s.close();
    };
  }, [widget, source, interval, wanted]);
  return useMemo(
    () =>
      wanted
        ? wanted.split("|").map((id) => ({
            id,
            name: markets.find((m) => m.id === id)?.base ?? id,
            bars: bars.get(id) ?? NONE,
          }))
        : [],
    [wanted, bars, markets],
  );
}
