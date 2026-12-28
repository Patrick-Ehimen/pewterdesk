import { formatNumber, type MessageKey, t } from "@pewterdesk/ui";
import type { CSSProperties } from "react";
import { spread } from "../../lib/rulesRoom";
import { amounts, hasTarget, type TradingRules } from "../../lib/tradingRules";

const HEIGHT = 320;
/** Room for a figure and two lines of words. */
const LABEL_GAP = 60 / HEIGHT;

/** Where the most that can be lost in all is counted from. */
const DOWN: Record<TradingRules["challenge"]["maxKind"], MessageKey> = {
  static: "rules.allow.account",
  intraday: "rules.allow.accountPeak",
  eod: "rules.allow.accountClose",
};

/**
 * What a set of rules allows, on an account at its starting size: the target
 * above it, where a day stops, and the account's floor, each with how far off
 * it is and what happens there.
 */
export function AllowLadder({ rules }: { rules: TradingRules }) {
  const usd = amounts(rules);
  const { size, maxKind, targetPct } = rules.challenge;
  const target = hasTarget(rules.preset) && targetPct > 0 ? size + usd.target : undefined;
  const day = size - usd.daily;
  const account = size - usd.max;
  const warns = rules.breach === "warn";
  const whole = (v: number) => formatNumber(v, v % 1 === 0 ? 0 : 2);

  const values = [size, day, account, ...(target === undefined ? [] : [target])];
  const range = Math.max(...values) - Math.min(...values) || size || 1;
  const hi = Math.max(...values) + range * 0.04;
  const lo = Math.min(...values) - range * 0.12;
  const y = (v: number) => (hi - v) / (hi - lo);
  const band = (from: number, to: number): CSSProperties => ({
    top: `${y(from) * 100}%`,
    height: `${Math.max(y(to) - y(from), 0) * 100}%`,
  });
  const lines = [
    ...(target === undefined
      ? []
      : [
          {
            tone: "target",
            value: target,
            text: t("rules.allow.target", { amount: whole(usd.target) }),
          },
        ]),
    { tone: "size", value: size, text: t("rules.allow.size") },
    {
      tone: "day",
      value: day,
      text: t(warns ? "rules.allow.dayWarns" : "rules.allow.day", { amount: whole(usd.daily) }),
    },
    {
      tone: "account",
      value: account,
      text: `${t(DOWN[maxKind], { amount: whole(usd.max) })} ${t(warns ? "rules.allow.thenWarns" : "rules.allow.thenStops")}`,
    },
  ];
  const labels = spread(
    lines.map((l) => ({ ...l, at: Math.max(y(l.value), 0.07) })),
    LABEL_GAP,
    0.9,
  );
  return (
    <div
      className="rules-ladder"
      role="img"
      aria-label={t("rules.allow.label", {
        size: whole(size),
        day: whole(day),
        account: whole(account),
      })}
      style={{ height: HEIGHT }}
    >
      <div className="rules-ladder-column">
        {target !== undefined && <i data-band="target" style={band(target, size)} />}
        <i data-band="day" style={band(size, day)} />
        <i data-band="account" className="rules-hatch" style={band(account, lo)} />
        {lines.map((l) => (
          <i key={l.tone} data-line={l.tone} style={{ top: `${y(l.value) * 100}%` }} />
        ))}
      </div>
      <div className="rules-ladder-labels">
        {labels.map((l) => (
          <p key={l.tone} data-line={l.tone} style={{ top: `${l.at * 100}%` }}>
            <b>{whole(l.value)}</b>
            <span>{l.text}</span>
          </p>
        ))}
      </div>
    </div>
  );
}
