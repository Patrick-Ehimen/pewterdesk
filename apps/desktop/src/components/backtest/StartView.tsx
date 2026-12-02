import type { Market, VenueId } from "@pewterdesk/core";
import { TokenIcon, t } from "@pewterdesk/ui";
import { useEffect, useMemo, useState } from "react";
import { LuPlay } from "react-icons/lu";
import { type LabStrategy, newId } from "../../lib/backtestLab";
import { graphTemplate } from "../../lib/strategyGraph";
import { VENUES } from "../../lib/venues";
import { CanvasPicker, type Pick, pickName } from "./canvas/CanvasPicker";
import { MarketPicker } from "./parts";

/** The coins a trader is likeliest to start on, as the venue lists them. */
const FAVOURITES = ["BTC", "ETH", "SOL", "HYPE", "BNB"];

/** How a new strategy's run is set up: hourly candles over a year, the last 60 days held out. */
const RUN = { interval: "1h", period: "1y", holdOutDays: 60 } as const;

/**
 * Where a new backtest starts: a market, and a strategy drawn as nodes -
 * a ready-made one to run now or open on the canvas, or a blank canvas.
 */
export function StartView({
  venue,
  markets,
  hasStrategies,
  onRun,
  onBuild,
  onBack,
}: {
  venue: VenueId;
  markets: readonly Market[];
  priceOf?: (venue: VenueId, market: string) => number | undefined;
  hasStrategies: boolean;
  /** Saves it and runs it now. */
  onRun: (s: LabStrategy) => void;
  /** Saves nothing yet: opens it in the builder. */
  onBuild: (s: LabStrategy) => void;
  onBack: () => void;
}) {
  const favourites = useMemo(
    () =>
      FAVOURITES.flatMap((base) => {
        // The venue's own quote first (USDT on Bybit, USDC on Hyperliquid),
        // then any dollar one where the coin isn't listed against it.
        const coin = markets.filter((x) => x.base.toUpperCase() === base);
        const m =
          coin.find((x) => x.quote.toUpperCase() === VENUES[venue].quote) ??
          coin.find((x) => x.quote.toUpperCase().startsWith("US"));
        return m ? [m] : [];
      }),
    [markets, venue],
  );
  // The trader's pick, else the first favourite once the venue's list is in.
  const [picked, setPicked] = useState<string>();
  const market = picked ?? favourites[0]?.id ?? markets[0]?.id ?? "";
  const name = markets.find((m) => m.id === market)?.symbol ?? market;
  const otherPicked = market !== "" && !favourites.some((m) => m.id === market);
  const [choice, setChoice] = useState<Pick>("bosFvg");
  const runnable = choice !== "blank";

  const make = (id: Pick): LabStrategy => ({
    id: newId(),
    name: pickName(id),
    active: true,
    venue,
    market,
    capital: 10_000,
    slippageBps: 5,
    version: 1,
    updatedAt: Date.now(),
    ...RUN,
    strategy: { ...graphTemplate(id), template: "graph" },
  });

  // ⌘↵ runs the one picked.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && market && runnable) {
        e.preventDefault();
        onRun(make(choice));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="lab-start">
      <section className="lab-panel lab-start-main">
        <div className="lab-start-head">
          <div>
            <h2>{t("bt.start.title")}</h2>
            <p>{t("bt.start.lead")}</p>
          </div>
          {hasStrategies && (
            <button type="button" className="lab-btn ghost" onClick={onBack}>
              {t("bt.start.back")}
            </button>
          )}
        </div>

        <div>
          <span className="lab-label">{t("bt.start.markets", { venue: VENUES[venue].label })}</span>
          <div className="lab-mkts">
            {favourites.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`lab-mk${m.id === market ? " on" : ""}`}
                aria-pressed={m.id === market}
                onClick={() => setPicked(m.id)}
              >
                <TokenIcon market={m} size={20} />
                {m.symbol}
              </button>
            ))}
            <span className={`lab-mk-other${otherPicked ? " on" : ""}`}>
              <MarketPicker
                venue={venue}
                value={otherPicked ? market : ""}
                onChange={setPicked}
                list={markets}
                compact
                placeholder={t("bt.start.otherMarket")}
              />
            </span>
          </div>
        </div>

        <div className="lab-hero">
          <span className="lab-label">{t("bt.g.startOn", { market: name || "–" })}</span>
          <p className="lab-dim gx-start-lead">{t("bt.g.startLead")}</p>
          <CanvasPicker
            picked={choice}
            disabled={!market}
            onPick={(id) => setChoice(id)}
            onOpen={(id) => onBuild(make(id))}
          />
          <div className="lab-go">
            {runnable && (
              <button
                type="button"
                className="lab-btn primary big"
                disabled={!market}
                onClick={() => onRun(make(choice))}
              >
                <LuPlay size={14} aria-hidden />
                {t("bt.g.runOn", { name: pickName(choice), market: name || "–" })}
                <span className="lab-kbd">⌘↵</span>
              </button>
            )}
            <button
              type="button"
              className={`lab-btn big${runnable ? "" : " primary"}`}
              disabled={!market}
              onClick={() => onBuild(make(choice))}
            >
              {runnable ? t("bt.start.edit") : t("bt.g.openCanvas")}
            </button>
            <span className="lab-dim">{t("bt.g.runNote")}</span>
          </div>
        </div>
      </section>

      <aside className="lab-panel lab-habits">
        <div className="lab-ph">
          <h2>{t("bt.start.habits")}</h2>
        </div>
        {(["holdOut", "costs", "hold"] as const).map((k, i) => (
          <div key={k} className="lab-habit">
            <span className="lab-habit-n">{i + 1}</span>
            <div>
              <b>{t(`bt.start.habit.${k}`)}</b>
              <p>{t(`bt.start.habit.${k}Body`)}</p>
            </div>
          </div>
        ))}
        <p className="lab-note lab-habits-note">{t("bt.start.engine")}</p>
      </aside>
    </div>
  );
}
