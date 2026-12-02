import type { Market, VenueId } from "@pewterdesk/core";
import { t } from "@pewterdesk/ui";
import { useState } from "react";
import { LuBot, LuFlaskConical, LuInfo } from "react-icons/lu";
import { botEngine, cardOf, engineHere, useEngineBots } from "../../lib/botEngine";
import type { Bot } from "../../lib/bots";
import { VENUES } from "../../lib/venues";
import { BotCard } from "../bots/BotCard";

const FILTERS = ["all", "paper", "live"] as const;
type Filter = (typeof FILTERS)[number];

/**
 * The Bots tab of Backtest & Bots: the engine's bots, each made from a
 * backtested strategy (Create bot, on the strategy's results). A bot paper
 * trades first; going live asks again and goes through the trading gate.
 * Without the app's Rust side there's no engine, and the tab says so.
 */
export function BotsView({
  markets,
  account,
  strategyOf,
  onOpenStrategy,
  onLibrary,
}: {
  /** The venue on screen's markets, for each bot's coin. */
  markets: readonly Market[];
  /** The account on the venue on screen: the one a bot goes live on. */
  account?: string;
  /** The strategy a bot was made from, if it's still in the library. */
  strategyOf: (botId: string) => string | undefined;
  onOpenStrategy: (strategyId: string) => void;
  onLibrary: () => void;
}) {
  const engine = engineHere();
  const { bots: views, error, refresh } = useEngineBots();
  const [failed, setFailed] = useState<string>();
  const [filter, setFilter] = useState<Filter>("all");
  const act = async (task: () => Promise<unknown>) => {
    setFailed(undefined);
    try {
      await task();
      refresh();
    } catch (e) {
      setFailed(e instanceof Error ? e.message : t("error.failed"));
    }
  };
  const baseOf = (market: string) => markets.find((m) => m.id === market)?.base ?? market;
  const bots: Bot[] = views.map((view) => cardOf(view, baseOf(view.spec.market), {}));
  const shown = bots.filter((b) => filter === "all" || b.mode === filter);
  const marketLabel = (bot: Bot) => markets.find((m) => m.id === bot.market)?.symbol ?? bot.market;

  if (!engine) {
    return (
      <div className="lab-panel lab-empty">
        <LuBot size={22} aria-hidden />
        <p>{t("bt.bots.noEngine")}</p>
      </div>
    );
  }

  return (
    <div className="lab-bots">
      <div className="lab-bots-head">
        <div>
          <h2>{t("bt.bots.title")}</h2>
          <p className="lab-dim">{t("bt.bots.lead")}</p>
        </div>
        <span className="lab-grow" />
        <div className="bt-seg" role="radiogroup" aria-label={t("bots.filter")}>
          {FILTERS.map((f) => (
            // biome-ignore lint/a11y/useSemanticElements: a segmented choice, like the app's others
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={filter === f}
              onClick={() => setFilter(f)}
            >
              {t(`bots.filter.${f}`)}
              <span className="bt-count pd-num">
                {f === "all" ? bots.length : bots.filter((b) => b.mode === f).length}
              </span>
            </button>
          ))}
        </div>
      </div>
      <p className="bt-preview" role="note">
        <LuInfo size={14} aria-hidden />
        {t("bots.engine.note")}
      </p>
      {(failed ?? error) && (
        <p className="settings-error" role="alert">
          {failed ?? error}
        </p>
      )}
      {bots.length === 0 ? (
        <div className="lab-panel lab-empty">
          <LuFlaskConical size={22} aria-hidden />
          <p>{t("bt.bots.none")}</p>
          <button type="button" className="lab-btn primary" onClick={onLibrary}>
            {t("bt.toLibrary")}
          </button>
        </div>
      ) : shown.length === 0 ? (
        <p className="pd-empty">{t("bots.none")}</p>
      ) : (
        <div className="bt-cards">
          {shown.map((bot) => {
            const from = strategyOf(bot.id);
            return (
              <BotCard
                key={bot.id}
                bot={bot}
                venueLabel={VENUES[bot.venue as VenueId]?.label ?? bot.venue}
                marketLabel={marketLabel(bot)}
                onStart={() =>
                  void act(() =>
                    bot.state === "paused" ? botEngine.resume(bot.id) : botEngine.start(bot.id),
                  )
                }
                onPause={() => void act(() => botEngine.pause(bot.id))}
                onStop={(flatten) => void act(() => botEngine.stop(bot.id, flatten))}
                onStartPaper={() => void act(() => botEngine.start(bot.id))}
                onGoLive={() => {
                  if (!window.confirm(t("bots.engine.goLiveConfirm", { account: account ?? "" })))
                    return;
                  void act(() => botEngine.goLive(bot.id));
                }}
                onOpenBacktest={from ? () => onOpenStrategy(from) : undefined}
              />
            );
          })}
        </div>
      )}
      <p className="bt-footnote">{t("bots.gateNote")}</p>
    </div>
  );
}
