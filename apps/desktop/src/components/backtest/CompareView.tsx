import type { RunResult } from "@pewterdesk/core";
import { t } from "@pewterdesk/ui";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { LuPlay, LuPlus, LuX } from "react-icons/lu";
import {
  best,
  type Curve,
  curve,
  type Figures,
  figures,
  type Lens,
  MAX_COMPARE,
  runOf,
  type Setting,
  samePeriod,
  settings,
  sharedHoldOut,
  thinCurve,
  underwater,
  valueAt,
} from "../../lib/backtestCompare";
import { type HistoryRun, numbered, runFrom, strategyAt } from "../../lib/backtestHistory";
import { type LabStrategy, type Part, paramSpecs } from "../../lib/backtestLab";
import { Help, marketName, money, pct, Seg, tone, useVenueMarkets } from "./parts";

/** Each run's hue, in turn: the tag palette's, never green or red. */
const HUES = [250, 330, 195, 290] as const;
const hueStyle = (i: number) => ({ "--h": HUES[i % HUES.length] }) as CSSProperties;

export type CompareRun =
  | {
      status: "done";
      parts: Part[];
      version: number;
      at: number;
      /** A past run's figures, kept with it: its brief can't work them out again. */
      figures?: Figures;
    }
  | { status: "running" }
  | { status: "loading" }
  | { status: "none" }
  | { status: "error"; error: string };

interface Row {
  s: LabStrategy;
  i: number;
  run: RunResult;
  f: Figures;
  stale: boolean;
}

const short = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const month = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });

/** A value on the chart, as the lens reads it. */
function lensText(lens: Lens, v: number, sign = false): string {
  if (lens === "pct") return pct(v, 1, sign);
  if (lens === "r") return `${sign && v >= 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}R`;
  const a = Math.abs(v);
  const s = sign ? (v >= 0 ? "+" : "−") : v < 0 ? "−" : "";
  return a >= 10_000
    ? `${s}$${(a / 1000).toFixed(1)}k`
    : `${s}$${Math.round(a).toLocaleString("en-US")}`;
}

/**
 * Up to four strategies' last runs side by side, after design/screens/104:
 * their equity and drawdowns on one time axis, their figures, and what
 * each is set to against the first. It reads the runs already made; it
 * runs nothing until asked, and places nothing.
 */
export function CompareView({
  strategies,
  history = [],
  picks,
  runOf: liveState,
  onPicks,
  onRun,
  onOpen: openStrategy,
  onSweep: sweepStrategy,
}: {
  strategies: readonly LabStrategy[];
  /** Every run kept, newest first: past runs are picked as `run:<id>`. */
  history?: readonly HistoryRun[];
  /** The strategies compared, by id, in order: the first is what the rest are set against. */
  picks: readonly string[];
  runOf: (id: string) => CompareRun;
  onPicks: (ids: string[]) => void;
  onRun: (id: string) => void;
  /** Opens a strategy's results. */
  onOpen: (id: string) => void;
  /** Opens a strategy in Optimize. */
  onSweep: (id: string) => void;
}) {
  // A past run stands in as the strategy it was then, named "Name #n".
  const nums = useMemo(() => numbered(history), [history]);
  const past = (key: string) =>
    key.startsWith("run:") ? history.find((h) => `run:${h.id}` === key) : undefined;
  const labelOf = (h: HistoryRun) => `${h.name} #${nums.get(h.id) ?? "?"}`;
  const stateOf = (key: string): CompareRun => {
    const h = past(key);
    return h
      ? {
          status: "done",
          parts: [{ market: h.market, run: runFrom(h) }],
          version: h.version,
          at: h.at,
          figures: h.figures,
        }
      : liveState(key);
  };
  // A past run opens, or sweeps, the strategy it came from.
  const strategyId = (key: string) => past(key)?.strategyId ?? key;
  const onOpen = (key: string) => openStrategy(strategyId(key));
  const onSweep = (key: string) => sweepStrategy(strategyId(key));
  const picked = picks.flatMap((key) => {
    const h = past(key);
    if (h) return [strategyAt(h, labelOf(h))];
    return strategies.filter((s) => s.id === key);
  });
  const rows: Row[] = picked.flatMap((s, i) => {
    const r = stateOf(s.id);
    if (r.status !== "done") return [];
    const run = runOf(s, r.parts);
    return run
      ? [{ s, i, run, f: r.figures ?? figures(run), stale: !past(s.id) && r.version !== s.version }]
      : [];
  });
  const [lens, setLens] = useState<Lens>("usd");
  // Every strategy with a run, to switch in and out of the comparison.
  const withRuns = strategies.filter((s) => s.last || stateOf(s.id).status === "done");
  const toggle = (id: string) => {
    if (picks.includes(id)) {
      if (picks.length > 1) onPicks(picks.filter((x) => x !== id));
    } else {
      // Full: the newest pick makes room, so a click always switches.
      onPicks([...picks.slice(0, MAX_COMPARE - 1), id]);
    }
  };

  return (
    <div className="lab-cmp">
      {withRuns.length > 1 && (
        <div className="lab-cmp-runs">
          <span className="lab-label">
            {t("bt.cmp.runs")} <span className="lab-count">{withRuns.length}</span>
            <Help title={t("bt.cmp.runs")} text={t("bt.help.cmpRuns")} />
          </span>
          <div className="lab-cmp-chips">
            {withRuns.map((s) => {
              const at = picks.indexOf(s.id);
              const ret = s.last?.ret;
              return (
                <button
                  key={s.id}
                  type="button"
                  className={`lab-cmp-run${at >= 0 ? " on" : ""}`}
                  style={at >= 0 ? hueStyle(at) : undefined}
                  aria-pressed={at >= 0}
                  title={
                    at >= 0
                      ? t("bt.cmp.remove", { name: s.name })
                      : t("bt.cmp.addName", { name: s.name })
                  }
                  onClick={() => toggle(s.id)}
                >
                  <i className="lab-cmp-sw" />
                  <span>{s.name}</span>
                  {ret !== undefined && <b className={tone(ret)}>{pct(ret, 1)}</b>}
                </button>
              );
            })}
          </div>
          <span className="lab-dim">{t("bt.cmp.runsHint", { n: MAX_COMPARE })}</span>
        </div>
      )}
      {history.length > 0 && (
        <div className="lab-cmp-runs">
          <span className="lab-label">
            {t("bt.cmp.past")} <span className="lab-count">{history.length}</span>
            <Help title={t("bt.cmp.past")} text={t("bt.help.cmpPast")} />
          </span>
          <div className="lab-cmp-chips">
            {history.slice(0, 24).map((h) => {
              const key = `run:${h.id}`;
              const at = picks.indexOf(key);
              return (
                <button
                  key={h.id}
                  type="button"
                  className={`lab-cmp-run${at >= 0 ? " on" : ""}`}
                  style={at >= 0 ? hueStyle(at) : undefined}
                  aria-pressed={at >= 0}
                  title={`${labelOf(h)} · v${h.version} · ${short(h.at)}`}
                  onClick={() => toggle(key)}
                >
                  <i className="lab-cmp-sw" />
                  <span>{labelOf(h)}</span>
                  <em className="lab-dim">{short(h.at)}</em>
                  <b className={tone(h.figures.ret)}>{pct(h.figures.ret, 1)}</b>
                </button>
              );
            })}
          </div>
        </div>
      )}
      <div className="lab-cmp-cards">
        {picked.map((s, i) => (
          <RunCard
            key={s.id}
            s={s}
            i={i}
            row={rows.find((r) => r.s.id === s.id)}
            state={stateOf(s.id)}
            onRemove={
              picked.length > 1 ? () => onPicks(picks.filter((id) => id !== s.id)) : undefined
            }
            onRun={() => onRun(s.id)}
            onOpen={() => onOpen(s.id)}
          />
        ))}
        {picked.length < MAX_COMPARE && (
          <AddRun
            strategies={strategies.filter((s) => !picks.includes(s.id))}
            onAdd={(id) =>
              onPicks([...picks.filter((x) => strategies.some((s) => s.id === x)), id])
            }
          />
        )}
      </div>

      {rows.length === 0 ? (
        <div className="lab-panel lab-empty">
          <p>{t(picked.length ? "bt.cmp.noneRun" : "bt.cmp.empty")}</p>
        </div>
      ) : (
        <div className="lab-cmp-main">
          <section className="lab-panel lab-cmp-charts">
            <div className="lab-ph">
              <h2>{t("bt.cmp.equity")}</h2>
              <Help title={t("bt.cmp.equity")} text={t("bt.help.cmpEquity")} />
              <span className="lab-cmp-legend">
                {rows.map((r) => (
                  <span key={r.s.id} style={hueStyle(r.i)}>
                    <i />
                    {r.s.name}
                  </span>
                ))}
              </span>
              <span className="lab-ph-r">
                <PeriodNote rows={rows} />
                <Seg<Lens>
                  label={t("bt.cmp.lens")}
                  value={lens}
                  onChange={setLens}
                  options={[
                    { value: "usd", label: "$" },
                    { value: "pct", label: "%" },
                    { value: "r", label: "R" },
                  ]}
                />
              </span>
            </div>
            <EquityChart rows={rows} lens={lens} />
            <div className="lab-ph lab-cmp-ddh">
              <h2>{t("bt.cmp.drawdown")}</h2>
              <Help title={t("bt.cmp.drawdown")} text={t("bt.help.cmpDrawdown")} />
              <span className="lab-ph-r lab-dim">{t("bt.cmp.ownHigh")}</span>
            </div>
            <DrawdownChart rows={rows} />
          </section>
          <div className="lab-cmp-side">
            <SideBySide rows={rows} />
            <WhatChanged rows={rows} picked={picked} onOpen={onOpen} onSweep={onSweep} />
          </div>
        </div>
      )}
    </div>
  );
}

function RunCard({
  s,
  i,
  row,
  state,
  onRemove,
  onRun,
  onOpen,
}: {
  s: LabStrategy;
  i: number;
  row?: Row;
  state: CompareRun;
  /** None while it's the only one: the tab would show it again. */
  onRemove?: () => void;
  onRun: () => void;
  onOpen: () => void;
}) {
  const markets = useVenueMarkets(s.venue);
  const extra = (s.extra ?? []).length;
  const where = `${marketName(markets, s.market)}${extra ? ` +${extra}` : ""} · ${s.interval}`;
  return (
    <section className="lab-panel lab-cmp-card" style={hueStyle(i)}>
      <div className="lab-cmp-card-top">
        <button type="button" className="lab-cmp-name" onClick={onOpen} title={t("bt.cmp.open")}>
          <i className="lab-cmp-sw" />
          <b>{s.name}</b>
          <span className="lab-dim">v{s.version}</span>
        </button>
        {onRemove && (
          <button
            type="button"
            className="lab-cmp-x"
            aria-label={t("bt.cmp.remove", { name: s.name })}
            onClick={onRemove}
          >
            <LuX size={13} aria-hidden />
          </button>
        )}
      </div>
      {row ? (
        <div className="lab-cmp-card-body">
          <span className="lab-dim">
            {where} · {t("bt.cmp.trades", { n: row.f.trades })} · dd {pct(row.f.maxDrawdown, 1)}
            {row.stale && <em className="lab-cmp-stale">{t("bt.cmp.stale")}</em>}
          </span>
          <span className="lab-cmp-ret">
            <b className={tone(row.f.ret)}>{pct(row.f.ret, 1)}</b>
            {row.f.heldOut && (
              <small className="lab-dim">
                {t("bt.cmp.heldOutShort", { v: pct(row.f.retOut, 1) })}
              </small>
            )}
          </span>
        </div>
      ) : (
        <div className="lab-cmp-card-body">
          <span className="lab-dim">
            {where} ·{" "}
            {state.status === "running"
              ? t("bt.running")
              : state.status === "loading"
                ? t("bt.cmp.loading")
                : state.status === "error"
                  ? state.error
                  : t("bt.cmp.notRun")}
          </span>
          {(state.status === "none" || state.status === "error") && (
            <button type="button" className="lab-btn small" onClick={onRun}>
              <LuPlay size={11} aria-hidden />
              {t("bt.runBacktest")}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function AddRun({
  strategies,
  onAdd,
}: {
  strategies: readonly LabStrategy[];
  onAdd: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div className="lab-cmp-add" ref={box}>
      <button
        type="button"
        className="lab-cmp-addbtn"
        aria-expanded={open}
        disabled={strategies.length === 0}
        onClick={() => setOpen((o) => !o)}
      >
        <span>
          <LuPlus size={13} aria-hidden /> {t("bt.cmp.add")}
        </span>
        <small className="lab-dim">
          {strategies.length === 0 ? t("bt.cmp.noMore") : t("bt.cmp.upTo", { n: MAX_COMPARE })}
        </small>
      </button>
      {open && (
        <div className="lab-cmp-menu" role="menu">
          {strategies.map((s) => (
            <button
              key={s.id}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onAdd(s.id);
              }}
            >
              <span>{s.name}</span>
              {s.last ? (
                <b className={tone(s.last.ret)}>{pct(s.last.ret, 1)}</b>
              ) : (
                <small className="lab-dim">{t("bt.cmp.notRun")}</small>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function PeriodNote({ rows }: { rows: Row[] }) {
  const runs = rows.map((r) => r.run);
  const first = runs[0];
  if (!first) return null;
  if (!samePeriod(runs))
    return <span className="lab-dim lab-cmp-warn">{t("bt.cmp.otherPeriods")}</span>;
  return (
    <span className="lab-dim">
      {t("bt.cmp.samePeriod", {
        from: short(first.bars[0]?.time ?? 0),
        to: short(first.bars.at(-1)?.time ?? 0),
      })}
    </span>
  );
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

/** The first of each month between two times, for the time axis. */
function months(from: number, to: number): number[] {
  const out: number[] = [];
  const d = new Date(from);
  let m = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
  while (m <= to) {
    out.push(m);
    const n = new Date(m);
    m = Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 1);
  }
  // A long period: every other month, or every quarter.
  const every = out.length > 24 ? 3 : out.length > 12 ? 2 : 1;
  return out.filter((_, i) => i % every === 0);
}

const W = 1000;
const H = 340;
const DD_H = 120;

function useSpan(rows: Row[]) {
  return useMemo(() => {
    const t0 = Math.min(...rows.map((r) => r.run.bars[0]?.time ?? Infinity));
    const t1 = Math.max(...rows.map((r) => r.run.bars.at(-1)?.time ?? -Infinity));
    return { t0, t1, span: t1 - t0 || 1 };
  }, [rows]);
}

const path = (c: Curve, x: (t: number) => number, y: (v: number) => number) =>
  c.times
    .map((tm, i) => `${i ? "L" : "M"}${x(tm).toFixed(1)},${y(c.values[i] ?? 0).toFixed(1)}`)
    .join("");

function EquityChart({ rows, lens }: { rows: Row[]; lens: Lens }) {
  const { t0, t1, span } = useSpan(rows);
  const curves = useMemo(() => rows.map((r) => thinCurve(curve(r.run, lens))), [rows, lens]);
  // Buy & hold, where every run is the same market over the same days.
  const first = rows[0];
  const oneMarket =
    first &&
    lens !== "r" &&
    rows.every(
      (r) => r.s.venue === first.s.venue && r.s.market === first.s.market && !r.s.extra?.length,
    ) &&
    samePeriod(rows.map((r) => r.run));
  const hold = useMemo(() => {
    if (!oneMarket || !first) return undefined;
    const b0 = first.run.buyHold[0] ?? 0;
    return thinCurve({
      times: first.run.bars.map((b) => b.time).slice(0, first.run.buyHold.length),
      values: first.run.buyHold.map((v) => (lens === "pct" ? (b0 > 0 ? v / b0 - 1 : 0) : v)),
    });
  }, [oneMarket, first, lens]);
  const all = curves.flatMap((c) => c.values);
  const base = lens === "usd" ? (first?.run.equity[0] ?? 0) : 0;
  let lo = Math.min(base, ...all);
  let hi = Math.max(base, ...all);
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.06;
  lo -= pad;
  hi += pad;
  const x = (tm: number) => ((tm - t0) / span) * W;
  const y = (v: number) => H - ((v - lo) / (hi - lo)) * H;
  const holdOut = sharedHoldOut(rows.map((r) => r.run));
  const holdEnd = hold?.values.at(-1);
  const holdNote =
    holdEnd === undefined
      ? undefined
      : holdEnd > hi
        ? t("bt.cmp.holdAbove", { v: lensText(lens, holdEnd, lens === "pct") })
        : holdEnd < lo
          ? t("bt.cmp.holdBelow", { v: lensText(lens, holdEnd, lens === "pct") })
          : t("bt.cmp.holdEnded", { v: lensText(lens, holdEnd, lens === "pct") });

  // Where the pointer is: each run's value there, and who leads by how much.
  const [hover, setHover] = useState<number>();
  const at =
    hover === undefined
      ? undefined
      : rows
          .map((r, k) => ({ r, v: valueAt(curves[k] as Curve, hover) }))
          .filter((p): p is { r: Row; v: number } => p.v !== undefined)
          .sort((a, b) => b.v - a.v);
  const lead =
    at && at.length > 1 && at[0] && at[1] ? { who: at[0], by: at[0].v - at[1].v } : undefined;

  return (
    <>
      {holdNote && <span className="lab-dim lab-pad lab-cmp-hold">{holdNote}</span>}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the pointer only reads values off the lines; the table beside it has them all */}
      <div
        className="lab-cmp-chart"
        onMouseMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          const f = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
          setHover(t0 + f * span);
        }}
        onMouseLeave={() => setHover(undefined)}
      >
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={t("bt.cmp.equity")}
        >
          {holdOut !== undefined && (
            <rect x={x(holdOut)} y={0} width={W - x(holdOut)} height={H} className="lab-cmp-out" />
          )}
          {ticks(lo, hi).map((v) => (
            <line
              key={v}
              x1={0}
              x2={W}
              y1={y(v)}
              y2={y(v)}
              className="lab-cmp-grid"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {hold && (
            <path
              d={path(hold, x, y)}
              className="lab-cmp-hold-line"
              vectorEffect="non-scaling-stroke"
            />
          )}
          {curves.map((c, k) => (
            <path
              key={rows[k]?.s.id}
              d={path(c, x, y)}
              className="lab-cmp-line"
              style={hueStyle(rows[k]?.i ?? k)}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {hover !== undefined && (
            <line
              x1={x(hover)}
              x2={x(hover)}
              y1={0}
              y2={H}
              className="lab-cmp-cross"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>
        {holdOut !== undefined && (
          <span className="lab-cmp-outlabel" style={{ left: `${(x(holdOut) / W) * 100}%` }}>
            {t("bt.cmp.heldOut")}
          </span>
        )}
        {ticks(lo, hi).map((v) => (
          <span key={v} className="lab-cmp-y" style={{ top: `${(y(v) / H) * 100}%` }}>
            {lensText(lens, v)}
          </span>
        ))}
        {months(t0, t1).map((m) => (
          <span key={m} className="lab-cmp-x" style={{ left: `${(x(m) / W) * 100}%` }}>
            {month(m)}
          </span>
        ))}
        {hover !== undefined && at && at.length > 0 && (
          <div
            className={`lab-cmp-tip${x(hover) > W * 0.6 ? " left" : ""}`}
            style={{ left: `${(x(hover) / W) * 100}%` }}
          >
            <span className="lab-dim">{short(hover)}</span>
            {at.map((p) => (
              <span key={p.r.s.id} style={hueStyle(p.r.i)}>
                <i />
                {p.r.s.name}
                <b>{lensText(lens, p.v)}</b>
              </span>
            ))}
            {lead && (
              <strong>
                {t("bt.cmp.ahead", { name: lead.who.r.s.name, by: lensText(lens, lead.by, true) })}
              </strong>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function DrawdownChart({ rows }: { rows: Row[] }) {
  const { t0, span } = useSpan(rows);
  const curves = useMemo(
    () =>
      rows.map((r) =>
        thinCurve({
          times: r.run.bars.map((b) => b.time).slice(0, r.run.equity.length),
          values: underwater(r.run.equity),
        }),
      ),
    [rows],
  );
  const lo = Math.min(-0.01, ...curves.flatMap((c) => c.values)) * 1.08;
  const x = (tm: number) => ((tm - t0) / span) * W;
  const y = (v: number) => (v / lo) * DD_H;
  return (
    <div className="lab-cmp-chart dd">
      <svg
        viewBox={`0 0 ${W} ${DD_H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={t("bt.cmp.drawdown")}
      >
        {ticks(lo, 0, 2).map((v) => (
          <line
            key={v}
            x1={0}
            x2={W}
            y1={y(v)}
            y2={y(v)}
            className="lab-cmp-grid"
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {curves.map((c, k) => (
          <path
            key={rows[k]?.s.id}
            d={path(c, x, y)}
            className="lab-cmp-line thin"
            style={hueStyle(rows[k]?.i ?? k)}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      {ticks(lo, 0, 2).map((v) => (
        <span key={v} className="lab-cmp-y" style={{ top: `${(y(v) / DD_H) * 100}%` }}>
          {pct(v, 0, false)}
        </span>
      ))}
    </div>
  );
}

const ratio = (v: number | undefined) => (v === undefined ? "—" : v.toFixed(2));
const rText = (v: number) => `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(2)}R`;

function SideBySide({ rows }: { rows: Row[] }) {
  const f = rows.map((r) => r.f);
  const anyOut = f.some((x) => x.heldOut);
  const lines: {
    key: string;
    label: string;
    values: (number | undefined)[];
    text: (v: number | undefined) => string;
    low?: boolean;
    rank?: boolean;
  }[] = [
    {
      key: "ret",
      label: t("bt.cmp.m.ret"),
      values: f.map((x) => x.ret),
      text: (v) => pct(v ?? 0, 1),
    },
    ...(anyOut
      ? [
          {
            key: "out",
            label: t("bt.cmp.m.out"),
            values: f.map((x) => (x.heldOut ? x.retOut : undefined)),
            text: (v: number | undefined) => (v === undefined ? "—" : pct(v, 1)),
          },
        ]
      : []),
    {
      key: "dd",
      label: t("bt.cmp.m.dd"),
      values: f.map((x) => x.maxDrawdown),
      text: (v) => pct(v ?? 0, 1),
    },
    { key: "calmar", label: t("bt.cmp.m.calmar"), values: f.map((x) => x.calmar), text: ratio },
    { key: "pf", label: t("bt.cmp.m.pf"), values: f.map((x) => x.profitFactor), text: ratio },
    {
      key: "win",
      label: t("bt.cmp.m.win"),
      values: f.map((x) => x.winRate),
      text: (v) => pct(v ?? 0, 0, false),
    },
    {
      key: "avg",
      label: t("bt.cmp.m.avg"),
      values: f.map((x) => x.avgR),
      text: (v) => rText(v ?? 0),
    },
    {
      key: "trades",
      label: t("bt.cmp.m.trades"),
      values: f.map((x) => x.trades),
      text: (v) => String(v ?? 0),
      rank: false,
    },
    {
      key: "in",
      label: t("bt.cmp.m.inMarket"),
      values: f.map((x) => x.inMarket),
      text: (v) => pct(v ?? 0, 0, false),
      rank: false,
    },
    {
      key: "costs",
      label: t("bt.cmp.m.costs"),
      values: f.map((x) => x.costs),
      text: (v) => money(-(v ?? 0)),
      low: true,
    },
  ];
  return (
    <section className="lab-panel lab-cmp-table">
      <div className="lab-ph">
        <h2>{t("bt.cmp.sideBySide")}</h2>
        <Help title={t("bt.cmp.sideBySide")} text={t("bt.help.sideBySide")} />
        <span className="lab-ph-r lab-dim">
          <i className="lab-cmp-dot" /> {t("bt.cmp.best")}
        </span>
      </div>
      <table>
        <thead>
          <tr>
            <th />
            {rows.map((r) => (
              <th key={r.s.id} style={hueStyle(r.i)} title={r.s.name}>
                <i className="lab-cmp-sw" />
                <span>{r.s.name}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => {
            const top = l.rank === false ? new Set<number>() : best(l.values, l.low);
            return (
              <tr key={l.key}>
                <th scope="row">{l.label}</th>
                {l.values.map((v, k) => (
                  <td key={rows[k]?.s.id}>
                    {l.text(v)}
                    {top.has(k) ? (
                      <i className="lab-cmp-dot" role="img" aria-label={t("bt.cmp.best")} />
                    ) : (
                      <i className="lab-cmp-dot none" />
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

const nameOf = (row: Setting) =>
  row.key === "market"
    ? t("bt.cmp.s.market")
    : row.key === "interval"
      ? t("bt.cmp.s.interval")
      : row.key === "period"
        ? t("bt.cmp.s.period")
        : (row.label ?? t(`bt.p.${row.key}` as "bt.p.fast"));

function settingText(row: Setting, v: number | string | undefined, s: LabStrategy): string {
  if (v === undefined) return "—";
  if (row.key === "market") return s.market;
  if (row.key === "period") {
    return s.period === "custom" && s.from !== undefined && s.to !== undefined
      ? `${short(s.from)} – ${short(s.to)}`
      : t(`bt.period.${s.period}` as "bt.period.1y");
  }
  if (typeof v === "string") return v;
  return row.kind === "pct" ? `${Number((v * 100).toFixed(2))}%` : String(Number(v.toFixed(4)));
}

function WhatChanged({
  rows,
  picked,
  onOpen,
  onSweep,
}: {
  rows: Row[];
  picked: LabStrategy[];
  onOpen: (id: string) => void;
  onSweep: (id: string) => void;
}) {
  const list = settings(picked);
  // Only what someone differs in, after where they're tested.
  const shownRows = list.filter((r, k) => k < 3 || r.differs.some(Boolean));
  const base = rows.find((r) => r.i === 0);
  const leader = [...rows].sort((a, b) => b.f.ret - a.f.ret)[0];
  const insight = (() => {
    if (!leader || rows.length < 2) return undefined;
    if (!base || leader.s.id === base.s.id) {
      const next = [...rows].sort((a, b) => b.f.ret - a.f.ret)[1];
      if (!next) return undefined;
      return t("bt.cmp.i.holds", {
        name: leader.s.name,
        pts: ((leader.f.ret - next.f.ret) * 100).toFixed(1),
        next: next.s.name,
      });
    }
    const differs = list.filter((r) => r.differs[leader.i]).map((r) => nameOf(r).toLowerCase());
    const out =
      leader.f.heldOut && base.f.heldOut
        ? leader.f.retOut >= base.f.retOut
          ? t("bt.cmp.i.outBetter")
          : t("bt.cmp.i.outWorse")
        : "";
    const ddGap = leader.f.maxDrawdown - base.f.maxDrawdown;
    const dd =
      Math.abs(ddGap) < 0.005
        ? t("bt.cmp.i.ddSame")
        : ddGap < 0
          ? t("bt.cmp.i.ddDeeper", { pts: (-ddGap * 100).toFixed(1) })
          : t("bt.cmp.i.ddShallower", { pts: (ddGap * 100).toFixed(1) });
    return t("bt.cmp.i.beats", {
      name: leader.s.name,
      pts: ((leader.f.ret - base.f.ret) * 100).toFixed(1),
      base: base.s.name,
      out,
      dd,
      what: differs.length ? t("bt.cmp.i.differs", { what: differs.join(", ") }) : "",
    });
  })();
  const sweepable = leader && paramSpecs(leader.s.strategy).length > 0;
  return (
    <section className="lab-panel lab-cmp-changed">
      <div className="lab-ph">
        <h2>{t("bt.cmp.changed")}</h2>
        <Help title={t("bt.cmp.changed")} text={t("bt.help.changed")} />
        {picked[0] && (
          <span className="lab-ph-r lab-dim">{t("bt.cmp.against", { name: picked[0].name })}</span>
        )}
      </div>
      <div className="lab-cmp-grid-set" style={{ "--n": picked.length } as CSSProperties}>
        {shownRows.map((r) => (
          <div key={r.key} className="lab-cmp-setrow">
            <span className="lab-mut">{nameOf(r)}</span>
            {r.values.map((v, k) => (
              <span
                key={picked[k]?.id}
                className={`lab-cmp-chip${r.differs[k] ? " diff" : ""}`}
                title={picked[k]?.name}
              >
                {picked[k] ? settingText(r, v, picked[k]) : "—"}
              </span>
            ))}
          </div>
        ))}
        {shownRows.length === 3 && picked.length > 1 && (
          <p className="lab-dim lab-cmp-same">{t("bt.cmp.sameSettings")}</p>
        )}
      </div>
      {insight && <p className="lab-cmp-insight">{insight}</p>}
      {leader && rows.length > 1 && (
        <div className="lab-cmp-acts">
          {sweepable && (
            <button type="button" className="lab-btn" onClick={() => onSweep(leader.s.id)}>
              {t("bt.cmp.sweep", { name: leader.s.name })}
            </button>
          )}
          <button type="button" className="lab-btn" onClick={() => onOpen(leader.s.id)}>
            {t("bt.cmp.openName", { name: leader.s.name })}
          </button>
        </div>
      )}
    </section>
  );
}
