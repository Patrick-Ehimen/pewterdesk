import type { CandleInterval, Market } from "@pewterdesk/core";
import { useEffect, useRef, useState } from "react";
import { LuAudioLines } from "react-icons/lu";
import { dateFormat, t } from "../../i18n";
import {
  BIG_DAYS,
  BIG_SIZES,
  BOOK_INTERVALS,
  bookShownOn,
  type FlowTools,
  flowToolsOn,
  withBookOn,
} from "../../lib/flowTools";
import { isNewFeature, type NewFeature } from "../../lib/newFeatures";
import { NewTag } from "../common/NewTag";
import { Switch } from "../common/Switch";
import { usePopover } from "./ChartToolbar";
import { DELTA_STUDIES, type DeltaStudyId } from "./CvdStudy";
import { type FlowAlertsControl, FlowAlertsView } from "./FlowAlertsView";
import { LEVEL_FEATURE, LEVELS, LevelsView, levelShows } from "./LevelsView";

// The chart toolbar's Order flow button, in tabs: a switch for each order
// flow tool and for the delta studies, which are the chart's own indicators;
// the levels the chart marks by itself; and the market's order flow alerts.
// All off to start. It sets what the chart draws and what the app tells the
// trader about, and nothing else.

const TOOLS = ["big", "zones", "auctions"] as const;
const FEATURE: Record<(typeof TOOLS)[number], NewFeature> = {
  big: "flow.big",
  zones: "flow.zones",
  auctions: "flow.auctions",
};
const STUDY_FEATURE: Record<DeltaStudyId, NewFeature> = {
  delta: "study.delta",
  cvdCandles: "study.cvdCandles",
  cvd: "study.cvd",
};
const STUDY_NAME = {
  delta: "indicator.delta",
  cvdCandles: "indicator.cvdCandles",
  cvd: "flow.study.cvd",
} as const;

/** How the loading of past big trades stands. */
export interface FlowHistory {
  /** `unavailable`: nowhere to read this market's past trades. */
  state: "loading" | "ready" | "unavailable";
  /** The day being downloaded: its start (ms), and its size. */
  loading?: { day: number; bytes: number };
  /** Days that wait to be asked for, as they're large. */
  waiting?: { days: number; bytes: number };
  failed?: boolean;
  /** Loads those waiting, or tries again. */
  onLoad?: () => void;
  /** What came from another venue: every past day, or only the latest hours. */
  elsewhere?: "all" | "today";
  /** That venue's name. */
  venue?: string;
}

export interface FlowMenuProps {
  /** Past big trades; none where a chart doesn't load them. */
  history?: FlowHistory;
  tools: FlowTools;
  onTools: (tools: FlowTools) => void;
  /** The order book heatmap, where the chart can show one. */
  heatmap?: boolean;
  onHeatmap?: (on: boolean) => void;
  /** What big trades are valued in. */
  quote: string;
  /** The first minute of trades recorded; none while recording has yet to begin. */
  since?: number;
  /** Shown in another currency, where none of them is drawn. */
  converted: boolean;
  /** The candles are too long to be recorded whole. */
  tooLong: boolean;
  /** The delta studies on the chart. */
  studies: readonly DeltaStudyId[];
  onStudy: (id: DeltaStudyId, on: boolean) => void;
  market: Market;
  /** The venue's, to compare with. */
  markets: readonly Market[];
  interval: CandleInterval;
  /** This market's alerts; no tab without them. */
  alerts?: FlowAlertsControl;
  compact?: boolean;
}

type FlowTab = "flow" | "levels" | "alerts";
/** The tab last looked at, on any chart, for as long as the app is open. */
let lastTab: FlowTab = "flow";

export function FlowMenu({
  tools,
  onTools,
  history,
  heatmap,
  onHeatmap,
  quote,
  since,
  converted,
  tooLong,
  studies,
  onStudy,
  market,
  markets,
  interval,
  alerts,
  compact,
}: FlowMenuProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const menu = usePopover(ref);
  const [picked, setPicked] = useState<FlowTab>(lastTab);
  const tab = picked === "alerts" && !alerts ? "flow" : picked;
  const count =
    TOOLS.filter((id) => tools[id]).length +
    LEVELS.filter((id) => levelShows(tools, id, interval)).length +
    (tools.compare.length > 0 ? 1 : 0) +
    (heatmap && bookShownOn(tools, interval) ? 1 : 0) +
    studies.length;
  const newStudy = (id: DeltaStudyId) => isNewFeature(STUDY_FEATURE[id]);
  const freshIn: Record<FlowTab, boolean> = {
    flow:
      TOOLS.some((id) => isNewFeature(FEATURE[id])) ||
      DELTA_STUDIES.some(newStudy) ||
      (Boolean(onHeatmap) && isNewFeature("flow.bookOn")),
    levels: LEVELS.some((id) => isNewFeature(LEVEL_FEATURE[id])) || isNewFeature("levels.compare"),
    alerts: Boolean(alerts) && isNewFeature("flow.alerts"),
  };
  const fresh = freshIn.flow || freshIn.levels || freshIn.alerts;
  const tabs: readonly FlowTab[] = alerts ? ["flow", "levels", "alerts"] : ["flow", "levels"];
  const label = t("flow.menu");

  const turn = (id: (typeof TOOLS)[number], on: boolean) => {
    onTools({ ...tools, [id]: on });
  };

  let status: string | undefined;
  if (converted) status = t("flow.converted");
  else if (flowToolsOn(tools)) {
    status =
      since === undefined
        ? t("flow.waiting")
        : t("flow.since", {
            time: dateFormat({ hour: "2-digit", minute: "2-digit", hour12: false }).format(since),
          });
  }

  return (
    <>
      <button
        ref={ref}
        type="button"
        className="pd-chart-tool pd-chart-indicators"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={menu.open}
        onClick={() => menu.setOpen(!menu.open)}
      >
        <LuAudioLines size={17} aria-hidden />
        {!compact && <span className="pd-chart-label">{label}</span>}
        {count > 0 && <span className="pd-chart-count">{count}</span>}
        {fresh && <NewTag dot={compact} />}
      </button>
      {menu.render(
        label,
        <div className="pd-flow-menu">
          <div className="pd-segmented pd-flow-tabs" role="tablist" aria-label={label}>
            {tabs.map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                data-checked={tab === id || undefined}
                onClick={() => {
                  lastTab = id;
                  setPicked(id);
                }}
              >
                {t(`flow.tab.${id}`)}
                {freshIn[id] && <NewTag dot />}
              </button>
            ))}
          </div>
          {tab === "levels" && (
            <LevelsView
              tools={tools}
              onTools={onTools}
              interval={interval}
              market={market}
              markets={markets}
              converted={converted}
            />
          )}
          {tab === "alerts" && alerts && <FlowAlertsView alerts={alerts} market={market} />}
          {tab === "flow" && (
            <>
              {TOOLS.map((id) => (
                <div key={id} className="pd-flow-tool">
                  <div className="pd-flow-text">
                    <span className="pd-flow-name">
                      {t(`flow.${id}`)}
                      {isNewFeature(FEATURE[id]) && <NewTag />}
                    </span>
                    <small>{t(`flow.${id}.what`)}</small>
                  </div>
                  <Switch
                    checked={tools[id]}
                    onChange={(on) => turn(id, on)}
                    label={t(`flow.${id}`)}
                  />
                  {id === "big" && tools.big && (
                    <BigSettings tools={tools} onTools={onTools} quote={quote} history={history} />
                  )}
                  {id !== "big" && tools[id] && tooLong && (
                    <p className="pd-flow-note">{t("flow.tooLong")}</p>
                  )}
                </div>
              ))}
              {onHeatmap && (
                <div className="pd-flow-tool">
                  <div className="pd-flow-text">
                    <span className="pd-flow-name">
                      {t("view.chart.heatmap")}
                      {isNewFeature("flow.bookOn") && <NewTag />}
                    </span>
                    <small>{t("flow.heatmap.what")}</small>
                  </div>
                  <Switch
                    checked={Boolean(heatmap)}
                    onChange={onHeatmap}
                    label={t("view.chart.heatmap")}
                  />
                  {heatmap && <BookOn tools={tools} onTools={onTools} />}
                  {heatmap && !bookShownOn(tools, interval) && (
                    <p className="pd-flow-note">{t("flow.heatmap.off", { interval })}</p>
                  )}
                </div>
              )}
              {status && (
                <p className="pd-flow-status" role="status">
                  {status}
                </p>
              )}
              <h4 className="pd-flow-group">{t("flow.panes")}</h4>
              {DELTA_STUDIES.map((id) => (
                <div key={id} className="pd-flow-tool">
                  <div className="pd-flow-text">
                    <span className="pd-flow-name">
                      {t(STUDY_NAME[id])}
                      {newStudy(id) && <NewTag />}
                    </span>
                    <small>{t(`flow.study.${id}.what`)}</small>
                  </div>
                  <Switch
                    checked={studies.includes(id)}
                    onChange={(on) => onStudy(id, on)}
                    label={t(STUDY_NAME[id])}
                  />
                </div>
              ))}
            </>
          )}
        </div>,
      )}
    </>
  );
}

/** The timeframes the order book heatmap shows on: every one, or those picked. */
function BookOn({ tools, onTools }: Pick<FlowMenuProps, "tools" | "onTools">) {
  const { bookOn } = tools;
  const set = (next: FlowTools["bookOn"]) => onTools({ ...tools, bookOn: next });
  return (
    <div className="pd-flow-options">
      <fieldset className="pd-flow-frames">
        <legend>{t("flow.heatmap.on")}</legend>
        <button type="button" aria-pressed={bookOn.length === 0} onClick={() => set([])}>
          {t("flow.heatmap.all")}
        </button>
        {BOOK_INTERVALS.map((i) => (
          <button
            key={i}
            type="button"
            aria-pressed={bookOn.includes(i)}
            onClick={() => set(withBookOn(bookOn, i))}
          >
            {i}
          </button>
        ))}
      </fieldset>
    </div>
  );
}

function BigSettings({
  tools,
  onTools,
  quote,
  history,
}: {
  history?: FlowHistory;
  tools: FlowTools;
  onTools: (tools: FlowTools) => void;
  quote: string;
}) {
  const [text, setText] = useState(String(tools.bigMin));
  useEffect(() => setText(String(tools.bigMin)), [tools.bigMin]);
  const typed = (value: string) => {
    setText(value);
    const min = Number(value.replaceAll(",", ""));
    if (Number.isFinite(min) && min > 0) onTools({ ...tools, bigMin: min });
  };
  return (
    <div className="pd-flow-options">
      <fieldset className="pd-segmented" aria-label={t("flow.big.show")}>
        {BIG_SIZES.map((size) => (
          <label key={size} data-checked={tools.bigSize === size || undefined}>
            <input
              type="radio"
              name="flow-big-size"
              checked={tools.bigSize === size}
              onChange={() => onTools({ ...tools, bigSize: size })}
            />
            {t(`flow.big.${size}`)}
          </label>
        ))}
      </fieldset>
      {tools.bigSize === "custom" && (
        <label className="pd-flow-min">
          {t("flow.big.min")}
          <input
            type="text"
            inputMode="decimal"
            value={text}
            onChange={(e) => typed(e.target.value)}
            onBlur={() => setText(String(tools.bigMin))}
          />
          <span>{quote}</span>
        </label>
      )}
      {history && (
        <>
          <fieldset className="pd-segmented" aria-label={t("flow.big.days")}>
            {BIG_DAYS.map((days) => (
              <label key={days} data-checked={tools.bigDays === days || undefined}>
                <input
                  type="radio"
                  name="flow-big-days"
                  checked={tools.bigDays === days}
                  onChange={() => onTools({ ...tools, bigDays: days })}
                />
                {days === 1 ? t("flow.big.day.one") : t("flow.big.day.many", { days })}
              </label>
            ))}
          </fieldset>
          <HistoryStatus history={history} />
        </>
      )}
    </div>
  );
}

const megabytes = (bytes: number) => String(Math.max(1, Math.round(bytes / 1_000_000)));

/** What's loading, what waits to be asked for, and whose trades they are. */
function HistoryStatus({ history }: { history: FlowHistory }) {
  const { state, loading, waiting, failed, onLoad, elsewhere, venue = "" } = history;
  if (state === "unavailable") {
    return <p className="pd-flow-history">{t("flow.big.unavailable")}</p>;
  }
  return (
    <div className="pd-flow-history" role="status">
      {state === "loading" ? (
        <p>
          {loading
            ? t("flow.big.loading", {
                day: dateFormat({ month: "short", day: "numeric", timeZone: "UTC" }).format(
                  loading.day,
                ),
                size: megabytes(loading.bytes),
              })
            : t("flow.big.finding")}
        </p>
      ) : (
        <>
          {failed && <p>{t("flow.big.failed")}</p>}
          {onLoad && (
            <button type="button" className="pd-flow-load" onClick={onLoad}>
              {waiting
                ? t(waiting.days === 1 ? "flow.big.load.one" : "flow.big.load.many", {
                    days: waiting.days,
                    size: megabytes(waiting.bytes),
                  })
                : t("flow.big.retry")}
            </button>
          )}
        </>
      )}
      {elsewhere && <p>{t(`flow.big.from.${elsewhere}`, { venue })}</p>}
    </div>
  );
}
