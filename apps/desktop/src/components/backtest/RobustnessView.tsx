import type { Cell, RunResult } from "@pewterdesk/core";
import { t } from "@pewterdesk/ui";
import { useEffect, useMemo, useState } from "react";
import {
  allMarkets,
  type CostScale,
  combine,
  getParam,
  type LabStrategy,
  type ParamSpec,
  paramSpecs,
  periodRange,
  runBacktest,
  runOptimize,
  stats,
  steps,
} from "../../lib/backtestLab";
import {
  bestTuned,
  compound,
  type Resampled,
  resample,
  thinValues,
  type Window,
  windows,
  withoutBest,
} from "../../lib/backtestRobust";
import { Help, pct, Seg, tone } from "./parts";

const DAY = 86_400_000;
const WINDOWS = 4;
/** Values a walk-forward window tries per setting: 7 × 7 runs at most. */
const WF_VALUES = 7;

const short = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

const pts = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}`;

// What the engine was asked, kept for the session: a tab opened again
// doesn't run it again. By strategy, version, market and the run's time.
const kept = new Map<string, Promise<unknown>>();
function useKept<T>(key: string | undefined, load: () => Promise<T>) {
  const [state, setState] = useState<
    { status: "running" } | { status: "done"; value: T } | { status: "error"; error: string }
  >({ status: "running" });
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key names what `load` reads
  useEffect(() => {
    if (!key) return;
    let live = true;
    setState({ status: "running" });
    let p = kept.get(key) as Promise<T> | undefined;
    if (!p) {
      p = load();
      kept.set(key, p);
      p.catch(() => kept.delete(key));
    }
    p.then(
      (value) => live && setState({ status: "done", value }),
      (e: unknown) =>
        live && setState({ status: "error", error: e instanceof Error ? e.message : String(e) }),
    );
    return () => {
      live = false;
    };
  }, [key]);
  return state;
}

interface StressRow {
  key: "tested" | "fees" | "slippage" | "funding" | "later" | "best";
  label: string;
  ret: number;
  dd?: number;
}

/** The same strategy on worse terms: each a whole backtest, but for the best trade's. */
async function stress(
  strategy: LabStrategy,
  run: RunResult,
  whole: boolean,
  ranAt: number,
): Promise<StressRow[]> {
  // One market on its own, or every market as the account they share.
  const s = whole ? strategy : { ...strategy, extra: [] };
  const once = async (x: LabStrategy, scale: CostScale = {}) => {
    const parts = await runBacktest(x, ranAt, scale);
    const r = whole && parts.length > 1 ? combine(parts) : parts[0]?.run;
    if (!r) throw new Error(t("bt.rob.noRun"));
    const st = stats(r);
    return { ret: st.ret, dd: st.maxDrawdown };
  };
  const tested = stats(run);
  const { since, until } = periodRange(strategy, ranAt);
  const later = Math.ceil((since + 30 * DAY) / DAY) * DAY;
  const slip = Math.max(10, strategy.slippageBps * 2);
  const [fees, slippage, funding, start] = await Promise.all([
    once(s, { feeScale: 2 }),
    once({ ...s, slippageBps: slip }),
    once(s, { fundingScale: 3 }),
    until - later > 30 * DAY
      ? once({
          ...s,
          period: "custom",
          from: later,
          to: Math.floor(until / DAY) * DAY,
        })
      : Promise.resolve(undefined),
  ]);
  const rows: StressRow[] = [
    { key: "tested", label: t("bt.rob.s.tested"), ret: tested.ret, dd: tested.maxDrawdown },
    { key: "fees", label: t("bt.rob.s.fees"), ...fees },
    { key: "slippage", label: t("bt.rob.s.slippage", { n: slip }), ...slippage },
    { key: "funding", label: t("bt.rob.s.funding"), ...funding },
  ];
  if (start)
    rows.push({ key: "later", label: t("bt.rob.s.later", { day: short(later) }), ...start });
  rows.push({ key: "best", label: t("bt.rob.s.best"), ret: withoutBest(run) });
  return rows;
}

const shownValue = (spec: ParamSpec | undefined, v: number) =>
  spec?.kind === "pct" ? `${Number((v * 100).toFixed(2))}%` : String(Number(v.toFixed(4)));

interface WfRow {
  w: Window;
  picked?: string;
  retIn?: number;
  retOut?: number;
  trades?: number;
  error?: string;
}

/**
 * Walk forward: each window tunes the strategy's first two settings on its
 * days and trades the ones after, with what it picked. One window at a
 * time, so the engine isn't asked for them all at once.
 */
async function walkForward(strategy: LabStrategy, ranAt: number) {
  const specs = paramSpecs(strategy.strategy).slice(0, 2);
  const { since, until } = periodRange(strategy, ranAt);
  const plan = windows(since, until, WINDOWS);
  if (specs.length === 0 || plan.list.length === 0) {
    return {
      tradeDays: plan.tradeDays,
      rows: [] as WfRow[],
      reason: specs.length ? "short" : "none",
    };
  }
  const axis = (spec: ParamSpec) => {
    const [from, to, by] = spec.range(getParam(strategy.strategy, spec.name));
    return { param: spec.name, values: thinValues(steps(from, to, by), WF_VALUES) };
  };
  const [xSpec, ySpec] = specs;
  const sweep = {
    x: axis(xSpec as ParamSpec),
    y: ySpec ? axis(ySpec) : undefined,
  };
  const rows: WfRow[] = [];
  for (const w of plan.list) {
    try {
      const cells: Cell[] = await runOptimize(
        {
          ...strategy,
          extra: [],
          period: "custom",
          from: w.from,
          to: w.to,
          holdOutDays: plan.tradeDays,
        },
        sweep,
      );
      const best = bestTuned(cells);
      rows.push(
        best?.summary
          ? {
              w,
              picked: `${shownValue(xSpec, best.x)}${best.y != null ? ` / ${shownValue(ySpec, best.y)}` : ""}`,
              retIn: best.summary.retIn,
              retOut: best.summary.retOut,
              trades: best.summary.tradesOut,
            }
          : { w, error: cells.find((c) => c.error)?.error ?? t("bt.rob.noRun") },
      );
    } catch (e) {
      rows.push({ w, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { tradeDays: plan.tradeDays, rows, reason: undefined };
}

/** Walk forward on each market in turn (one at a time, not to flood the venue). */
async function walkForwardMarkets(
  strategy: LabStrategy,
  ranAt: number,
  markets: readonly string[],
) {
  const out: ({ market: string } & Awaited<ReturnType<typeof walkForward>>)[] = [];
  for (const market of markets) {
    out.push({ market, ...(await walkForward({ ...strategy, market, extra: [] }, ranAt)) });
  }
  return out;
}

const retunedOf = (rows: readonly WfRow[]) => {
  const rets = rows.flatMap((r) => (r.retOut === undefined ? [] : [r.retOut]));
  return rets.length ? compound(rets) : undefined;
};

/**
 * How much a run can be trusted (design/screens/110): its trades drawn again
 * at random, the strategy retuned as it went, and the same data on worse
 * terms. It runs backtests and sweeps through the engine; it changes nothing.
 */
export function RobustnessView({
  strategy,
  run,
  whole,
  ranAt,
}: {
  strategy: LabStrategy;
  run: RunResult;
  /** Every market as one account, rather than one market. */
  whole: boolean;
  ranAt: number;
}) {
  const [draws, setDraws] = useState<"2000" | "10000">("2000");
  const mc = useMemo(() => resample(run, Number(draws)), [run, draws]);
  const s = useMemo(() => stats(run), [run]);
  const base = `${strategy.id}:${strategy.version}:${strategy.market}:${whole}:${ranAt}`;
  const stressed = useKept(`stress:${base}`, () => stress(strategy, run, whole, ranAt));
  // Walk forward on every market the view covers: each one's own retuning.
  const markets = whole ? allMarkets(strategy) : [strategy.market];
  const wfAll = useKept(`wf:${base}`, () => walkForwardMarkets(strategy, ranAt, markets));
  const [wfMarket, setWfMarket] = useState(markets[0] ?? strategy.market);
  const wfList = wfAll.status === "done" ? wfAll.value : undefined;
  const wf: Kept<Awaited<ReturnType<typeof walkForward>>> =
    wfAll.status === "done"
      ? (() => {
          const one = wfList?.find((m) => m.market === wfMarket) ?? wfList?.[0];
          return one
            ? { status: "done", value: one }
            : { status: "error", error: t("bt.rob.noRun") };
        })()
      : wfAll;
  const byMarket = (wfList ?? []).map((m) => ({ market: m.market, ret: retunedOf(m.rows) }));

  const rows = stressed.status === "done" ? stressed.value : undefined;
  const costRows = rows?.filter(
    (r) => r.key === "fees" || r.key === "slippage" || r.key === "funding",
  );
  const costsHold = costRows ? costRows.every((r) => r.ret > 0) : undefined;
  const lean = s.ret > 0 && withoutBest(run) < s.ret / 2;
  const head =
    s.ret <= 0
      ? t("bt.rob.head.losing")
      : costsHold === undefined
        ? t("bt.rob.head.wait")
        : t("bt.rob.head", {
            a: costsHold ? t("bt.rob.head.costsOk") : t("bt.rob.head.costsBreak"),
            b: lean ? t("bt.rob.head.lean") : t("bt.rob.head.spread"),
          });

  const wfDone = wf.status === "done" ? wf.value : undefined;
  const wfRets = wfDone?.rows.flatMap((r) => (r.retOut === undefined ? [] : [r.retOut])) ?? [];
  const selectedRet = wfRets.length ? compound(wfRets) : undefined;
  // Several markets in one account: each retuned on its own, the balance split evenly.
  const marketRets = byMarket.flatMap((m) => (m.ret === undefined ? [] : [m.ret]));
  const wfRet =
    byMarket.length > 1
      ? marketRets.length
        ? marketRets.reduce((a, b) => a + b, 0) / marketRets.length
        : undefined
      : selectedRet;

  return (
    <div className="lab-rob">
      <div className="lab-rob-top">
        <section className="lab-panel lab-rob-head">
          <span className="lab-label">
            {strategy.name} · v{strategy.version}
          </span>
          <h3>{head}</h3>
        </section>
        <Tile
          help="losing"
          label={t("bt.rob.losing")}
          value={mc ? `${Math.round(mc.losing * 100)}%` : "–"}
          hint={t("bt.rob.losingHint", { n: Number(draws).toLocaleString("en-US") })}
        />
        <Tile
          help="bad"
          label={t("bt.rob.bad")}
          value={mc ? pct(mc.bad) : "–"}
          tone={mc ? tone(mc.bad) : undefined}
          hint={mc ? t("bt.mc.median", { ret: pct(mc.median) }) : ""}
        />
        <Tile
          help="dd"
          label={t("bt.rob.dd")}
          value={mc ? pct(mc.dd95) : "–"}
          tone="dn"
          hint={t("bt.mc.ddBadHint", { dd: pct(s.maxDrawdown) })}
        />
        <Tile
          help="retuned"
          label={t("bt.rob.retuned")}
          value={wfRet === undefined ? (wf.status === "running" ? "…" : "–") : pct(wfRet)}
          tone={wfRet === undefined ? undefined : tone(wfRet)}
          hint={
            byMarket.length > 1 && wfRet !== undefined
              ? t("bt.rob.retunedMarkets", { n: marketRets.length })
              : wfDone && wfRets.length
                ? t("bt.rob.retunedHint", { n: wfRets.length, d: wfRets.length * wfDone.tradeDays })
                : wf.status === "running"
                  ? t("bt.rob.wfRunning")
                  : ""
          }
        />
      </div>

      <div className="lab-rob-main">
        <section className="lab-panel lab-rob-fan">
          <div className="lab-ph">
            <h2>{t("bt.rob.fan")}</h2>
            <Help title={t("bt.rob.fan")} text={t("bt.help.fan")} />
            <span className="lab-rob-legend">
              <i className="actual" /> {t("bt.rob.actual")}
              <i className="mid" /> {t("bt.rob.middle")}
              <i className="wide" /> {t("bt.rob.nine")}
            </span>
            <span className="lab-ph-r">
              <Seg<"2000" | "10000">
                label={t("bt.rob.draws")}
                value={draws}
                onChange={setDraws}
                options={[
                  { value: "2000", label: "2,000" },
                  { value: "10000", label: "10,000" },
                ]}
              />
            </span>
          </div>
          {mc ? (
            <>
              <span className="lab-dim lab-pad">
                {t("bt.rob.fanHint", {
                  n: run.trades.length,
                  draws: Number(draws).toLocaleString("en-US"),
                })}
              </span>
              <FanChart mc={mc} />
              <DrawdownHist mc={mc} tested={s.maxDrawdown} guard={guardOf(strategy)} />
            </>
          ) : (
            <div className="lab-empty">{t("bt.rob.noTrades")}</div>
          )}
        </section>

        <div className="lab-rob-side">
          <WalkForward
            state={wf}
            ret={selectedRet}
            byMarket={byMarket}
            market={wfMarket}
            onMarket={setWfMarket}
          />
          <StressTable state={stressed} tested={s.ret} />
        </div>
      </div>
    </div>
  );
}

function Tile({
  help,
  label,
  value,
  hint,
  tone: tn,
}: {
  help: "losing" | "bad" | "dd" | "retuned";
  label: string;
  value: string;
  hint: string;
  tone?: string;
}) {
  return (
    <section className="lab-panel lab-rob-tile">
      <span className="lab-label">
        {label} <Help title={label} text={t(`bt.help.rob.${help}`)} />
      </span>
      <b className={tn}>{value}</b>
      <small className="lab-dim">{hint}</small>
    </section>
  );
}

/** The drawdown the strategy's own guard rail stops at, if it has one. */
function guardOf(s: LabStrategy): number | undefined {
  const c = s.strategy;
  const g = c.template === "graph" || c.template === "custom" ? c.guards?.maxDrawdown : undefined;
  return g && g > 0 ? -g : undefined;
}

/** Lines a nice step apart over a range: 1, 2, 2.5 or 5 times a power of ten. */
function ticks(lo: number, hi: number, count = 4): number[] {
  const raw = (hi - lo) / count;
  if (!(raw > 0)) return [lo];
  const p = 10 ** Math.floor(Math.log10(raw));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * p >= raw) ?? 10) * p;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-12; v += step) out.push(v);
  return out;
}

const W = 1000;
const H = 360;

function FanChart({ mc }: { mc: Resampled }) {
  const n = mc.bands.length - 1;
  const lo = Math.min(0, ...mc.bands.map((b) => b.p5), ...mc.actual);
  const hi = Math.max(0, ...mc.bands.map((b) => b.p95), ...mc.actual);
  const span = hi - lo || 1;
  const x = (i: number) => (i / Math.max(1, n)) * W;
  const y = (v: number) => H - ((v - lo) / span) * H;
  const line = (vs: readonly number[]) =>
    vs.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join("");
  const area = (top: (b: (typeof mc.bands)[number]) => number, bottom: typeof top) =>
    `${line(mc.bands.map(top))}L${mc.bands
      .map((b, i) => `${x(i).toFixed(1)},${y(bottom(b)).toFixed(1)}`)
      .reverse()
      .join("L")}Z`;
  const xt = ticks(0, n, 6).filter((v) => Number.isInteger(v));
  return (
    <div className="lab-rob-chart">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        aria-label={t("bt.rob.fan")}
        role="img"
      >
        {mc.samples.map((p, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the draws have no ids
          <path key={i} d={line(p)} className="lab-rob-sample" vectorEffect="non-scaling-stroke" />
        ))}
        <path
          d={area(
            (b) => b.p95,
            (b) => b.p5,
          )}
          className="lab-rob-wide"
        />
        <path
          d={area(
            (b) => b.p75,
            (b) => b.p25,
          )}
          className="lab-rob-mid"
        />
        <line
          x1={0}
          x2={W}
          y1={y(0)}
          y2={y(0)}
          className="lab-rob-zero"
          vectorEffect="non-scaling-stroke"
        />
        <path
          d={line(mc.bands.map((b) => b.p50))}
          className="lab-rob-median"
          vectorEffect="non-scaling-stroke"
        />
        <path d={line(mc.actual)} className="lab-rob-actual" vectorEffect="non-scaling-stroke" />
      </svg>
      {ticks(lo, hi).map((v) => (
        <span key={v} className="lab-rob-y" style={{ top: `${(y(v) / H) * 100}%` }}>
          {pct(v, 0)}
        </span>
      ))}
      {xt.map((v) => (
        <span key={v} className="lab-rob-x" style={{ left: `${(x(v) / W) * 100}%` }}>
          {v === 0 ? t("bt.rob.trade") : v}
        </span>
      ))}
      <span className="lab-rob-end top" style={{ top: `${(y(mc.bands[n]?.p95 ?? 0) / H) * 100}%` }}>
        {t("bt.rob.best5")}
      </span>
      <span className="lab-rob-end" style={{ top: `${(y(mc.bands[n]?.p5 ?? 0) / H) * 100}%` }}>
        {t("bt.rob.worst5")}
      </span>
    </div>
  );
}

function DrawdownHist({ mc, tested, guard }: { mc: Resampled; tested: number; guard?: number }) {
  const lo = Math.min(mc.drawdowns[0] ?? 0, tested, guard ?? 0);
  const bins = 32;
  const w = (0 - lo) / bins || 1;
  const counts = new Array<number>(bins).fill(0);
  for (const d of mc.drawdowns) {
    const i = Math.min(bins - 1, Math.max(0, Math.floor((d - lo) / w)));
    counts[i] = (counts[i] ?? 0) + 1;
  }
  const peak = Math.max(1, ...counts);
  const at = (v: number) => `${((v - lo) / (0 - lo || 1)) * 100}%`;
  const past = 2 * tested;
  const share = mc.drawdowns.filter((d) => d < past).length / mc.drawdowns.length;
  const marks = [
    ...(guard !== undefined
      ? [{ v: guard, label: t("bt.rob.guard", { dd: pct(guard, 0, false) }), cls: "guard" }]
      : []),
    { v: mc.dd95, label: t("bt.rob.oneIn20"), cls: "bad" },
    { v: tested, label: t("bt.rob.asTested"), cls: "tested" },
  ];
  return (
    <div className="lab-rob-dd">
      <div className="lab-ph">
        <h2>{t("bt.rob.ddTitle")}</h2>
        <Help title={t("bt.rob.ddTitle")} text={t("bt.help.ddHist")} />
        <span className="lab-ph-r lab-dim">
          {t("bt.rob.ddPast", { share: pct(share, 1, false), dd: pct(past, 0) })}
        </span>
      </div>
      <div className="lab-rob-ddbars">
        {counts.map((c, i) => (
          <i
            // biome-ignore lint/suspicious/noArrayIndexKey: bins are positions
            key={i}
            className={lo + (i + 1) * w <= mc.dd95 ? "dn" : undefined}
            style={{ height: `${(c / peak) * 100}%` }}
          />
        ))}
        {marks.map((m) => (
          <span key={m.cls} className={`lab-rob-mark ${m.cls}`} style={{ left: at(m.v) }}>
            <em>{m.label}</em>
          </span>
        ))}
      </div>
      <div className="lab-rob-ddaxis lab-dim">
        {ticks(lo, 0, 3).map((v) => (
          <span key={v} style={{ left: at(v) }}>
            {pct(v, 0)}
          </span>
        ))}
      </div>
      <p className="lab-read-line">
        {tested >= mc.ddMedian
          ? t("bt.rob.ddTypical", { dd: pct(tested), median: pct(mc.ddMedian), bad: pct(mc.dd95) })
          : t("bt.rob.ddWorse", { dd: pct(tested), median: pct(mc.ddMedian), bad: pct(mc.dd95) })}
      </p>
    </div>
  );
}

type Kept<T> =
  | { status: "running" }
  | { status: "done"; value: T }
  | { status: "error"; error: string };

function WalkForward({
  state,
  ret,
  byMarket,
  market,
  onMarket,
}: {
  state: Kept<Awaited<ReturnType<typeof walkForward>>>;
  ret?: number;
  /** Each market's retuned return, with several. */
  byMarket: { market: string; ret?: number }[];
  market: string;
  onMarket: (market: string) => void;
}) {
  const done = state.status === "done" ? state.value : undefined;
  const rows = done?.rows ?? [];
  const first = rows[0]?.w.from ?? 0;
  const last = rows.at(-1)?.w.to ?? first + DAY;
  const span = last + DAY - first || 1;
  const picks = new Set(rows.flatMap((r) => (r.picked ? [r.picked] : [])));
  return (
    <section className="lab-panel">
      <div className="lab-ph">
        <h2>{t("bt.rob.wf")}</h2>
        <Help title={t("bt.rob.wf")} text={t("bt.help.wf")} />
        {done && done.tradeDays > 0 && (
          <span className="lab-ph-r lab-dim">
            <span className="lab-rob-tune">{t("bt.rob.tune", { n: done.tradeDays * 3 })}</span>
            {" · "}
            <span className="lab-info">{t("bt.rob.tradeNext", { n: done.tradeDays })}</span>
          </span>
        )}
      </div>
      {byMarket.length > 1 && (
        <div className="lab-rob-markets">
          {byMarket.map((m) => (
            <button
              key={m.market}
              type="button"
              className={m.market === market ? "on" : undefined}
              aria-pressed={m.market === market}
              onClick={() => onMarket(m.market)}
            >
              <span>{m.market}</span>
              <b className={m.ret === undefined ? "lab-dim" : tone(m.ret)}>
                {m.ret === undefined ? "–" : pct(m.ret)}
              </b>
            </button>
          ))}
        </div>
      )}
      {state.status === "running" && (
        <p className="lab-read-line lab-dim">{t("bt.rob.wfRunning")}</p>
      )}
      {state.status === "error" && <p className="lab-read-line lab-warn">{state.error}</p>}
      {done && rows.length === 0 && (
        <p className="lab-read-line lab-dim">
          {done.reason === "none" ? t("bt.rob.wfNone") : t("bt.rob.wfShort")}
        </p>
      )}
      {rows.length > 0 && (
        <>
          <div className="lab-rob-gantt">
            {rows.map((r) => (
              <div key={r.w.from}>
                <i
                  className="tune"
                  style={{
                    left: `${((r.w.from - first) / span) * 100}%`,
                    width: `${((r.w.trade - r.w.from) / span) * 100}%`,
                  }}
                />
                <i
                  className="trade"
                  style={{
                    left: `${((r.w.trade - first) / span) * 100}%`,
                    width: `${((r.w.to + DAY - r.w.trade) / span) * 100}%`,
                  }}
                />
              </div>
            ))}
          </div>
          <table className="lab-table">
            <thead>
              <tr>
                <th className="l">{t("bt.rob.traded")}</th>
                <th>{t("bt.rob.picked")}</th>
                <th>{t("bt.rob.onTuning")}</th>
                <th>{t("bt.rob.tradedRet")}</th>
                <th>{t("bt.v.trades")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.w.from}>
                  <td className="l lab-mut">
                    {short(r.w.trade)} – {short(r.w.to)}
                  </td>
                  {r.error ? (
                    <td colSpan={4} className="lab-warn lab-rob-err">
                      {r.error}
                    </td>
                  ) : (
                    <>
                      <td>{r.picked}</td>
                      <td className={tone(r.retIn ?? 0)}>{pct(r.retIn ?? 0)}</td>
                      <td className={tone(r.retOut ?? 0)}>{pct(r.retOut ?? 0)}</td>
                      <td>{r.trades}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {ret !== undefined && (
            <p className="lab-read-line">
              {ret > 0
                ? picks.size === rows.length && rows.length > 1
                  ? t("bt.rob.wfMoved")
                  : t("bt.rob.wfSteady")
                : t("bt.rob.wfLost", { ret: pct(ret) })}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function StressTable({ state, tested }: { state: Kept<StressRow[]>; tested: number }) {
  const rows = state.status === "done" ? state.value : undefined;
  const changes = rows?.filter((r) => r.key !== "tested").map((r) => r.ret - tested) ?? [];
  const most = Math.max(0.0001, ...changes.map(Math.abs));
  const worst = rows
    ?.filter((r) => r.key !== "tested")
    .reduce<StressRow | undefined>((w, r) => (!w || r.ret < w.ret ? r : w), undefined);
  const costsHold = rows
    ?.filter((r) => r.key === "fees" || r.key === "slippage" || r.key === "funding")
    .every((r) => r.ret > 0);
  return (
    <section className="lab-panel lab-rob-stresscard">
      <div className="lab-ph">
        <h2>{t("bt.rob.stress")}</h2>
        <Help title={t("bt.rob.stress")} text={t("bt.help.stress")} />
        <span className="lab-ph-r lab-dim">{t("bt.rob.stressHint")}</span>
      </div>
      {state.status === "running" && (
        <p className="lab-read-line lab-dim">{t("bt.rob.stressRunning")}</p>
      )}
      {state.status === "error" && <p className="lab-read-line lab-warn">{state.error}</p>}
      {rows && (
        <>
          <table className="lab-table lab-rob-stress">
            <thead>
              <tr>
                <th className="l">{t("bt.rob.if")}</th>
                <th>{t("bt.v.return")}</th>
                <th>{t("bt.v.maxDd")}</th>
                <th className="l">{t("bt.rob.change")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const c = r.ret - tested;
                return (
                  <tr key={r.key}>
                    <td className="l lab-mut">{r.label}</td>
                    <td className={tone(r.ret)}>{pct(r.ret)}</td>
                    <td>{r.dd === undefined ? "–" : pct(r.dd)}</td>
                    <td className="l">
                      {r.key === "tested" ? (
                        "–"
                      ) : (
                        <span className="lab-rob-change">
                          <i
                            className={c < 0 ? "dn" : "up"}
                            style={{ width: `${(Math.abs(c) / most) * 48}px` }}
                          />
                          {t("bt.rob.pts", { n: pts(c) })}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {worst && (
            <p className="lab-read-line">
              {costsHold ? t("bt.rob.bend") : t("bt.rob.break")}{" "}
              {t("bt.rob.costsMost", {
                what: worst.label,
                n: Math.abs((worst.ret - tested) * 100).toFixed(1),
              })}
            </p>
          )}
        </>
      )}
    </section>
  );
}
