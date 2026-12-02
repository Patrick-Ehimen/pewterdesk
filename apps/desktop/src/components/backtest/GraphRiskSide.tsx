import type { RunResult } from "@pewterdesk/core";
import { t } from "@pewterdesk/ui";
import { type GraphRisk, streakCost } from "../../lib/graphRisk";
import { longestLosing } from "../../lib/rules";
import { optionName } from "../../lib/strategyGraph";
import { money } from "./parts";

/** How the stop reads beside its line: "Stop · 2× ATR", "Stop · 3%". */
function stopName(r: GraphRisk): string {
  const s = r.stop;
  if (!s) return t("bt.shape.stop");
  if (s.type === "atr") return t("bt.shape.stopAt", { x: `${s.value}× ATR` });
  if (s.type === "pctOfPrice") return t("bt.shape.stopAt", { x: `${s.value}%` });
  return t("bt.shape.stopAt", { x: optionName(s.type).toLowerCase() });
}

/**
 * Labels down the right edge at their lines, pushed apart where they'd
 * touch: the first pass from the top, then back up from the bottom.
 */
function spread<T extends { y: number }>(items: T[], gap: number, top: number, bottom: number) {
  const out = [...items].sort((a, b) => a.y - b.y).map((x) => ({ ...x }));
  for (let i = 0; i < out.length; i++) {
    const prev = out[i - 1];
    const cur = out[i];
    if (cur) cur.y = Math.max(cur.y, prev ? prev.y + gap : top);
  }
  for (let i = out.length - 1; i >= 0; i--) {
    const next = out[i + 1];
    const cur = out[i];
    if (cur) cur.y = Math.min(cur.y, next ? next.y - gap : bottom);
  }
  return out;
}

/** One trade drawn from the settings: the entry, the stop, the targets and the trail. */
function TradeShape({ r }: { r: GraphRisk }) {
  const W = 480;
  const H = 300;
  const takes = r.takes;
  const finalR = r.target?.type === "rMultiple" ? r.target.value : undefined;
  const topR = Math.max(
    2.5,
    ...takes.map((x) => x.atR + 0.6),
    (r.trail?.fromR ?? 0) + 1.5,
    (finalR ?? 0) + 0.4,
  );
  const y = (v: number) => 24 + ((topR - v) / (topR + 1.5)) * (H - 48);
  const x0 = 70;
  const x1 = 330;
  const lx = x1 + 10;
  // A path that dips, climbs through the targets, and gives some back.
  const peak = Math.max(1.6, ...takes.map((x) => x.atR + 0.4));
  const pts: [number, number][] = [
    [x0, 0],
    [x0 + 30, -0.4],
    [x0 + 80, 0.4],
    [x0 + 115, 1.2],
    [x0 + 140, 0.85],
    [x0 + 185, peak * 0.85],
    [x0 + 220, peak],
    [x0 + 245, peak * 0.85],
    [x1, peak * 0.7],
  ];
  const trailFrom = r.trail?.fromR;
  const trailY = peak - 0.65;
  const labels = spread(
    [
      { key: "stop", y: y(-1), text: stopName(r), cls: "dn" },
      { key: "entry", y: y(0), text: t("bt.shape.entry"), cls: "" },
      ...takes.map((x) => ({
        key: `t${x.atR}`,
        y: y(x.atR),
        text: t("bt.shape.take", { r: x.atR, pct: Math.round(x.close * 100) }),
        cls: "up",
      })),
      ...(finalR !== undefined && !takes.some((x) => x.atR === finalR)
        ? [{ key: "target", y: y(finalR), text: t("bt.gr.shapeTarget", { r: finalR }), cls: "up" }]
        : []),
      ...(r.trail && trailFrom !== undefined
        ? [
            {
              key: "trail",
              y: y(trailY),
              text: t("bt.shape.trail", { x: r.trail.atr }),
              cls: "brass",
            },
          ]
        : []),
    ],
    17,
    14,
    H - 6,
  );
  return (
    <svg className="lab-shape" viewBox={`0 0 ${W} ${H}`} aria-hidden="true">
      <rect className="lab-shape-win" x={x0} y={y(topR)} width={x1 - x0} height={y(0) - y(topR)} />
      <rect className="lab-shape-loss" x={x0} y={y(0)} width={x1 - x0} height={y(-1) - y(0)} />
      <line className="lab-shape-stop" x1={10} x2={x1} y1={y(-1)} y2={y(-1)} />
      <line className="lab-shape-entry" x1={10} x2={x1} y1={y(0)} y2={y(0)} />
      {[...takes.map((x) => x.atR), ...(finalR !== undefined ? [finalR] : [])].map((v) => (
        <line key={v} className="lab-shape-target" x1={10} x2={x1} y1={y(v)} y2={y(v)} />
      ))}
      {r.trail && trailFrom !== undefined && (
        <path
          className="lab-shape-trail"
          d={`M${x0 + 150},${y(Math.max(0.3, Math.min(trailFrom, peak) - 1))} L${x0 + 185},${y(trailY)} L${x1},${y(trailY)}`}
        />
      )}
      {r.breakeven && (
        <text className="lab-shape-note" x={x1 - 4} y={y(0) + 16} textAnchor="end">
          {t("bt.shape.toEntry", { r: r.breakeven.at })}
        </text>
      )}
      <polyline
        className="lab-shape-path"
        points={pts.map(([px, v]) => `${px},${y(v)}`).join(" ")}
      />
      {takes.map((x) => {
        // Where the path first reaches the target: between two points, in proportion.
        const i = pts.findIndex(([, v]) => v >= x.atR);
        const b = pts[i];
        const a = pts[i - 1];
        if (!b) return null;
        const px =
          a && b[1] !== a[1] ? a[0] + ((x.atR - a[1]) / (b[1] - a[1])) * (b[0] - a[0]) : b[0];
        return <circle key={x.atR} className="lab-shape-dot" cx={px} cy={y(x.atR)} r={4} />;
      })}
      <circle className="lab-shape-start" cx={x0} cy={y(0)} r={4} />
      {labels.map((l) => (
        <text key={l.key} className={`lab-shape-t ${l.cls}`} x={lx} y={l.y + 4}>
          {l.text}
        </text>
      ))}
    </svg>
  );
}

/** Beside the risk settings: one trade's shape, what it comes to in money, and runs of losses. */
export function GraphRiskSide({
  risk: r,
  capital,
  share,
  notional,
  fee,
  maxDrawdown,
  run,
  where,
}: {
  risk: GraphRisk;
  capital: number;
  /** The share of equity a trade loses at its stop; 0 where it isn't known. */
  share: number;
  notional?: number;
  /** Taker fee, a fraction. */
  fee: number;
  maxDrawdown?: number;
  /** The strategy's last run, for its longest losing streak. */
  run?: RunResult;
  where?: string;
}) {
  const atRisk = capital * share;
  const banked = r.takes.map((x) => x.close * x.atR * atRisk);
  const be = r.breakeven?.at;
  const firstTake = r.takes[0]?.atR;
  const worstAfter = be !== undefined && (firstTake === undefined || be <= firstTake);
  const longest = run ? longestLosing(run.trades.map((x) => x.pnl)) : undefined;
  const streaks = [5, 10, 15, 20];
  const dd = maxDrawdown;
  const stoppedAt =
    dd !== undefined && share > 0 ? streaks.find((n) => streakCost(share, n) <= -dd) : undefined;
  const pctOf = (v: number) => `${(v * 100).toFixed(1)}%`;
  return (
    <>
      <section className="lab-panel">
        <div className="lab-ph">
          <h2>{t("bt.side.oneTrade")}</h2>
          {where && <span className="lab-ph-r lab-dim">{where}</span>}
        </div>
        <TradeShape r={r} />
      </section>
      <section className="lab-panel">
        <div className="lab-ph">
          <h2>{t("bt.side.onCapital", { capital: money(capital) })}</h2>
        </div>
        <div className="lab-kv">
          <span>{t("bt.side.lostAtStop")}</span>
          <b className="dn">{share > 0 ? money(-atRisk, true) : "–"}</b>
          {banked.length > 0 && (
            <>
              <span>
                {t("bt.side.bankedAt", { at: r.takes.map((x) => `${x.atR}R`).join(" & ") })}
              </span>
              <b className="up">
                {share > 0 ? banked.map((v) => money(v, true)).join(" · ") : "–"}
              </b>
            </>
          )}
          {worstAfter && (
            <>
              <span>{t("bt.side.worstAfter", { r: be })}</span>
              <b>{t("bt.side.zeroAtEntry")}</b>
            </>
          )}
          <span>{t("bt.side.fees")}</span>
          <b className="lab-mut">{notional ? money(-notional * fee * 2, true, 2) : "–"}</b>
        </div>
      </section>
      <section className="lab-panel">
        <div className="lab-ph">
          <h2>{t("bt.side.streaks", { pct: share > 0 ? pctOf(share) : "–" })}</h2>
          <span className="lab-ph-r lab-dim">{t("bt.side.streaksHint")}</span>
        </div>
        <div className="lab-streaks">
          {streaks.map((n) => {
            const v = streakCost(share, n);
            return (
              <div key={n} className={`lab-tile${dd !== undefined && v <= -dd ? " hit" : ""}`}>
                <span>{n === 5 ? t("bt.side.inARow", { n }) : n}</span>
                <b className={v < -0.1 ? "dn" : undefined}>{share > 0 ? pctOf(v) : "–"}</b>
              </div>
            );
          })}
        </div>
        {(stoppedAt !== undefined || longest !== undefined) && (
          <p className="lab-streak-note">
            {stoppedAt !== undefined && dd !== undefined
              ? t("bt.side.guardStops", { n: stoppedAt, pct: Math.round(dd * 100) })
              : null}{" "}
            {longest !== undefined ? t("bt.side.longest", { n: longest }) : null}
          </p>
        )}
      </section>
    </>
  );
}
