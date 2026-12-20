import type { BotLimits } from "@pewterdesk/core";
import { Select, t } from "@pewterdesk/ui";
import { useEffect, useId, useRef, useState } from "react";
import { LuBot, LuX } from "react-icons/lu";
import {
  accountLabel,
  accountsState,
  activeAccount,
  isDemoAccount,
  venueAccounts,
} from "../../lib/account";
import type { LabStrategy } from "../../lib/backtestLab";
import { PAPER_DAYS } from "../../lib/bots";
import { VENUES } from "../../lib/venues";
import { Switch } from "./controls";
import { money } from "./parts";

export interface BotChoice {
  account: string;
  capital: number;
  limits: BotLimits;
}

const num = (text: string): number | undefined => {
  const v = Number(text.replace(/[$,\s]/g, ""));
  return text.trim() !== "" && Number.isFinite(v) && v > 0 ? v : undefined;
};

/**
 * Making a bot from a backtested strategy: the account it goes live on (a
 * Demo Trading one is the step between paper and real money), its paper
 * balance, its own limits and the drift guard. It starts on paper.
 */
export function CreateBotDialog({
  strategy,
  busy,
  onCreate,
  onClose,
}: {
  strategy: LabStrategy;
  busy: boolean;
  onCreate: (choice: BotChoice) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const state = accountsState();
  const accounts = venueAccounts(state, strategy.venue);
  const [account, setAccount] = useState(
    () => activeAccount(state, strategy.venue)?.id ?? accounts[0]?.id ?? "",
  );
  const [capital, setCapital] = useState(String(strategy.capital));
  const [dailyLoss, setDailyLoss] = useState(String(Math.round(strategy.capital * 0.03)));
  const [maxPosition, setMaxPosition] = useState("");
  const [drift, setDrift] = useState(true);
  const chosen = accounts.find((a) => a.id === account);
  const demo = chosen ? isDemoAccount(chosen) : false;
  const cap = num(capital);
  const venue = VENUES[strategy.venue].label;
  const nameOf = (a: (typeof accounts)[number]) => {
    const l = accountLabel(state, a);
    return "name" in l ? l.name : t("bt.bots.accountN", { n: l.index });
  };
  return (
    <dialog
      ref={ref}
      className="lab-dialog"
      aria-labelledby={`${id}-t`}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && onClose()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <header className="lab-dialog-head">
        <LuBot size={16} aria-hidden />
        <h2 id={`${id}-t`}>{t("bt.bots.createTitle", { name: strategy.name })}</h2>
        <button
          type="button"
          className="lab-cmp-x"
          aria-label={t("wallet.close")}
          onClick={onClose}
        >
          <LuX size={14} aria-hidden />
        </button>
      </header>
      <p className="lab-dim lab-dialog-lead">
        {t("bt.bots.createLead", {
          market: strategy.market,
          interval: strategy.interval,
          days: PAPER_DAYS,
        })}
      </p>

      <div className="lab-field">
        <span>{t("bt.bots.account")}</span>
        <Select
          label={t("bt.bots.account")}
          value={account}
          onChange={setAccount}
          options={[
            { value: "", label: t("bt.bots.paperOnly") },
            ...accounts.map((a) => ({
              value: a.id,
              label: `${nameOf(a)} · ${isDemoAccount(a) ? t("bt.bots.demo") : t("bt.bots.real")}`,
            })),
          ]}
        />
        <small className={demo ? "lab-info" : "lab-dim"}>
          {account === ""
            ? t("bt.bots.paperOnlyHint", { venue })
            : demo
              ? t("bt.bots.demoHint")
              : t("bt.bots.realHint", { days: PAPER_DAYS })}
        </small>
      </div>

      <div className="lab-dialog-row">
        <label className="lab-field">
          <span>{t("bt.bots.capital")}</span>
          <input inputMode="decimal" value={capital} onChange={(e) => setCapital(e.target.value)} />
        </label>
        <label className="lab-field">
          <span>{t("bt.bots.dailyLoss")}</span>
          <input
            inputMode="decimal"
            value={dailyLoss}
            placeholder={t("bt.bots.noneShort")}
            onChange={(e) => setDailyLoss(e.target.value)}
          />
        </label>
        <label className="lab-field">
          <span>{t("bt.bots.maxPosition")}</span>
          <input
            inputMode="decimal"
            value={maxPosition}
            placeholder={t("bt.bots.noneShort")}
            onChange={(e) => setMaxPosition(e.target.value)}
          />
        </label>
      </div>

      <div className="lab-dialog-switch">
        <Switch on={drift} onChange={setDrift} label={t("bt.bots.driftGuard")} />
        <div>
          <b>{t("bt.bots.driftGuard")}</b>
          <small className="lab-dim">{t("bt.bots.driftHint")}</small>
        </div>
      </div>

      <footer className="lab-dialog-foot">
        <span className="lab-dim">
          {cap ? t("bt.bots.startsOn", { capital: money(cap) }) : t("bt.bots.capitalNeeded")}
        </span>
        <button type="button" className="lab-btn" onClick={onClose}>
          {t("plan.confirm.cancel")}
        </button>
        <button
          type="button"
          className="lab-btn primary"
          disabled={busy || cap === undefined}
          onClick={() =>
            cap !== undefined &&
            onCreate({
              account,
              capital: cap,
              limits: {
                ordersPerMinute: 20,
                flattenOnStop: true,
                driftGuard: drift,
                ...(num(dailyLoss) !== undefined && { dailyLoss: num(dailyLoss) }),
                ...(num(maxPosition) !== undefined && { maxPosition: num(maxPosition) }),
              },
            })
          }
        >
          <LuBot size={12} aria-hidden />
          {busy ? t("bt.bots.creating") : t("bt.bots.create")}
        </button>
      </footer>
    </dialog>
  );
}
