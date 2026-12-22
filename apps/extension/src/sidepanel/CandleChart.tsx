import type { Candle } from "@pewterdesk/core";
import { useEffect, useRef } from "react";
import { num, price } from "../lib/format";

// A small candle chart on a canvas: the side panel has no room (and the
// extension no need) for the app's full chart library. Colours are read from
// the theme's tokens when it paints, and it paints again when the theme changes.

const css = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

export function CandleChart({
  candles,
  units,
  height = 220,
  watermark,
  volume = false,
  axis: withAxis = true,
}: {
  candles: Candle[];
  units: number;
  height?: number;
  /**
   * The market's name, drawn large and faint behind the candles as
   * TradingView does, with a smaller line under it (the interval and venue).
   */
  watermark?: { title: string; sub?: string };
  /** Volume bars along the foot. */
  volume?: boolean;
  /** The price axis on the right; a small chart leaves it off. */
  axis?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  // As text, so a new object each render doesn't repaint.
  const markTitle = watermark?.title;
  const markSub = watermark?.sub;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const paint = () => {
      const ratio = window.devicePixelRatio || 1;
      const width = canvas.clientWidth;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.scale(ratio, ratio);
      ctx.clearRect(0, 0, width, height);
      if (candles.length === 0) return;

      const axis = withAxis ? 64 : 0;
      const plotW = width - axis;
      const bars = candles.slice(-Math.max(10, Math.floor(plotW / 6)));
      const highs = bars.map((c) => num(c.high) / units);
      const lows = bars.map((c) => num(c.low) / units);
      const hi = Math.max(...highs);
      const lo = Math.min(...lows);
      const pad = (hi - lo) * 0.08 || hi * 0.01 || 1;
      const top = hi + pad;
      const bottom = lo - pad;
      // With volume, the candles keep the top four fifths and the bars the rest.
      const priceH = volume ? height * 0.8 : height;
      const y = (v: number) => ((top - v) / (top - bottom)) * priceH;

      const step = plotW / bars.length;
      const body = Math.max(1, step * 0.65);

      const up = css("--pd-candle-up") || css("--pd-buy");
      const down = css("--pd-candle-down") || css("--pd-sell");
      const dim = css("--pd-pewter-dim");

      if (markTitle) {
        const cx = plotW / 2;
        const cy = priceH / 2;
        const size = Math.max(16, Math.min(40, plotW / Math.max(6, markTitle.length * 0.62)));
        ctx.save();
        ctx.globalAlpha = 0.09;
        ctx.fillStyle = css("--pd-text");
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.font = `600 ${size}px system-ui, -apple-system, sans-serif`;
        ctx.fillText(markTitle, cx, markSub ? cy - size * 0.35 : cy);
        if (markSub) {
          ctx.font = `500 ${Math.round(size * 0.4)}px system-ui, -apple-system, sans-serif`;
          ctx.fillText(markSub, cx, cy + size * 0.55);
        }
        ctx.restore();
      }

      if (volume) {
        const vols = bars.map((c) => num(c.volume));
        const vmax = Math.max(...vols) || 1;
        const room = height - priceH - 2;
        ctx.save();
        ctx.globalAlpha = 0.45;
        bars.forEach((c, i) => {
          const h = Math.max(1, ((vols[i] ?? 0) / vmax) * room);
          ctx.fillStyle = num(c.close) >= num(c.open) ? up : down;
          const w = Math.max(1, step * 0.65);
          ctx.fillRect(i * step + step / 2 - w / 2, height - h, w, h);
        });
        ctx.restore();
      }

      ctx.font = "10.5px ui-monospace, Menlo, monospace";
      ctx.textBaseline = "middle";
      for (let i = 0; i <= 4; i++) {
        const v = bottom + ((top - bottom) * i) / 4;
        // No grid lines: the price axis alone, as the trader asked.
        if (!withAxis) continue;
        const yy = Math.min(priceH - 6, Math.max(6, Math.round(y(v)) + 0.5));
        // Not under the last price's tag.
        const lastY = y(num(bars[bars.length - 1]?.close) / units);
        if (Math.abs(yy - lastY) < 16) continue;
        ctx.fillStyle = dim;
        ctx.fillText(price(v), plotW + 6, yy);
      }

      bars.forEach((c, i) => {
        const o = num(c.open) / units;
        const cl = num(c.close) / units;
        const x = i * step + step / 2;
        const color = cl >= o ? up : down;
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(Math.round(x) + 0.5, y(highs[i] ?? cl));
        ctx.lineTo(Math.round(x) + 0.5, y(lows[i] ?? cl));
        ctx.stroke();
        const yo = y(o);
        const yc = y(cl);
        ctx.fillRect(x - body / 2, Math.min(yo, yc), body, Math.max(1, Math.abs(yc - yo)));
      });

      // The last price, on the axis.
      if (!withAxis) return;
      const last = num(bars[bars.length - 1]?.close) / units;
      const ly = y(last);
      ctx.fillStyle = css("--pd-surface-raised");
      ctx.fillRect(plotW + 2, ly - 8, axis - 2, 16);
      ctx.fillStyle = css("--pd-text");
      ctx.fillText(price(last), plotW + 6, ly);
    };
    paint();
    const observer = new ResizeObserver(paint);
    observer.observe(canvas);
    // A new theme or market colours repaint at once, not on the next candle.
    const appearance = new MutationObserver(paint);
    appearance.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-market"],
    });
    return () => {
      observer.disconnect();
      appearance.disconnect();
    };
  }, [candles, units, height, markTitle, markSub, volume, withAxis]);

  return <canvas ref={ref} className="chart" style={{ height }} aria-hidden />;
}
