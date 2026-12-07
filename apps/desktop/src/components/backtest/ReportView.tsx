import type { RunResult } from "@pewterdesk/core";
import { t } from "@pewterdesk/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  allMarkets,
  breakdown,
  drawdowns,
  type LabStrategy,
  monteCarlo,
  monthly,
  PERIODS,
  type PeriodKind,
  partStats,
  stats,
} from "../../lib/backtestLab";
import {
  byYear,
  type Excursion,
  excursions,
  gaveBack,
  rHistogram,
  tradeShape,
} from "../../lib/backtestReport";
import { day, Help, held, money, pct, tone } from "./parts";
import { ReportExport } from "./ReportExport";

const DAY = 86_400_000;

/** "Jan 1": the year is in the title. */
const short = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

const r2 = (r: number) => `${r >= 0 ? "+" : "−"}${Math.abs(r).toFixed(2)}R`;

/** Market colours for a return, stronger as it nears `max`. */
/** A cell's background: green up, red down, deeper the further from zero. */
export const heat = (v: number, max: number) => {
  const k = max > 0 ? Math.min(1, Math.abs(v) / max) : 0;
  return `color-mix(in srgb, var(${v >= 0 ? "--pd-buy" : "--pd-sell"}) ${Math.round(14 + k * 56)}%, var(--pd-surface))`;
};

export interface ReportActions {
  /** The strategy with a change, saved as a new version and run. */
  onRerun: (patch: Partial<LabStrategy>) => void;
  onNotes: (notes: string) => void;
  running: boolean;
}

/**
 * A run read closely: the held-out check and what to run next, what its
 * trades look like and how they end, month by month, its worst stretches,
 * and the trader's own notes. It reads the run; it runs nothing itself.
 */
export function ReportView({
  strategy,
  run,
  actions,
}: {
  strategy: LabStrategy;
  run: RunResult;
  actions: ReportActions;
}) {
  const s = useMemo(() => stats(run), [run]);
  const tin = useMemo(() => partStats(run, false), [run]);
  const tout = useMemo(() => partStats(run, true), [run]);
  const mc = useMemo(() => monteCarlo(run), [run]);
  const hasOut = strategy.holdOutDays > 0 && run.holdOutFrom < run.bars.length;

  return (
    <div className="lab-report">
      <ReportExport strategy={strategy} run={run} market={allMarkets(strategy).join(", ")} />
      <div className="lab-rep-top">
        <SplitTable run={run} tin={tin} tout={tout} hasOut={hasOut} />
        <Verdict
          strategy={strategy}
          run={run}
          tin={tin}
          tout={tout}
          hasOut={hasOut}
          mc={mc}
          dd={s.maxDrawdown}
          actions={actions}
        />
      </div>
      <div className="lab-rep-row">
        <TradeShapePanel run={run} />
        <RanPanel run={run} />
        <ExitsPanel run={run} capital={strategy.capital} worstStreak={s.worstStreak} />
      </div>
      <div className="lab-rep-row">
        <MonthsPanel run={run} />
        <FallsPanel run={run} />
        <NotesPanel notes={strategy.notes ?? ""} onNotes={actions.onNotes} />
      </div>
    </div>
  );
}

type Part = ReturnType<typeof partStats>;

function SplitTable({
  run,
  tin,
  tout,
  hasOut,
}: {
  run: RunResult;
  tin: Part;
  tout: Part;
  hasOut: boolean;
}) {
  const split = Math.min(run.holdOutFrom, run.bars.length);
  const first = run.bars[0]?.time ?? 0;
  const lastIn = run.bars[Math.max(0, split - 1)]?.time ?? first;
  const firstOut = run.bars[split]?.time ?? lastIn;
  const last = run.bars.at(-1)?.time ?? lastIn;
  // Holding the market over each part.
  const holdPart = (a: number, z: number) => {
    const from = run.buyHold[a] ?? 0;
    return from > 0 ? (run.buyHold[z] ?? from) / from - 1 : 0;
  };
  const holdIn = holdPart(0, Math.max(0, split - 1));
  const holdOut = holdPart(Math.max(0, split - 1), run.bars.length - 1);
  const winPts = Math.round((tout.winRate - tin.winRate) * 100);

  const reads = {
    ret: t("bt.report.read.hold", { in: pct(holdIn), out: pct(holdOut) }),
    trades: tout.trades < 10 ? t("bt.report.read.tooFew") : t("bt.report.read.enough"),
    win:
      Math.abs(winPts) < 5
        ? t("bt.report.read.steady")
        : winPts < 0
          ? t("bt.report.read.lower", { pts: -winPts })
          : t("bt.report.read.higher", { pts: winPts }),
    pf:
      tout.profitFactor === undefined
        ? t("bt.report.read.pfNone")
        : tout.profitFactor >= 1.5
          ? (tin.profitFactor ?? Infinity) > tout.profitFactor
            ? t("bt.report.read.pfStill")
            : t("bt.report.read.pfHeld")
          : tout.profitFactor >= 1
            ? t("bt.report.read.pfAbove")
            : t("bt.report.read.pfBelow"),
    avg:
      tin.avgR > 0 && tout.avgR < tin.avgR / 2
        ? t("bt.report.read.halved")
        : tout.avgR < tin.avgR
          ? t("bt.report.read.lowerR")
          : t("bt.report.read.asGood"),
    dd:
      tout.maxDrawdown >= tin.maxDrawdown ? t("bt.report.read.within") : t("bt.report.read.deeper"),
  };

  const row = (label: string, a: string, b: string, read: string) => (
    <tr>
      <td className="l lab-mut">{label}</td>
      <td>{a}</td>
      {hasOut && (
        <>
          <td className="lab-info">{b}</td>
          <td className="l lab-mut lab-read">{read}</td>
        </>
      )}
    </tr>
  );

  return (
    <section className="lab-panel">
      <div className="lab-ph">
        <h2>{t("bt.report.split")}</h2>
        <Help title={t("bt.report.split")} text={t("bt.help.split")} />
        <span className="lab-ph-r lab-dim">{t("bt.report.splitHint")}</span>
      </div>
      <table className="lab-table lab-split-table">
        <thead>
          <tr>
            <th className="l" />
            <th title={`${day(first)} – ${day(lastIn)}`}>
              <i className="lab-rep-swatch in" />
              {t("bt.report.span", {
                from: short(first),
                to: short(lastIn),
                n: Math.round(tin.days),
              })}
            </th>
            {hasOut && (
              <>
                <th title={`${day(firstOut)} – ${day(last)}`}>
                  <i className="lab-rep-swatch out" />
                  {t("bt.report.span", {
                    from: short(firstOut),
                    to: short(last),
                    n: Math.round(tout.days),
                  })}
                </th>
                <th className="l">{t("bt.report.read")}</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {row(t("bt.v.return"), pct(tin.ret), pct(tout.ret), reads.ret)}
          {row(t("bt.v.trades"), String(tin.trades), String(tout.trades), reads.trades)}
          {row(
            t("bt.v.winRate"),
            `${Math.round(tin.winRate * 100)}%`,
            `${Math.round(tout.winRate * 100)}%`,
            reads.win,
          )}
          {row(
            t("bt.v.pf"),
            tin.profitFactor?.toFixed(2) ?? "–",
            tout.profitFactor?.toFixed(2) ?? "–",
            reads.pf,
          )}
          {row(t("bt.report.avgTrade"), r2(tin.avgR), r2(tout.avgR), reads.avg)}
          {row(t("bt.v.maxDd"), pct(tin.maxDrawdown), pct(tout.maxDrawdown), reads.dd)}
        </tbody>
      </table>
    </section>
  );
}

function Verdict({
  strategy,
  run,
  tin,
  tout,
  hasOut,
  mc,
  dd,
  actions,
}: {
  strategy: LabStrategy;
  run: RunResult;
  tin: Part;
  tout: Part;
  hasOut: boolean;
  mc: ReturnType<typeof monteCarlo>;
  dd: number;
  actions: ReportActions;
}) {
  const kind = !hasOut
    ? "noHoldOut"
    : tout.trades < 10
      ? "tooFew"
      : tout.ret < 0
        ? "failed"
        : tout.avgR < tin.avgR / 2
          ? "weaker"
          : "heldUp";
  const body =
    kind === "tooFew" ? t("bt.report.tooFew", { n: tout.trades }) : t(`bt.report.${kind}`);

  // What to run next: a longer hold-out where it's thin, a longer history.
  const span = ((run.bars.at(-1)?.time ?? 0) - (run.bars[0]?.time ?? 0)) / DAY;
  const holdOut = hasOut ? Math.round(Math.min(strategy.holdOutDays * 2, span / 2)) : 60;
  const offerHoldOut =
    (kind === "noHoldOut" || kind === "tooFew") &&
    holdOut > strategy.holdOutDays &&
    holdOut <= span / 2;
  const at = PERIODS.indexOf(strategy.period);
  const longer =
    strategy.period === "custom" ? undefined : (PERIODS[at + 1] as PeriodKind | undefined);
  const offerLonger = longer !== undefined && longer !== "custom";

  return (
    <section className="lab-panel lab-rep-verdict">
      <span className="lab-rep-tag">
        <span className="lab-pill info">{t("bt.report.verdictTag")}</span>
        <Help title={t("bt.report.verdictTag")} text={t("bt.help.verdict")} />
      </span>
      <h3>{t(`bt.report.head.${kind}`)}</h3>
      <p>{body}</p>
      {mc && (
        <>
          <span className="lab-dim">{t("bt.report.mc", { n: run.trades.length })}</span>
          <div className="lab-tiles four lab-mc">
            <div className="lab-tile">
              <span>{t("bt.mc.losing")}</span>
              <b>{Math.round(mc.losing * 100)}%</b>
            </div>
            <div className="lab-tile">
              <span>{t("bt.mc.badYear")}</span>
              <b className={tone(mc.bad)}>{pct(mc.bad)}</b>
              <small>{t("bt.mc.median", { ret: pct(mc.median) })}</small>
            </div>
            <div className="lab-tile">
              <span>{t("bt.mc.ddBad")}</span>
              <b className="dn">{pct(mc.dd95)}</b>
              <small>{t("bt.mc.ddBadHint", { dd: pct(dd) })}</small>
            </div>
          </div>
        </>
      )}
      {(offerHoldOut || offerLonger) && (
        <div className="lab-next">
          <span className="lab-dim">{t("bt.report.next")}</span>
          <div>
            {offerHoldOut && (
              <button
                type="button"
                className="lab-btn"
                disabled={actions.running}
                onClick={() => actions.onRerun({ holdOutDays: holdOut })}
              >
                {t("bt.report.holdOut", { n: holdOut })}
              </button>
            )}
            {offerLonger && longer && (
              <button
                type="button"
                className="lab-btn"
                disabled={actions.running}
                onClick={() => actions.onRerun({ period: longer })}
              >
                {t("bt.report.longer", { period: t(`bt.period.${longer}`) })}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function TradeShapePanel({ run }: { run: RunResult }) {
  const buckets = useMemo(() => rHistogram(run.trades), [run]);
  const shape = useMemo(() => tradeShape(run.trades), [run]);
  const top = Math.max(1, ...buckets.map((b) => b.n));
  return (
    <section className="lab-panel">
      <div className="lab-ph">
        <h2>{t("bt.report.shape")}</h2>
        <Help title={t("bt.report.shape")} text={t("bt.help.shape")} />
        <span className="lab-ph-r lab-dim">{t("bt.report.shapeHint")}</span>
      </div>
      <p className="lab-read-line">
        {shape.big > 0
          ? t("bt.report.shapeBig", {
              big: shape.big,
              share: pct(shape.bigShare, 0, false),
              full: shape.fullStop,
              losers: shape.losers,
            })
          : t("bt.report.shapeSmall", { full: shape.fullStop, losers: shape.losers })}
      </p>
      <div className="lab-rhist" role="img" aria-label={t("bt.report.shape")}>
        {buckets.map((b) => (
          <div
            key={b.from}
            className={`lab-rhist-col${b.from === 0 ? " zero" : ""}`}
            title={`${r2(b.from)} – ${r2(b.from + 0.5)}: ${b.n}`}
          >
            {b.n > 0 && <span>{b.n}</span>}
            <i className={b.from < 0 ? "dn" : "up"} style={{ height: `${(b.n / top) * 100}%` }} />
            <em>
              {Number.isInteger(b.from) && b.from % 2 === 0
                ? `${b.from > 0 ? "+" : ""}${b.from}R`
                : ""}
            </em>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Each trade's worst point (left, R against it) and best (up, R for it): winners green, losers red. */
export function ExcursionPlot({ xs }: { xs: readonly Excursion[] }) {
  const minX = Math.min(-1, ...xs.map((x) => x.worst));
  const maxY = Math.max(2, ...xs.map((x) => x.best));
  // Gridlines a whole number of R apart, four or five of them.
  const stepY = Math.max(1, Math.ceil(maxY / 4));
  const stepX = Math.max(0.5, Math.ceil(-minX / 4 / 0.5) * 0.5);
  const ys = Array.from({ length: Math.floor(maxY / stepY) + 1 }, (_, i) => i * stepY);
  const gx = Array.from({ length: Math.floor(-minX / stepX) + 1 }, (_, i) => -i * stepX);
  return (
    <div className="lab-scatter">
      <div className="lab-scatter-plot">
        {ys.map((y) => (
          <span key={`y${y}`} className="lab-grid-y" style={{ bottom: `${(y / maxY) * 100}%` }}>
            <em>{`${y}R`}</em>
          </span>
        ))}
        {gx.map((x) => (
          <span key={`x${x}`} className="lab-grid-x" style={{ left: `${(1 - x / minX) * 100}%` }}>
            <em>{x === 0 ? "0" : `${x}R`}</em>
          </span>
        ))}
        {xs.map((x) => (
          <i
            key={x.n}
            className={x.won ? "up" : "dn"}
            title={`#${x.n} · ${r2(x.best)} / ${r2(x.worst)}`}
            style={{
              left: `${(1 - x.worst / minX) * 100}%`,
              bottom: `${(x.best / maxY) * 100}%`,
            }}
          />
        ))}
      </div>
    </div>
  );
}

function RanPanel({ run }: { run: RunResult }) {
  const xs = useMemo(() => excursions(run.trades), [run]);
  const back = gaveBack(xs);
  return (
    <section className="lab-panel">
      <div className="lab-ph">
        <h2>{t("bt.report.ran")}</h2>
        <Help title={t("bt.report.ran")} text={t("bt.help.ran")} />
        <span className="lab-ph-r lab-dim">{t("bt.report.ranHint")}</span>
      </div>
      <p className="lab-read-line">
        {xs.length === 0
          ? t("bt.report.ranNoRisk")
          : back > 0
            ? t("bt.report.ranBack", { n: back })
            : t("bt.report.ranNone")}
      </p>
      {xs.length > 0 && <ExcursionPlot xs={xs} />}
    </section>
  );
}

function ExitsPanel({
  run,
  capital,
  worstStreak,
}: {
  run: RunResult;
  capital: number;
  worstStreak: number;
}) {
  const b = useMemo(() => breakdown(run.trades, capital), [run, capital]);
  const total = Math.max(1, run.trades.length);
  const top = b.byReason[0];
  const reason = (r: string) => t(`bt.reason.${r}` as "bt.reason.stop");
  return (
    <section className="lab-panel">
      <div className="lab-ph">
        <h2>{t("bt.report.exits")}</h2>
        <Help title={t("bt.report.exits")} text={t("bt.help.exits")} />
        <span className="lab-ph-r lab-dim">{t("bt.report.exitsN", { n: run.trades.length })}</span>
      </div>
      {top && (
        <p className="lab-read-line">
          {t("bt.report.exitsRead", {
            reason: reason(top.reason),
            share: pct(top.n / total, 0, false),
            pnl: money(top.net, true),
          })}
        </p>
      )}
      <div className="lab-exits">
        {b.byReason.map((r) => (
          <div key={r.reason} className="lab-exit">
            <span className="lab-mut">{reason(r.reason)}</span>
            <span className="lab-meter">
              <i style={{ width: `${(r.n / total) * 100}%` }} />
            </span>
            <b>
              {r.n} · {pct(r.n / total, 0, false)}
            </b>
            <b className={tone(r.net)}>{money(r.net, true)}</b>
          </div>
        ))}
      </div>
      <div className="lab-tiles three lab-pad">
        <div className="lab-tile">
          <span>{t("bt.report.winnersHeld")}</span>
          <b>{held(heldTime(true, run))}</b>
        </div>
        <div className="lab-tile">
          <span>{t("bt.report.losersHeld")}</span>
          <b>{held(heldTime(false, run))}</b>
        </div>
        <div className="lab-tile">
          <span>{t("bt.report.streak")}</span>
          <b>{t("bt.report.inARow", { n: worstStreak })}</b>
        </div>
      </div>
    </section>
  );
}

/** Average time winners (or losers) were open, ms. */
function heldTime(win: boolean, run: RunResult) {
  const xs = run.trades.filter((tr) => tr.pnl > 0 === win);
  return xs.length ? xs.reduce((a, tr) => a + tr.closeTime - tr.openTime, 0) / xs.length : 0;
}

const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Date(Date.UTC(2000, i, 1)).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }),
);

function MonthsPanel({ run }: { run: RunResult }) {
  const months = useMemo(() => monthly(run), [run]);
  const years = useMemo(() => byYear(months), [months]);
  const beat = months.filter((m) => m.ret > m.hold).length;
  const max = Math.max(0.0001, ...months.flatMap((m) => [Math.abs(m.ret), Math.abs(m.hold)]));
  const cell = (v: number | undefined, out: boolean | undefined, key: string) =>
    v === undefined ? (
      <span key={key} className="lab-mcell empty" />
    ) : (
      <span
        key={key}
        className={`lab-mcell${out ? " out" : ""}`}
        title={`${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(2)}%`}
        style={{ background: heat(v, max) }}
      >
        {`${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}`}
      </span>
    );
  return (
    <section className="lab-panel">
      <div className="lab-ph">
        <h2>{t("bt.report.months")}</h2>
        <Help title={t("bt.report.months")} text={t("bt.help.months")} />
        <span className="lab-ph-r lab-dim">{t("bt.report.monthsHint")}</span>
      </div>
      <p className="lab-read-line">{t("bt.report.monthsRead", { beat, n: months.length })}</p>
      <div className="lab-months">
        {years.map((y) => (
          // Six months a line, January to June above July to December: narrow enough for the panel.
          <div key={y.year} className="lab-months-year">
            {[0, 6].map((from) => (
              <div key={from} className="lab-months-half">
                <span className="lab-dim">{from === 0 ? y.year : ""}</span>
                {MONTHS.slice(from, from + 6).map((m) => (
                  <span key={m} className="lab-dim lab-mhead">
                    {m}
                  </span>
                ))}
                <span className="lab-mut">{t("bt.report.thisRun")}</span>
                {y.months
                  .slice(from, from + 6)
                  .map((m, i) => cell(m?.ret, m?.heldOut, `r${from + i}`))}
                <span className="lab-mut">{t("bt.v.holding")}</span>
                {y.months
                  .slice(from, from + 6)
                  .map((m, i) => cell(m?.hold, m?.heldOut, `h${from + i}`))}
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

function FallsPanel({ run }: { run: RunResult }) {
  const falls = useMemo(() => drawdowns(run), [run]);
  return (
    <section className="lab-panel">
      <div className="lab-ph">
        <h2>{t("bt.report.falls")}</h2>
        <Help title={t("bt.report.falls")} text={t("bt.help.falls")} />
        <span className="lab-ph-r lab-dim">{t("bt.report.fallsHint")}</span>
      </div>
      <p className="lab-read-line">
        {falls[0] ? t("bt.report.sizeFor", { dd: pct(falls[0].depth) }) : t("bt.report.noFalls")}
      </p>
      {falls.length > 0 && (
        <table className="lab-table">
          <thead>
            <tr>
              <th className="l">{t("bt.report.depth")}</th>
              <th>{t("bt.report.from")}</th>
              <th>{t("bt.report.falling")}</th>
              <th>{t("bt.report.back")}</th>
            </tr>
          </thead>
          <tbody>
            {falls.map((f) => (
              <tr key={f.from}>
                <td className="l dn">{pct(f.depth)}</td>
                <td className="lab-mut" title={day(f.from)}>
                  {short(f.from)}
                </td>
                <td>{held(f.low - f.from)}</td>
                <td>
                  {f.back ? (
                    held(f.back - f.low)
                  ) : (
                    <span className="lab-warn">{t("bt.report.notYet")}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function NotesPanel({ notes, onNotes }: { notes: string; onNotes: (notes: string) => void }) {
  // Typed into here, kept a moment after the last key.
  const [text, setText] = useState(notes);
  useEffect(() => setText(notes), [notes]);
  const save = useRef(onNotes);
  save.current = onNotes;
  useEffect(() => {
    if (text === notes) return;
    const id = window.setTimeout(() => save.current(text), 400);
    return () => window.clearTimeout(id);
  }, [text, notes]);
  return (
    <section className="lab-panel">
      <div className="lab-ph">
        <h2>{t("bt.report.notes")}</h2>
        <Help title={t("bt.report.notes")} text={t("bt.help.notes")} />
        <span className="lab-ph-r lab-dim">{t("bt.report.notesHint")}</span>
      </div>
      <p className="lab-read-line lab-mut">{t("bt.report.notesBody")}</p>
      <textarea
        className="lab-rep-notes"
        value={text}
        maxLength={4000}
        placeholder={t("bt.report.notesPlaceholder")}
        aria-label={t("bt.report.notes")}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text !== notes && onNotes(text)}
      />
    </section>
  );
}
