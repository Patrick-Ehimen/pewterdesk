import type { DateNavigationResult, Widget } from "openalgo-charts/widget";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { LuCalendarSearch, LuChevronsRight } from "react-icons/lu";
import { dateFormat, t as tr } from "../../i18n";
import { dayInput, localMoment, replayStartFor } from "../../lib/goToDate";
import type { ChartReplay } from "./ChartReplay";
import { usePopover } from "./ChartToolbar";

// Go to date, after TradingView's: a day (and a time, if it matters) typed on
// this machine's clock, and the chart goes there - loading the older candles
// it needs through the chart's own feed - or, in a bar replay, the replay
// starts again from it. "Now" goes back to the latest candles, leaving a
// replay. It moves the view and nothing else: it places nothing.

const day = (time: number) =>
  dateFormat({ year: "numeric", month: "short", day: "numeric" }).format(time * 1000);

/** What the panel says after a jump, or nothing once it's done. */
function noteFor(result: DateNavigationResult, asked: number) {
  switch (result.status) {
    case "placed":
    case "cancelled":
      return undefined;
    case "partial":
      // History stops after the date asked for: say where it starts.
      return result.from !== undefined && result.from > asked
        ? tr("chart.goToStarts", { date: day(result.from) })
        : undefined;
    case "no-data":
      return tr("chart.goToNoData");
    case "unsupported":
      return tr("chart.goToUnsupported");
    case "invalid":
      return tr("chart.goToInvalid");
    default:
      return tr("chart.goToFailed");
  }
}

export function GoToDate({
  widget,
  replay,
  compact,
  onMove,
  onLatest,
}: {
  widget: Widget | null;
  /** The chart's replay, when it offers one: a date can start it, and in one it moves it. */
  replay?: ChartReplay;
  compact?: boolean;
  /** Told before the view moves to a date, so it stops following the newest candle. */
  onMove?: () => void;
  /** Told once the view is back on the newest candle, so it follows them again. */
  onLatest?: () => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = usePopover(trigger);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; warn?: boolean }>();
  const first = useRef<HTMLInputElement>(null);
  const replaying = replay !== undefined && replay.mode !== "off";

  const dateRef = useRef(date);
  dateRef.current = date;
  // Opened, it starts from the day at the chart's right edge, and the day field has the cursor.
  useEffect(() => {
    if (!menu.open) return;
    setNote(undefined);
    if (!dateRef.current) {
      const shown = widget?.series.getData() ?? [];
      const range = widget?.chart.timeScale.visibleRange();
      const edge = range ? shown[Math.min(shown.length - 1, Math.floor(range.to))] : undefined;
      const at = (edge?.time ?? Date.now() / 1000) * 1000;
      setDate(dayInput(at));
    }
    requestAnimationFrame(() => first.current?.focus());
  }, [menu.open, widget]);

  const asked = localMoment(date, time);
  const now = Date.now() / 1000;
  const future = asked !== undefined && asked > now;
  const usable = asked !== undefined && !future && widget !== null && !busy;

  const done = () => {
    setBusy(false);
    menu.close();
  };

  /** Moves the view to the date: the live chart's, or the replay's start. */
  const go = async (startReplay: boolean) => {
    if (asked === undefined || !widget || widget.isDestroyed || future) return;
    setBusy(true);
    setNote(
      asked < (widget.series.getData()[0]?.time ?? 0)
        ? { text: tr("chart.goToLoading") }
        : undefined,
    );
    if (replay && (startReplay || replaying)) {
      const ran = await replay.jumpTo(replayStartFor(asked));
      if (ran) return done();
      setBusy(false);
      setNote({ text: tr("replay.noHistory"), warn: true });
      return;
    }
    try {
      onMove?.();
      const result = await widget.goTo({ from: asked });
      const text = noteFor(result, asked);
      if (!text) return done();
      setBusy(false);
      setNote({ text, warn: result.status !== "partial" });
    } catch {
      setBusy(false);
      setNote({ text: tr("chart.goToFailed"), warn: true });
    }
  };

  /** Back to the latest candles: out of a replay, and the view reset to them. */
  const latest = () => {
    if (!widget || widget.isDestroyed) return;
    const reset = () => {
      if (widget.isDestroyed) return;
      widget.chart.resetScale();
      onLatest?.();
    };
    if (replaying) {
      replay.exit();
      // The chart's own candles go back on as it ends: reset once they have.
      requestAnimationFrame(reset);
    } else reset();
    setBusy(false);
    menu.close();
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (usable) void go(false);
  };

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="pd-chart-tool pd-chart-icon"
        aria-label={tr("chart.goTo")}
        title={tr("chart.goTo")}
        aria-haspopup="dialog"
        aria-expanded={menu.open}
        disabled={!widget}
        onClick={() => menu.setOpen(!menu.open)}
      >
        <LuCalendarSearch size={compact ? 16 : 17} aria-hidden />
      </button>
      {menu.render(
        tr("chart.goTo"),
        <form className="pd-goto" onSubmit={submit}>
          <div className="pd-goto-fields">
            <label>
              {tr("chart.goToDate")}
              <input
                ref={first}
                type="date"
                className="pd-input"
                value={date}
                max={dayInput(Date.now())}
                required
                aria-invalid={future || undefined}
                onChange={(e) => {
                  setDate(e.target.value);
                  setNote(undefined);
                }}
              />
            </label>
            <label>
              {tr("chart.goToTime")}
              <input
                type="time"
                className="pd-input"
                value={time}
                onChange={(e) => {
                  setTime(e.target.value);
                  setNote(undefined);
                }}
              />
            </label>
          </div>
          {replaying && <p className="pd-goto-note">{tr("chart.goToReplayNote")}</p>}
          {future && (
            <p className="pd-goto-note" data-tone="warn">
              {tr("chart.goToFuture")}
            </p>
          )}
          {note && (
            <p className="pd-goto-note" data-tone={note.warn ? "warn" : undefined} role="status">
              {note.text}
            </p>
          )}
          <div className="pd-goto-actions">
            <button type="submit" className="pd-goto-go" disabled={!usable}>
              {tr("chart.goToGo")}
            </button>
            {replay && !replaying && (
              <button type="button" disabled={!usable} onClick={() => void go(true)}>
                {tr("chart.goToReplay")}
              </button>
            )}
          </div>
          <button type="button" className="pd-goto-now" onClick={latest}>
            <LuChevronsRight size={14} aria-hidden />
            {tr(replaying ? "chart.goToLive" : "chart.goToNow")}
          </button>
        </form>,
      )}
    </>
  );
}
