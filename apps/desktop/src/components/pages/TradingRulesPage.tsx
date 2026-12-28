import { venueLogos } from "@pewterdesk/assets";
import type { Position, VenueId } from "@pewterdesk/core";
import { isNewFeature, NewTag, t } from "@pewterdesk/ui";
import { useEffect, useState } from "react";
import { LuPlus, LuSlidersHorizontal } from "react-icons/lu";
import { useRulesStatus } from "../../hooks/useTradingRules";
import {
  DEFAULT_RULES,
  newRules,
  type RulesAccount,
  type RulesStatus,
  type RulesView,
  sameAccount,
  type TradingRules,
  withPreset,
} from "../../lib/tradingRules";
import { DeleteRules } from "../rules/DeleteRules";
import { RulesDashboard } from "../rules/RulesDashboard";
import { RulesEditor } from "../rules/RulesEditor";
import { RulesStart } from "../rules/RulesStart";

const keyOf = (account: RulesAccount) => `${account.venue}:${account.id}`;

interface TradingRulesPageProps {
  /** The venue on screen and the account connected on it, if one is. */
  venue: VenueId;
  account?: string;
  /** That account's equity, in USD. */
  equity?: number;
  /** Every account's rules, as Rust holds them. */
  views: readonly RulesView[];
  /** Where the account on screen stands against its own. */
  status?: RulesStatus;
  /** Why that account couldn't be read, when it couldn't. */
  error?: string;
  /** Its open positions, while it's the live account that's on screen. */
  positions?: readonly Position[];
  /** Opens one of them, to close or protect it. */
  onPosition?: (position: Position) => void;
  /** A venue's name. */
  venueLabel: (venue: VenueId) => string;
  /** A market's coin, for the lists. */
  coinOf: (market: string) => string;
  /** Saves an account's rules; rejects with why not. */
  onSave: (account: RulesAccount, name: string, on: boolean, rules: TradingRules) => Promise<void>;
  /** Forgets an account's rules; rejects with why not. */
  onRemove: (account: RulesAccount) => Promise<void>;
  /** Opens the dialog that connects an account on the venue on screen. */
  onConnect: () => void;
}

/**
 * Trading rules (after mockups 120-124 in `design/screens`): each account has
 * its own - a prop firm's, a venue's. A row of accounts runs across the top,
 * the one on screen picked to begin with and again whenever the venue
 * changes; under it, where that account stands, or the presets to start from
 * where it has no rules. Rust keeps the rules and checks each account's
 * orders against its own.
 */
export function TradingRulesPage({
  venue,
  account,
  equity,
  views,
  status,
  error,
  positions,
  onPosition,
  venueLabel,
  coinOf,
  onSave,
  onRemove,
  onConnect,
}: TradingRulesPageProps) {
  const here: RulesAccount | undefined = account === undefined ? undefined : { venue, id: account };
  const hereKey = here ? keyOf(here) : `${venue}:`;
  // The account on screen's rules to begin with, and again when the venue
  // or the account on screen changes. An account without rules shows none.
  const [picked, setPicked] = useState(hereKey);
  // What's being edited: the saved set, or new rules for the account on
  // screen, begun from a preset.
  const [editing, setEditing] = useState<"saved" | TradingRules>();
  useEffect(() => {
    setPicked(hereKey);
    setEditing(undefined);
  }, [hereKey]);

  const view = views.find((v) => keyOf(v.account) === picked);
  const onScreen = sameAccount(view?.account, here);
  const hereHasRules = views.some((v) => sameAccount(v.account, here));
  // Another account's standing is read here; the one on screen's is the app's.
  const other = useRulesStatus(onScreen ? undefined : view?.account, view?.on === true);
  const shown = onScreen ? { status, error } : other;

  // The trading hours count down by the minute.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(id);
  }, []);

  // An account is named by its venue, with the venue's logo beside it.
  const accountName = (a: RulesAccount) => venueLabel(a.venue);
  const logo = (v: VenueId, size: number) => (
    <img className="rules-venue-logo" src={venueLogos[v]} alt="" width={size} height={size} />
  );
  if (editing && editing !== "saved" && here) {
    // Named after the venue to start with; the rest is the trader's to fill in.
    return (
      <RulesEditor
        key={`new:${hereKey}`}
        view={{ ...newRules(here), name: venueLabel(venue), rules: editing }}
        saved={false}
        account={accountName(here)}
        logo={logo(here.venue, 18)}
        equity={equity}
        onCancel={() => setEditing(undefined)}
        onSave={async (name, on, rules) => {
          await onSave(here, name, on, rules);
          setEditing(undefined);
        }}
      />
    );
  }
  if (editing === "saved" && view) {
    return (
      <RulesEditor
        // A different account is a different form.
        key={keyOf(view.account)}
        view={view}
        saved
        account={accountName(view.account)}
        logo={logo(view.account.venue, 18)}
        equity={onScreen ? equity : shown.status?.equity}
        status={shown.status}
        onCancel={() => setEditing(undefined)}
        onSave={async (name, on, rules) => {
          await onSave(view.account, name, on, rules);
          setEditing(undefined);
        }}
      />
    );
  }

  return (
    <div className="page rules-page">
      <header className="rules-bar">
        <h1>{t("nav.rules")}</h1>
        {isNewFeature("rules.page") && <NewTag />}
        {/* The accounts with rules, and a way to add the one on screen's. */}
        <div className="rules-tabs" role="tablist" aria-label={t("rules.tabs")}>
          {views.map((v) => (
            <button
              key={keyOf(v.account)}
              type="button"
              role="tab"
              aria-selected={keyOf(v.account) === picked}
              className="rules-tab"
              title={accountName(v.account)}
              onClick={() => setPicked(keyOf(v.account))}
            >
              {logo(v.account.venue, 18)}
              {v.name || accountName(v.account)}
              {v.pending ? (
                <small data-waiting>{t("rules.page.waiting")}</small>
              ) : v.on ? (
                <i>
                  <span className="pd-visually-hidden">{t("rules.state.on")}</span>
                </i>
              ) : (
                <small>{t("rules.page.off")}</small>
              )}
            </button>
          ))}
          {!hereHasRules && (
            <button
              type="button"
              role="tab"
              aria-selected={!view}
              className="rules-tab"
              title={t("rules.add", { venue: venueLabel(venue) })}
              onClick={() => setPicked(hereKey)}
            >
              <LuPlus size={15} aria-hidden />
              {t("rules.page.add")}
            </button>
          )}
        </div>
        {view && (
          <div className="rules-bar-end">
            <DeleteRules
              key={keyOf(view.account)}
              name={view.name || accountName(view.account)}
              on={view.on}
              onDelete={async () => {
                await onRemove(view.account);
                // Gone: back to the account on screen.
                setPicked(hereKey);
              }}
            />
            <button type="button" className="rules-button" onClick={() => setEditing("saved")}>
              <LuSlidersHorizontal size={15} aria-hidden />
              {t("rules.page.edit")}
            </button>
          </div>
        )}
      </header>
      {view ? (
        <RulesDashboard
          key={keyOf(view.account)}
          view={view}
          status={shown.status}
          error={shown.error}
          positions={onScreen ? positions : undefined}
          onPosition={onPosition}
          now={now}
          coinOf={coinOf}
          // Saving what's in force again isn't a loosening: it applies at
          // once and drops the change that was waiting.
          onKeep={() => onSave(view.account, view.name, view.on, view.rules)}
        />
      ) : (
        <RulesStart
          key={hereKey}
          venue={venueLabel(venue)}
          logo={logo(venue, 18)}
          connected={here !== undefined}
          equity={equity}
          onPick={(preset, size) => {
            const rules = withPreset(DEFAULT_RULES, preset);
            setEditing({ ...rules, challenge: { ...rules.challenge, size } });
          }}
          onConnect={onConnect}
        />
      )}
    </div>
  );
}
