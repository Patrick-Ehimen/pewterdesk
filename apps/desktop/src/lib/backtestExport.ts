import type { RunResult } from "@pewterdesk/core";
import { type SharePalette, t } from "@pewterdesk/ui";
import { type LabStrategy, monthly, partStats, stats } from "./backtestLab";

/**
 * A backtest's report, to take elsewhere: as text (copied, for notes or a
 * chat) and as an image card (saved to Downloads by Rust, or copied). Plain
 * figures from the run; nothing here reads or sends anything.
 */

const pct = (v: number, dp = 1) => `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(dp)}%`;
const usd = (v: number) =>
  `${v >= 0 ? "+" : "−"}$${Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
const day = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

export interface ReportFigures {
  name: string;
  where: string;
  period: string;
  ret: number;
  buyHold: number;
  net: number;
  maxDrawdown: number;
  profitFactor?: number;
  winRate: number;
  trades: number;
  heldOut?: number;
  costs: number;
  equity: number[];
  hold: number[];
  months: { at: number; ret: number }[];
}

/** What the report card and the text say, from a run. */
export function figuresOf(strategy: LabStrategy, run: RunResult, market: string): ReportFigures {
  const s = stats(run);
  const out = run.holdOutFrom < run.equity.length ? partStats(run, true) : undefined;
  return {
    name: strategy.name,
    where: `${market} · ${strategy.interval} · ${strategy.venue}`,
    period: `${day(run.bars[0]?.time ?? 0)} – ${day(run.bars.at(-1)?.time ?? 0)}`,
    ret: s.ret,
    buyHold: s.buyHold,
    net: s.net,
    maxDrawdown: s.maxDrawdown,
    profitFactor: s.profitFactor,
    winRate: s.winRate,
    trades: s.trades,
    heldOut: out?.ret,
    costs: s.fees + s.funding + s.slippage,
    equity: run.equity,
    hold: run.buyHold,
    months: monthly(run).slice(-12),
  };
}

/** The report as text: a heading, the figures, and the last months. */
export function reportText(f: ReportFigures): string {
  const lines = [
    `${f.name} — ${t("bt.export.backtest")}`,
    `${f.where} · ${f.period}`,
    "",
    `${t("bt.v.return")}: ${pct(f.ret)} (${t("bt.v.holding").toLowerCase()} ${pct(f.buyHold)})`,
    `${t("bt.v.net")}: ${usd(f.net)}`,
    `${t("bt.v.maxDd")}: ${pct(f.maxDrawdown)}`,
    `${t("bt.v.pf")}: ${f.profitFactor === undefined ? "–" : f.profitFactor.toFixed(2)}`,
    `${t("bt.v.winRate")}: ${Math.round(f.winRate * 100)}% · ${t("bt.v.trades")}: ${f.trades}`,
    ...(f.heldOut === undefined ? [] : [`${t("bt.export.heldOut")}: ${pct(f.heldOut)}`]),
    `${t("bt.export.costs")}: ${usd(-f.costs)}`,
  ];
  if (f.months.length) {
    lines.push("", t("bt.export.months"));
    lines.push(
      f.months
        .map(
          (m) =>
            `${new Date(m.at).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" })} ${pct(m.ret)}`,
        )
        .join(" · "),
    );
  }
  lines.push("", t("bt.export.footer"));
  return lines.join("\n");
}

export const REPORT_CARD_WIDTH = 960;
const HEIGHT = 540;

/**
 * Draws the report card: the name and where it ran, the return against
 * holding, six figures, the equity line against buy & hold, and the last
 * months. Returns its height in card pixels.
 */
export function drawReportCard(
  canvas: HTMLCanvasElement,
  f: ReportFigures,
  p: SharePalette,
  brand: HTMLImageElement | undefined,
  scale: number,
): number {
  const w = REPORT_CARD_WIDTH;
  const h = HEIGHT;
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return h;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  const font = (size: number, weight = 400, mono = false) =>
    `${weight} ${size}px ${mono ? "ui-monospace, SFMono-Regular, Menlo, monospace" : p.font}`;
  const tone = (v: number) => (v > 0 ? p.buy : v < 0 ? p.sell : p.text);

  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, w, h);
  // A faint brass glow at the top right.
  const glow = ctx.createRadialGradient(w, 0, 0, w, 0, 420);
  glow.addColorStop(0, p.brass);
  glow.addColorStop(1, p.bg);
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;

  const pad = 40;
  // Heading.
  if (brand) {
    const bh = 22;
    const bw = (brand.width / brand.height) * bh;
    ctx.drawImage(brand, w - pad - bw, pad - 4, bw, bh);
  }
  ctx.fillStyle = p.dim;
  ctx.font = font(13, 500);
  ctx.fillText(t("bt.export.backtest").toUpperCase(), pad, pad + 10);
  ctx.fillStyle = p.text;
  ctx.font = font(26, 600);
  ctx.fillText(f.name, pad, pad + 44, w - pad * 2 - 160);
  ctx.fillStyle = p.pewter;
  ctx.font = font(14);
  ctx.fillText(`${f.where} · ${f.period}`, pad, pad + 68);

  // The return, against holding.
  ctx.fillStyle = tone(f.ret);
  ctx.font = font(54, 600, true);
  ctx.fillText(pct(f.ret), pad, pad + 136);
  ctx.fillStyle = p.pewter;
  ctx.font = font(15);
  ctx.fillText(`${t("bt.v.holding").toLowerCase()} ${pct(f.buyHold)}`, pad, pad + 162);

  // Six figures, two rows of three.
  const cells: [string, string, string][] = [
    [t("bt.v.net"), usd(f.net), tone(f.net)],
    [t("bt.v.maxDd"), pct(f.maxDrawdown), p.text],
    [t("bt.v.pf"), f.profitFactor === undefined ? "–" : f.profitFactor.toFixed(2), p.text],
    [t("bt.v.winRate"), `${Math.round(f.winRate * 100)}%`, p.text],
    [t("bt.v.trades"), String(f.trades), p.text],
    f.heldOut === undefined
      ? [t("bt.export.costs"), usd(-f.costs), p.text]
      : [t("bt.export.heldOut"), pct(f.heldOut), tone(f.heldOut)],
  ];
  const gx = pad;
  const gy = pad + 196;
  const cw = 130;
  cells.forEach(([label, value, color], i) => {
    const x = gx + (i % 3) * cw;
    const y = gy + Math.floor(i / 3) * 62;
    ctx.fillStyle = p.dim;
    ctx.font = font(11, 500);
    ctx.fillText(label.toUpperCase(), x, y, cw - 10);
    ctx.fillStyle = color;
    ctx.font = font(20, 500, true);
    ctx.fillText(value, x, y + 26, cw - 10);
  });

  // The equity line against buy & hold.
  const cx = pad + 3 * cw + 20;
  const cy = pad + 96;
  const cwid = w - cx - pad;
  const chh = 220;
  ctx.fillStyle = p.raised;
  roundRect(ctx, cx, cy, cwid, chh, 10);
  ctx.fill();
  const series = [f.equity, f.hold];
  const all = series.flat().filter(Number.isFinite);
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const plot = (vs: number[], color: string, width: number, dash: number[]) => {
    if (vs.length < 2) return;
    ctx.beginPath();
    vs.forEach((v, i) => {
      const x = cx + 14 + (i / (vs.length - 1)) * (cwid - 28);
      const y = cy + chh - 16 - ((v - lo) / (hi - lo || 1)) * (chh - 32);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.setLineDash(dash);
    ctx.stroke();
    ctx.setLineDash([]);
  };
  plot(thin(f.hold), p.dim, 1.25, [4, 4]);
  plot(thin(f.equity), p.brass, 2.25, []);

  // The last months.
  if (f.months.length) {
    const my = h - pad - 70;
    ctx.fillStyle = p.dim;
    ctx.font = font(11, 500);
    ctx.fillText(t("bt.export.months").toUpperCase(), pad, my);
    const mw = (w - pad * 2 - (f.months.length - 1) * 4) / f.months.length;
    const max = Math.max(0.0001, ...f.months.map((m) => Math.abs(m.ret)));
    f.months.forEach((m, i) => {
      const x = pad + i * (mw + 4);
      const k = Math.min(1, Math.abs(m.ret) / max);
      ctx.fillStyle = p.raised;
      roundRect(ctx, x, my + 10, mw, 40, 5);
      ctx.fill();
      ctx.globalAlpha = 0.18 + k * 0.6;
      ctx.fillStyle = m.ret >= 0 ? p.buy : p.sell;
      roundRect(ctx, x, my + 10, mw, 40, 5);
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.fillStyle = p.text;
      ctx.font = font(11, 500, true);
      ctx.textAlign = "center";
      ctx.fillText(pct(m.ret), x + mw / 2, my + 29, mw - 4);
      ctx.fillStyle = p.pewter;
      ctx.font = font(10);
      ctx.fillText(
        new Date(m.at).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }),
        x + mw / 2,
        my + 44,
      );
      ctx.textAlign = "left";
    });
  }
  ctx.fillStyle = p.dim;
  ctx.font = font(11);
  ctx.fillText(t("bt.export.footer"), pad, h - 16);
  return h;
}

function thin(vs: number[], max = 300): number[] {
  if (vs.length <= max) return vs;
  return Array.from(
    { length: max },
    (_, i) => vs[Math.round((i / (max - 1)) * (vs.length - 1))] as number,
  );
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
