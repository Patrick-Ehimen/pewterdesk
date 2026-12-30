import type { Market } from "@pewterdesk/core";
import { useEffect, useState } from "react";
import { LuX } from "react-icons/lu";
import { t } from "../../i18n";
import {
  FLOW_ALERT_INTERVALS,
  FLOW_RULES,
  type FlowAlertRules,
  type FlowRule,
} from "../../lib/flowAlerts";
import { isNewFeature } from "../../lib/newFeatures";
import { NewTag } from "../common/NewTag";
import { Switch } from "../common/Switch";

// The Order flow menu's Alerts tab: what to be told about in this market
// while the app runs. The app watches and notifies; nothing here trades.

export interface FlowAlertsControl {
  /** This market's. */
  rules: FlowAlertRules;
  onRules: (rules: FlowAlertRules) => void;
  /** The other markets with alerts. */
  others: readonly { key: string; name: string; count: number }[];
  onRemove: (key: string) => void;
  /** As many markets have alerts as can be watched. */
  full: boolean;
}

export function FlowAlertsView({ alerts, market }: { alerts: FlowAlertsControl; market: Market }) {
  const { rules, onRules, others, onRemove, full } = alerts;
  const blocked = full && rules.on.length === 0;
  const turn = (rule: FlowRule, on: boolean) => {
    onRules({ ...rules, on: FLOW_RULES.filter((r) => (r === rule ? on : rules.on.includes(r))) });
  };
  return (
    <>
      <p className="pd-flow-lead">{t("flow.alerts.lead", { market: market.symbol })}</p>
      {blocked && <p className="pd-flow-note">{t("flow.alerts.full")}</p>}
      {FLOW_RULES.map((rule) => (
        <div key={rule} className="pd-flow-tool">
          <div className="pd-flow-text">
            <span className="pd-flow-name">
              {t(`flow.alerts.${rule}`)}
              {isNewFeature("flow.alerts") && <NewTag />}
            </span>
            <small>{t(`flow.alerts.${rule}.what`)}</small>
          </div>
          <Switch
            checked={rules.on.includes(rule)}
            disabled={blocked}
            onChange={(on) => turn(rule, on)}
            label={t(`flow.alerts.${rule}`)}
          />
          {rule === "big" && rules.on.includes("big") && (
            <div className="pd-flow-options">
              <MinValue rules={rules} onRules={onRules} quote={market.quote} />
            </div>
          )}
        </div>
      ))}
      <div className="pd-flow-tool">
        <div className="pd-flow-text">
          <span className="pd-flow-name">{t("flow.alerts.interval")}</span>
          <small>{t("flow.alerts.interval.what")}</small>
        </div>
        <div className="pd-flow-options">
          <fieldset className="pd-segmented" aria-label={t("flow.alerts.interval")}>
            {FLOW_ALERT_INTERVALS.map((i) => (
              <label key={i} data-checked={rules.interval === i || undefined}>
                <input
                  type="radio"
                  name="flow-alert-interval"
                  checked={rules.interval === i}
                  onChange={() => onRules({ ...rules, interval: i })}
                />
                {i}
              </label>
            ))}
          </fieldset>
        </div>
      </div>
      {others.length > 0 && (
        <>
          <h4 className="pd-flow-group">{t("flow.alerts.others")}</h4>
          <ul className="pd-flow-chips pd-flow-others">
            {others.map((o) => (
              <li key={o.key}>
                {o.name} <span className="pd-num">{o.count}</span>
                <button
                  type="button"
                  aria-label={t("flow.alerts.remove", { market: o.name })}
                  title={t("flow.alerts.remove", { market: o.name })}
                  onClick={() => onRemove(o.key)}
                >
                  <LuX size={12} aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function MinValue({
  rules,
  onRules,
  quote,
}: {
  rules: FlowAlertRules;
  onRules: (rules: FlowAlertRules) => void;
  quote: string;
}) {
  const [text, setText] = useState(String(rules.bigMin));
  useEffect(() => setText(String(rules.bigMin)), [rules.bigMin]);
  /** Taken once typed, so a half-typed value isn't watched for. */
  const take = () => {
    const min = Number(text.replaceAll(",", ""));
    if (Number.isFinite(min) && min > 0) onRules({ ...rules, bigMin: min });
    else setText(String(rules.bigMin));
  };
  return (
    <label className="pd-flow-min">
      {t("flow.big.min")}
      <input
        type="text"
        inputMode="decimal"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={take}
        onKeyDown={(e) => e.key === "Enter" && take()}
      />
      <span>{quote}</span>
    </label>
  );
}
