import type { Cell } from "@pewterdesk/core";
import { t } from "@pewterdesk/ui";
import { useMemo, useState } from "react";
import {
  LuCheck,
  LuLightbulb,
  LuLock,
  LuPlay,
  LuSlidersHorizontal,
  LuTriangleAlert,
} from "react-icons/lu";
import {
  allMarkets,
  getParam,
  type LabStrategy,
  type ParamSpec,
  paramSpecs,
  type Rank,
  runOptimize,
  score,
  steps,
} from "../../lib/backtestLab";
import {
  cellValue,
  type Grid,
  grid,
  histogram,
  type Lens,
  luckOf,
  neighbours,
  placeOf,
  spearman,
} from "../../lib/backtestReport";
import { Help, pct, Seg, Sentence, tone } from "./parts";

interface AxisDraft {
  param: string;
  from: number;
  to: number;
  by: number;
}

/** A setting's name: its own label (a graph node's), or the template's word for it. */
const nameOf = (spec: ParamSpec | undefined, name: string) =>
  spec?.label ?? t(`bt.p.${name}` as "bt.p.fast");

const shown = (spec: ParamSpec | undefined, v: number) =>
  spec?.kind === "pct" ? `${Number((v * 100).toFixed(2))}%` : String(Number(v.toFixed(4)));

function axisFor(spec: ParamSpec, current: number): AxisDraft {
  const [from, to, by] = spec.range(current);
  return {
    param: spec.name,
    from: Number(from.toFixed(6)),
    to: Number(to.toFixed(6)),
    by: Number(by.toFixed(6)),
  };
}

const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;

/** Market colours for a return, stronger as it nears `max`. */
const heat = (v: number, max: number) => {
  const k = max > 0 ? Math.min(1, Math.abs(v) / max) : 0;
  return `color-mix(in srgb, var(${v >= 0 ? "--pd-buy" : "--pd-sell"}) ${Math.round(12 + k * 58)}%, var(--pd-surface))`;
};

function AxisCard({
  label,
  specs,
  axis,
  onChange,
  current,
}: {
  label: string;
  specs: ParamSpec[];
  axis: AxisDraft;
  onChange: (a: AxisDraft) => void;
  current: (name: string) => number;
}) {
  const spec = specs.find((s) => s.name === axis.param);
  const k = spec?.kind === "pct" ? 100 : 1;
  const values = steps(axis.from, axis.to, axis.by);
  return (
    <div className="lab-axis">
      <div className="lab-axis-head">
        <select
          className="lab-axis-pick"
          value={axis.param}
          aria-label={label}
          onChange={(e) => {
            const next = specs.find((s) => s.name === e.target.value);
            if (next) onChange(axisFor(next, current(next.name)));
          }}
        >
          {specs.map((s) => (
            <option key={s.name} value={s.name}>
              {nameOf(s, s.name)}
            </option>
          ))}
        </select>
        <span className="lab-dim">{label}</span>
      </div>
      <div className="lab-grid3 tight">
        {(["from", "to", "by"] as const).map((f) => (
          <label key={f} className="lab-field lab-boxed">
            <span>{t(`bt.opt.${f}`)}</span>
            <span className="lab-input">
              <input
                type="number"
                value={Number((axis[f] * k).toFixed(4))}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n)) onChange({ ...axis, [f]: n / k });
                }}
              />
              {spec?.kind === "pct" && <em>%</em>}
            </span>
          </label>
        ))}
      </div>
      <div className="lab-vals">
        {values.map((v) => (
          <i key={v} className={near(v, current(axis.param)) ? "on" : undefined}>
            {shown(spec, v)}
          </i>
        ))}
        {values.length === 0 && <span className="lab-warn">{t("bt.opt.badRange")}</span>}
      </div>
    </div>
  );
}

type SweepState =
  | { status: "idle" }
  | { status: "running"; at: number }
  | { status: "done"; cells: Cell[]; x: AxisDraft; y?: AxisDraft; took: number }
  | { status: "error"; error: string };

/**
 * The optimizer: one or two of a strategy's settings varied over a grid, each
 * cell a whole backtest on the same candles. Cells are scored on the tuned-on
 * days; the held-out days are shown beside them. Picking a cell reads it; only
 * "Use" changes the strategy (a new version, run at once).
 */
export function OptimizeView({
  strategy,
  onApply,
}: {
  strategy: LabStrategy;
  /** Takes the cell's settings into the strategy, and runs it. */
  onApply: (patch: Record<string, number>) => void;
}) {
  const specs = useMemo(() => paramSpecs(strategy.strategy), [strategy.strategy]);
  const current = (name: string) => getParam(strategy.strategy, name);
  const [x, setX] = useState<AxisDraft>(() => {
    const first = specs[0] as ParamSpec;
    return axisFor(first, getParam(strategy.strategy, first.name));
  });
  const [useY, setUseY] = useState(specs.length > 1);
  const [y, setY] = useState<AxisDraft>(() => {
    const second = (specs[1] ?? specs[0]) as ParamSpec;
    return axisFor(second, getParam(strategy.strategy, second.name));
  });
  const [rank, setRank] = useState<Rank>("ret");
  const hasOut = strategy.holdOutDays > 0;
  const [lens, setLens] = useState<Lens>(hasOut ? "out" : "in");
  const [state, setState] = useState<SweepState>({ status: "idle" });
  const [pick, setPick] = useState<Cell>();

  const xs = steps(x.from, x.to, x.by);
  const ys = useY ? steps(y.from, y.to, y.by) : [];
  const count = xs.length * (useY ? ys.length : 1);
  const tooMany = count > 400;
  const sameParam = useY && x.param === y.param;
  const canGo = count > 0 && !tooMany && !sameParam && (!useY || ys.length > 0);

  const go = () => {
    if (!canGo) return;
    const at = Date.now();
    setState({ status: "running", at });
    setPick(undefined);
    runOptimize(strategy, {
      x: { param: x.param, values: xs },
      y: useY ? { param: y.param, values: ys } : undefined,
    }).then(
      (cells) =>
        setState({ status: "done", cells, x, y: useY ? y : undefined, took: Date.now() - at }),
      (e: unknown) =>
        setState({ status: "error", error: e instanceof Error ? e.message : String(e) }),
    );
  };

  const draftX = specs.find((s) => s.name === x.param);
  const draftY = specs.find((s) => s.name === y.param);
  const done = state.status === "done" ? state : undefined;
  const g = useMemo(() => (done ? grid(done.cells) : undefined), [done]);
  const xSpec = specs.find((s) => s.name === done?.x.param);
  const ySpec = specs.find((s) => s.name === done?.y?.param);
  const isYours = (c: Cell) =>
    Boolean(
      done &&
        near(c.x, current(done.x.param)) &&
        (!done.y || (c.y != null && near(c.y, current(done.y.param)))),
    );
  const yours = done?.cells.find(isYours);
  const picked = pick ?? yours;
  const label = (c: Cell) => `${shown(xSpec, c.x)}${c.y != null ? ` / ${shown(ySpec, c.y)}` : ""}`;

  const ranked = useMemo(
    () =>
      done
        ? done.cells
            .filter((c) => c.summary)
            .sort((a, b) => (score(b, rank) ?? -Infinity) - (score(a, rank) ?? -Infinity))
        : [],
    [done, rank],
  );
  const top = ranked[0];

  return (
    <div className="lab-opt">
      <Setup
        strategy={strategy}
        specs={specs}
        x={x}
        setX={setX}
        y={y}
        setY={setY}
        useY={useY}
        setUseY={setUseY}
        rank={rank}
        setRank={setRank}
        current={current}
        count={count}
        tooMany={tooMany}
        sameParam={sameParam}
        canGo={canGo}
        state={state}
        onGo={go}
      />

      <section className="lab-panel lab-opt-grid">
        <div className="lab-ph">
          <h2>
            {done
              ? done.y
                ? `${nameOf(xSpec, done.x.param)} × ${nameOf(ySpec, done.y.param)}`
                : nameOf(xSpec, done.x.param)
              : useY
                ? `${nameOf(draftX, x.param)} × ${nameOf(draftY, y.param)}`
                : nameOf(draftX, x.param)}
          </h2>
          <Help title={t("bt.opt.heatmap")} text={t("bt.help.heatmap")} />
          {done && hasOut && (
            <span className="lab-ph-r">
              <span className="lab-dim">{t("bt.opt.colourBy")}</span>
              <Seg<Lens>
                label={t("bt.opt.colourBy")}
                value={lens}
                onChange={setLens}
                options={[
                  { value: "in", label: t("bt.opt.tunedOn") },
                  { value: "out", label: t("bt.opt.heldOut") },
                ]}
              />
            </span>
          )}
        </div>
        {(state.status === "idle" || state.status === "running") && (
          <SweepPreview
            strategy={strategy}
            xs={xs}
            ys={useY ? ys : []}
            xSpec={draftX}
            ySpec={useY ? draftY : undefined}
            xName={nameOf(draftX, x.param)}
            yName={useY ? nameOf(draftY, y.param) : undefined}
            yours={(xv, yv) =>
              near(xv, current(x.param)) && (yv === undefined || near(yv, current(y.param)))
            }
            count={count}
            canGo={canGo}
            running={state.status === "running"}
            onGo={go}
          />
        )}
        {state.status === "error" && <div className="lab-empty lab-warn">{state.error}</div>}
        {done && g && (
          <Heatmap
            g={g}
            lens={lens}
            hasOut={hasOut}
            xSpec={xSpec}
            ySpec={ySpec}
            yLabel={done.y ? nameOf(ySpec, done.y.param) : undefined}
            isYours={isYours}
            top={top}
            picked={picked}
            onPick={setPick}
            cells={done.cells}
          />
        )}
      </section>

      <section className="lab-opt-side">
        {done && g ? (
          <>
            <PickPanel
              cells={done.cells}
              g={g}
              cell={picked}
              isYours={picked ? isYours(picked) : false}
              hasOut={hasOut}
              label={picked ? label(picked) : ""}
            />
            <LuckPanel cells={done.cells} hasOut={hasOut} />
            <BestPanel
              ranked={ranked}
              hasOut={hasOut}
              picked={picked}
              yours={yours}
              label={label}
              onPick={setPick}
              onUse={(c) => {
                const patch: Record<string, number> = { [done.x.param]: c.x };
                if (done.y && c.y != null) patch[done.y.param] = c.y;
                onApply(patch);
              }}
              isYours={isYours}
            />
          </>
        ) : (
          <LookFor hasOut={hasOut} />
        )}
      </section>
    </div>
  );
}

function Setup({
  strategy,
  specs,
  x,
  setX,
  y,
  setY,
  useY,
  setUseY,
  rank,
  setRank,
  current,
  count,
  tooMany,
  sameParam,
  canGo,
  state,
  onGo,
}: {
  strategy: LabStrategy;
  specs: ParamSpec[];
  x: AxisDraft;
  setX: (a: AxisDraft) => void;
  y: AxisDraft;
  setY: (a: AxisDraft) => void;
  useY: boolean;
  setUseY: (v: boolean) => void;
  rank: Rank;
  setRank: (r: Rank) => void;
  current: (name: string) => number;
  count: number;
  tooMany: boolean;
  sameParam: boolean;
  canGo: boolean;
  state: SweepState;
  onGo: () => void;
}) {
  const running = state.status === "running";
  const markets = allMarkets(strategy).join(", ");
  return (
    <section className="lab-panel lab-opt-setup">
      <div className="lab-sec">
        <span className="lab-label">
          {useY ? t("bt.opt.vary") : t("bt.opt.varyOne")}{" "}
          <Help title={useY ? t("bt.opt.vary") : t("bt.opt.varyOne")} text={t("bt.help.vary")} />
        </span>
        <AxisCard
          label={t("bt.opt.across")}
          specs={specs}
          axis={x}
          onChange={setX}
          current={current}
        />
        {useY && (
          <AxisCard
            label={t("bt.opt.down")}
            specs={specs}
            axis={y}
            onChange={setY}
            current={current}
          />
        )}
        {specs.length > 1 && (
          <label className="lab-switch">
            <input type="checkbox" checked={useY} onChange={(e) => setUseY(e.target.checked)} />
            <span>{t("bt.opt.second")}</span>
          </label>
        )}
      </div>
      <div className="lab-sec">
        <span className="lab-label">{t("bt.opt.kept", { name: strategy.name })}</span>
        <p className="lab-sentence small">
          <Sentence config={strategy.strategy} />
        </p>
        <span className="lab-dim">
          {markets} · {strategy.interval} · {t(`bt.period.${strategy.period}`)}
        </span>
      </div>
      <div className="lab-sec">
        <span className="lab-label">
          {t("bt.opt.rankBy")} <Help title={t("bt.opt.rankBy")} text={t("bt.help.rankBy")} />
        </span>
        <Seg<Rank>
          label={t("bt.opt.rankBy")}
          value={rank}
          onChange={setRank}
          options={[
            { value: "ret", label: t("bt.opt.rank.ret") },
            { value: "calmar", label: t("bt.opt.rank.calmar") },
            { value: "pf", label: t("bt.opt.rank.pf") },
            ...(strategy.holdOutDays > 0
              ? [{ value: "retOut" as const, label: t("bt.opt.rank.retOut") }]
              : []),
          ]}
        />
        <div className={`lab-lock${rank === "retOut" ? " warn" : ""}`}>
          <LuLock size={13} aria-hidden />
          <p>
            {rank === "retOut"
              ? t("bt.opt.peekWarn")
              : strategy.holdOutDays > 0
                ? t("bt.opt.honest", { n: strategy.holdOutDays })
                : t("bt.opt.noHoldOut")}
          </p>
        </div>
      </div>
      <div className="lab-opt-go">
        {sameParam && <p className="lab-warn">{t("bt.opt.same")}</p>}
        {tooMany && <p className="lab-warn">{t("bt.opt.tooMany", { n: count })}</p>}
        <div className="lab-progress">
          <span className="lab-meter">
            <i
              className={running ? "busy" : undefined}
              style={{ width: state.status === "done" ? "100%" : running ? "100%" : "0%" }}
            />
          </span>
          <span className="lab-dim">
            {state.status === "done"
              ? `${t("bt.opt.runs", { n: state.cells.length })} · ${(state.took / 1000).toFixed(1)}s`
              : t("bt.opt.runs", { n: count })}
          </span>
        </div>
        <button
          type="button"
          className="lab-btn primary big"
          disabled={running || !canGo}
          onClick={onGo}
        >
          <LuPlay size={12} aria-hidden />
          {running ? t("bt.opt.running", { n: count }) : t("bt.opt.run", { n: count })}
        </button>
        <p className="lab-dim">{t("bt.opt.note")}</p>
      </div>
    </section>
  );
}

/** The most columns or rows the preview draws; more are thinned to their ends and middle. */
const PREVIEW_MAX = 12;
const thinTo = (vs: readonly number[]) =>
  vs.length <= PREVIEW_MAX
    ? [...vs]
    : Array.from(
        { length: PREVIEW_MAX },
        (_, i) => vs[Math.round((i / (PREVIEW_MAX - 1)) * (vs.length - 1))] as number,
      );

/**
 * Before a sweep: the grid it will fill, its values along the edges and the
 * trader's own settings outlined, under a card that says what will run.
 * While it runs, the cells pulse.
 */
function SweepPreview({
  strategy,
  xs,
  ys,
  xSpec,
  ySpec,
  xName,
  yName,
  yours,
  count,
  canGo,
  running,
  onGo,
}: {
  strategy: LabStrategy;
  xs: readonly number[];
  ys: readonly number[];
  xSpec?: ParamSpec;
  ySpec?: ParamSpec;
  xName: string;
  yName?: string;
  yours: (x: number, y?: number) => boolean;
  count: number;
  canGo: boolean;
  running: boolean;
  onGo: () => void;
}) {
  const cols = thinTo(xs);
  const rows: (number | undefined)[] = ys.length ? thinTo(ys) : [undefined];
  const where = `${allMarkets(strategy).join(", ")} · ${strategy.interval} · ${t(`bt.period.${strategy.period}`)}`;
  return (
    <div className={`lab-opt-preview${running ? " running" : ""}`}>
      <div
        className="lab-ghost"
        style={{ gridTemplateColumns: `auto repeat(${cols.length}, minmax(0, 1fr))` }}
        aria-hidden
      >
        <span className="lab-ghost-corner">{yName ? `${yName} ↓` : ""}</span>
        {cols.map((v) => (
          <span key={`h${v}`} className="lab-ghost-head">
            {shown(xSpec, v)}
          </span>
        ))}
        {rows.map((yv, r) => [
          <span key={`r${String(yv)}`} className="lab-ghost-side">
            {yv === undefined ? "" : shown(ySpec, yv)}
          </span>,
          ...cols.map((xv, c) => (
            <span
              key={`${xv}:${String(yv)}`}
              className={`lab-ghost-cell${yours(xv, yv) ? " yours" : ""}`}
              style={{ animationDelay: `${((r * cols.length + c) % 9) * 0.12}s` }}
            >
              {yours(xv, yv) ? t("bt.opt.yours") : ""}
            </span>
          )),
        ])}
        <span className="lab-ghost-x">{xName} →</span>
      </div>
      <div className="lab-opt-card">
        <LuSlidersHorizontal size={20} aria-hidden />
        <b>
          {running
            ? t("bt.opt.running", { n: count })
            : yName
              ? t("bt.opt.previewTwo", { n: count, x: xName, y: yName })
              : t("bt.opt.previewOne", { n: count, x: xName })}
        </b>
        <p>
          {strategy.holdOutDays > 0
            ? t("bt.opt.previewBody", { name: strategy.name, where, days: strategy.holdOutDays })
            : t("bt.opt.previewBodyAll", { name: strategy.name, where })}
        </p>
        {!running && (
          <button type="button" className="lab-btn primary" disabled={!canGo} onClick={onGo}>
            <LuPlay size={12} aria-hidden />
            {t("bt.opt.run", { n: count })}
          </button>
        )}
        {!running && !canGo && <span className="lab-dim">{t("bt.opt.fixFirst")}</span>}
      </div>
    </div>
  );
}

/** Plateau and spike as two small grids: how a finished sweep is read. */
const PLATEAU = [
  [1, 2, 2, 1, 0],
  [2, 4, 4, 3, 1],
  [2, 4, 5, 4, 2],
  [1, 3, 4, 3, 1],
  [0, 1, 2, 1, 0],
];
const SPIKE = [
  [0, -1, 0, 1, -1],
  [-1, 0, 1, -1, 0],
  [0, 1, 5, 0, -1],
  [1, -1, 0, -1, 0],
  [-1, 0, -1, 0, 1],
];

function MiniGrid({ cells }: { cells: number[][] }) {
  return (
    <span className="lab-mini" aria-hidden>
      {cells.flatMap((row, r) =>
        row.map((v, c) => (
          <i
            // biome-ignore lint/suspicious/noArrayIndexKey: a fixed picture
            key={`${r}:${c}`}
            style={{ background: heat(v / 5, 1) }}
          />
        )),
      )}
    </span>
  );
}

function LookFor({ hasOut }: { hasOut: boolean }) {
  return (
    <div className="lab-panel lab-opt-look">
      <div className="lab-ph">
        <h2>{t("bt.opt.look")}</h2>
      </div>
      <div className="lab-look-row">
        <MiniGrid cells={PLATEAU} />
        <div>
          <b>
            <LuCheck size={13} aria-hidden className="up" /> {t("bt.opt.lookPlateau")}
          </b>
          <p>{t("bt.opt.plateauBody")}</p>
        </div>
      </div>
      <div className="lab-look-row">
        <MiniGrid cells={SPIKE} />
        <div>
          <b>
            <LuTriangleAlert size={13} aria-hidden className="lab-warn" /> {t("bt.opt.lookSpike")}
          </b>
          <p>{t("bt.opt.spikeBody")}</p>
        </div>
      </div>
      <div className="lab-look-steps">
        <span className="lab-label">{t("bt.opt.then")}</span>
        <ol>
          <li>{hasOut ? t("bt.opt.step1") : t("bt.opt.step1All")}</li>
          <li>{t("bt.opt.step2")}</li>
          <li>{t("bt.opt.step3")}</li>
        </ol>
      </div>
    </div>
  );
}

function Heatmap({
  g,
  cells,
  lens,
  hasOut,
  xSpec,
  ySpec,
  yLabel,
  isYours,
  top,
  picked,
  onPick,
}: {
  g: Grid;
  cells: readonly Cell[];
  lens: Lens;
  hasOut: boolean;
  xSpec?: ParamSpec;
  ySpec?: ParamSpec;
  yLabel?: string;
  isYours: (c: Cell) => boolean;
  top?: Cell;
  picked?: Cell;
  onPick: (c: Cell) => void;
}) {
  const value = (c: Cell) => cellValue(c, lens, hasOut);
  const small = (c: Cell) =>
    hasOut ? cellValue(c, lens === "out" ? "in" : "out", true) : undefined;
  const vals = cells.map(value).filter((v): v is number => v !== undefined);
  const max = Math.max(0.0001, ...vals.map(Math.abs));
  const ins = cells
    .map((c) => cellValue(c, "in", hasOut))
    .filter((v): v is number => v !== undefined);
  const insUp = ins.filter((v) => v > 0).length;
  const heldUp = cells.filter(
    (c) => (cellValue(c, "in", true) ?? 0) > 0 && (c.summary?.retOut ?? 0) > 0,
  ).length;
  const ran = cells.filter((c) => c.summary).length;

  return (
    <>
      <div className="lab-heat-wrap">
        <table className="lab-heat">
          <thead>
            <tr>
              <th>{yLabel ? `${yLabel} ↓` : ""}</th>
              {g.xs.map((v) => (
                <th key={v}>{shown(xSpec, v)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {g.ys.map((yv) => (
              <tr key={String(yv)}>
                <th>{yv === undefined ? "" : shown(ySpec, yv)}</th>
                {g.xs.map((xv) => {
                  const c = g.at(xv, yv);
                  if (!c) return <td key={xv} />;
                  const v = value(c);
                  const yours = isYours(c);
                  const tag = yours
                    ? t("bt.opt.yours")
                    : c === top
                      ? t("bt.opt.topTuned")
                      : c === picked
                        ? t("bt.opt.picked")
                        : undefined;
                  const sm = small(c);
                  return (
                    <td key={xv}>
                      <button
                        type="button"
                        className={`lab-cell${yours ? " current" : ""}${c === picked && !yours ? " picked" : ""}`}
                        style={v === undefined ? undefined : { background: heat(v, max) }}
                        title={c.error ?? undefined}
                        disabled={!c.summary}
                        aria-pressed={c === picked}
                        onClick={() => onPick(c)}
                      >
                        {tag && <em className="lab-cell-tag">{tag}</em>}
                        {c.summary && v !== undefined ? (
                          <>
                            <b>{pct(v)}</b>
                            <small>
                              {sm !== undefined ? `${pct(sm, 0)} · ` : ""}
                              {c.summary.trades}t
                            </small>
                          </>
                        ) : (
                          <small>–</small>
                        )}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="lab-heat-legend">
        <span className="lab-dim">
          {hasOut ? t(lens === "out" ? "bt.opt.heldOut" : "bt.opt.tunedOn") : t("bt.opt.return")}
        </span>
        <span className="lab-dim">{pct(-max, 0)}</span>
        <i className="lab-ramp" />
        <span className="lab-dim">{pct(max, 0)}</span>
        <span className="lab-grow" />
        <span className="lab-dim">
          {hasOut
            ? t("bt.opt.legend", {
                big: t(lens === "out" ? "bt.opt.heldOut" : "bt.opt.tunedOn").toLowerCase(),
                small: t(lens === "out" ? "bt.opt.tunedOn" : "bt.opt.heldOut").toLowerCase(),
              })
            : t("bt.opt.legendAll")}
        </span>
      </div>
      <div className="lab-insight">
        <LuLightbulb size={14} aria-hidden />
        <p>
          {!hasOut
            ? t("bt.opt.allWhole", { n: insUp, total: ran })
            : insUp === ran && ran > 0
              ? t("bt.opt.allIn", {
                  min: pct(Math.min(...ins)),
                  max: pct(Math.max(...ins)),
                })
              : t("bt.opt.someIn", { n: insUp, total: ran })}{" "}
          {hasOut && <b>{t("bt.opt.heldSplit", { n: heldUp })}</b>}
        </p>
      </div>
    </>
  );
}

function PickPanel({
  cells,
  g,
  cell,
  isYours,
  hasOut,
  label,
}: {
  cells: readonly Cell[];
  g: Grid;
  cell?: Cell;
  isYours: boolean;
  hasOut: boolean;
  label: string;
}) {
  const ran = cells.filter((c) => c.summary);
  const lens: Lens = hasOut ? "out" : "in";
  const main = (c: Cell) => cellValue(c, lens, hasOut);
  const values = ran.map(main).filter((v): v is number => v !== undefined);
  const bins = useMemo(() => histogram(values, 16), [values]);
  const peak = Math.max(1, ...bins.map((b) => b.n));
  const up = values.filter((v) => v > 0).length;
  if (!cell) return null;
  const mine = main(cell);
  const around = neighbours(g, cell)
    .map(main)
    .filter((v): v is number => v !== undefined);
  const lo = Math.min(...around);
  const hi = Math.max(...around);
  // Less than a twentieth of a point apart: the settings barely move the result.
  const FLAT = 0.0005;
  const spread = values.length ? Math.max(...values) - Math.min(...values) : 0;
  const flat = spread < FLAT;
  // Enough decimals on the axis that its two ends differ.
  const dp = spread < 0.02 ? 2 : spread < 0.2 ? 1 : 0;
  const first = bins[0]?.from ?? 0;
  const span = Math.max(1e-9, (bins.at(-1)?.to ?? 1) - first);
  const markAt = mine === undefined ? undefined : ((mine - first) / span) * 100;
  const tile = (title: string, l: Lens, out: boolean) => {
    const v = cellValue(cell, l, hasOut);
    const place = placeOf(cells, cell, (c) => cellValue(c, l, hasOut));
    return (
      <div className="lab-tile">
        <span>{title}</span>
        <b className={out ? "lab-info" : undefined}>
          {place ? t("bt.opt.place", { n: place }) : "–"}
        </b>
        <small>{v !== undefined ? t("bt.opt.placeOf", { n: ran.length, ret: pct(v) }) : ""}</small>
      </div>
    );
  };
  return (
    <div className="lab-panel">
      <div className="lab-ph">
        <h2>
          {isYours ? t("bt.opt.yourPick", { s: label }) : t("bt.opt.pickedHead", { s: label })}
        </h2>
        <Help title={t("bt.opt.pickTitle")} text={t("bt.help.pick")} />
        <span className="lab-ph-r lab-dim">{t("bt.opt.against", { n: ran.length - 1 })}</span>
      </div>
      {!cell.summary ? (
        <p className="lab-read-line lab-warn">{t("bt.opt.noRun", { error: cell.error ?? "–" })}</p>
      ) : (
        <>
          <div className={`lab-tiles ${hasOut ? "two" : ""} lab-pad`}>
            {tile(hasOut ? t("bt.opt.tunedOn") : t("bt.opt.return"), "in", false)}
            {hasOut && tile(t("bt.opt.heldOut"), "out", true)}
          </div>
          {around.length > 0 && (
            <p className="lab-read-line">
              {hi - lo < FLAT
                ? t("bt.opt.flatAround", { n: around.length, v: pct((lo + hi) / 2, 2) })
                : lo > 0
                  ? t("bt.opt.plateau", { n: around.length, min: pct(lo), max: pct(hi) })
                  : t("bt.opt.spike", { n: around.length, min: pct(lo), max: pct(hi) })}
            </p>
          )}
          <div className="lab-pad">
            <span className="lab-dim">
              {hasOut
                ? t("bt.opt.histHeld", { n: up, total: values.length })
                : t("bt.opt.histAll", { n: up, total: values.length })}
            </span>
            {flat ? (
              <p className="lab-vhist-flat">
                {t("bt.opt.histFlat", { total: values.length, v: pct(values[0] ?? 0, 2) })}
              </p>
            ) : (
              <>
                <div className="lab-vhist">
                  {bins.map((b) => (
                    <i
                      key={b.from}
                      className={b.to <= 0 ? "dn" : b.from >= 0 ? "up" : "mid"}
                      style={{ height: `${Math.max(b.n ? 4 : 1, (b.n / peak) * 100)}%` }}
                      title={`${pct(b.from, dp + 1)} – ${pct(b.to, dp + 1)}: ${b.n}`}
                    />
                  ))}
                  {markAt !== undefined && (
                    <span
                      className={`lab-vhist-mark${markAt > 70 ? " left" : ""}`}
                      style={{ left: `${Math.min(100, Math.max(0, markAt)).toFixed(1)}%` }}
                    >
                      <em>{isYours ? t("bt.opt.yours") : t("bt.opt.picked")}</em>
                    </span>
                  )}
                </div>
                <div className="lab-vhist-axis lab-dim">
                  <span>{pct(first, dp)}</span>
                  <span>{pct(bins.at(-1)?.to ?? 0, dp)}</span>
                </div>
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Whether the sweep found something real: do the cells that did well on the
 * tuned-on days also do well held out (rank correlation), and is the best
 * cell better than the best of that many tries would be by luck (the
 * deflated Sharpe ratio)?
 */
function LuckPanel({ cells, hasOut }: { cells: readonly Cell[]; hasOut: boolean }) {
  const luck = useMemo(() => luckOf(cells), [cells]);
  const carry = useMemo(() => {
    if (!hasOut) return undefined;
    const ran = cells.filter((c) => c.summary);
    return spearman(
      ran.map((c) => c.summary?.retIn ?? 0),
      ran.map((c) => c.summary?.retOut ?? 0),
    );
  }, [cells, hasOut]);
  if (!luck && carry === undefined) return null;
  const chance = luck ? 1 - luck.real : undefined;
  return (
    <div className="lab-panel lab-luck">
      <div className="lab-ph">
        <h2>{t("bt.opt.luck")}</h2>
        <Help title={t("bt.opt.luck")} text={t("bt.help.luck")} />
      </div>
      <div className="lab-tiles two lab-pad">
        {carry !== undefined && (
          <div className="lab-tile">
            <span>{t("bt.opt.carry")}</span>
            <b className={carry >= 0.3 ? "up" : carry < 0 ? "dn" : undefined}>
              {`${carry >= 0 ? "+" : "−"}${Math.abs(carry).toFixed(2)}`}
            </b>
            <small>
              {carry >= 0.3
                ? t("bt.opt.carryYes")
                : carry > 0
                  ? t("bt.opt.carryWeak")
                  : t("bt.opt.carryNo")}
            </small>
          </div>
        )}
        {luck && chance !== undefined && (
          <div className="lab-tile">
            <span>{t("bt.opt.luckChance")}</span>
            <b className={chance <= 0.05 ? "up" : chance >= 0.5 ? "dn" : undefined}>
              {`${Math.round(chance * 100)}%`}
            </b>
            <small>
              {t("bt.opt.luckHint", {
                n: luck.tries,
                sr: luck.sharpe.toFixed(2),
                ex: luck.expected.toFixed(2),
              })}
            </small>
          </div>
        )}
      </div>
    </div>
  );
}

function BestPanel({
  ranked,
  hasOut,
  picked,
  yours,
  label,
  onPick,
  onUse,
  isYours,
}: {
  ranked: Cell[];
  hasOut: boolean;
  picked?: Cell;
  yours?: Cell;
  label: (c: Cell) => string;
  onPick: (c: Cell) => void;
  onUse: (c: Cell) => void;
  isYours: (c: Cell) => boolean;
}) {
  const top = ranked[0];
  const chased =
    hasOut &&
    top?.summary &&
    yours?.summary &&
    top !== yours &&
    top.summary.retOut < yours.summary.retOut;
  return (
    <div className="lab-panel lab-best">
      <div className="lab-ph">
        <h2>{hasOut ? t("bt.opt.best") : t("bt.opt.bestAll")}</h2>
        <Help title={t("bt.opt.best")} text={t("bt.help.best")} />
        {hasOut && <span className="lab-ph-r lab-dim">{t("bt.opt.bestHint")}</span>}
      </div>
      <div className="lab-table-wrap">
        <table className="lab-table">
          <thead>
            <tr>
              <th className="l">{t("bt.opt.settings")}</th>
              <th>{hasOut ? t("bt.opt.tunedOn") : t("bt.opt.return")}</th>
              {hasOut && <th>{t("bt.opt.heldOut")}</th>}
              <th>{t("bt.v.trades")}</th>
            </tr>
          </thead>
          <tbody>
            {ranked.slice(0, 8).map((c) => (
              <tr
                key={`${c.x}:${String(c.y)}`}
                tabIndex={0}
                className={c === picked ? "sel" : undefined}
                onClick={() => onPick(c)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onPick(c);
                  }
                }}
              >
                <td className="l">
                  {label(c)}
                  {isYours(c) && <span className="lab-dim"> · {t("bt.opt.yours")}</span>}
                </td>
                <td className={tone(cellValue(c, "in", hasOut) ?? 0)}>
                  {pct(cellValue(c, "in", hasOut) ?? 0)}
                </td>
                {hasOut && (
                  <td className={tone(c.summary?.retOut ?? 0)}>{pct(c.summary?.retOut ?? 0)}</td>
                )}
                <td>{c.summary?.trades ?? "–"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {chased && top?.summary && (
        <p className="lab-read-line">
          {t("bt.opt.chased", { s: label(top), ret: pct(top.summary.retOut) })}
        </p>
      )}
      {hasOut && top?.summary && top.summary.retOut < 0 && (
        <p className="lab-read-line lab-warn">{t("bt.opt.bestFailed")}</p>
      )}
      <div className="lab-best-foot">
        {picked && (
          <button
            type="button"
            className="lab-btn"
            disabled={!picked.summary || isYours(picked)}
            onClick={() => onUse(picked)}
          >
            {isYours(picked) ? t("bt.opt.inUse") : t("bt.opt.use", { s: label(picked) })}
          </button>
        )}
      </div>
    </div>
  );
}
