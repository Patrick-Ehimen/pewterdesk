import { dateFormat, type MessageKey, Select, Switch, t } from "@pewterdesk/ui";
import { type ReactNode, useMemo, useState } from "react";
import { LuLock, LuLockOpen } from "react-icons/lu";
import {
  amounts,
  BREACH_ACTIONS,
  type BreachAction,
  type ChangeField,
  DAILY_FROM,
  type DailyFrom,
  HOUR_DAYS,
  type HourDays,
  hasTarget,
  MAX_KINDS,
  type MaxKind,
  nextUtcMidnight,
  PRESETS,
  type RulesStatus,
  type RulesView,
  ruleChanges,
  type TradingRules,
  WARN_AT,
  withPreset,
} from "../../lib/tradingRules";
import { AllowLadder } from "./AllowLadder";
import { fieldLabel, fieldValue, InfoTip } from "./explain";
import { clockTime, money, NumberField, Sentence, span } from "./parts";
import { PRESET_NAME } from "./presets";

/** The longest name a set of rules is kept under (Rust cuts it there too). */
const RULES_NAME_MAX = 40;

const FROM_TEXT: Record<DailyFrom, MessageKey> = {
  balance: "rules.pick.balance",
  equity: "rules.pick.equity",
};
const KIND_TEXT: Record<MaxKind, MessageKey> = {
  static: "rules.pick.static",
  intraday: "rules.pick.intraday",
  eod: "rules.pick.eod",
};
const BREACH_TEXT: Record<BreachAction, MessageKey> = {
  warn: "rules.pick.warn",
  warnLock: "rules.pick.warnLock",
  lock: "rules.pick.lock",
};
const DAYS_TEXT: Record<HourDays, MessageKey> = {
  weekdays: "rules.pick.weekdays",
  everyDay: "rules.pick.everyDay",
};

/** A menu's options from its values and what each says. */
const options = <V extends string>(values: readonly V[], text: Record<V, MessageKey>) =>
  values.map((value) => ({ value, label: t(text[value]) }));

/** Rules that belong together, beside a heading that says what for. */
function Section({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <section className="rules-section">
      <header>
        <h2>{title}</h2>
        <p>{body}</p>
      </header>
      <div className="rules-panel">{children}</div>
    </section>
  );
}

interface LineProps {
  /** The rule's name, for its switch and its "?". */
  label: string;
  help: MessageKey;
  /** The rule as a sentence, and the controls in it. */
  of: MessageKey;
  slots?: Record<string, ReactNode>;
  /** What it comes to: "500.00 USD a day". */
  comesTo?: string;
  /** What's checked until a change starts, where this rule differs from it. */
  inForce?: string;
  on?: boolean;
  onSwitch?: (on: boolean) => void;
}

/** One rule: a sentence with its values in place, and what they come to. */
function Line({ label, help, of, slots, comesTo, inForce, on, onSwitch }: LineProps) {
  return (
    <div
      className="rules-line"
      data-changed={inForce !== undefined || undefined}
      data-off={on === false || undefined}
    >
      {onSwitch && <Switch label={label} checked={on === true} onChange={onSwitch} />}
      <div className="rules-line-main">
        <div className="rules-line-text">
          <Sentence of={of} slots={slots ?? {}} />
        </div>
        {inForce !== undefined && (
          <p className="rules-line-now" title={t("rules.change.inForceTip")}>
            {inForce}
          </p>
        )}
      </div>
      {comesTo && <span className="rules-line-result">{comesTo}</span>}
      <InfoTip label={label} help={help} />
    </div>
  );
}

/** "07:00" UTC as this machine's clock shows it today. */
function localClock(utc: string): string {
  const now = new Date();
  const at = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate(),
    Number(utc.slice(0, 2)),
    Number(utc.slice(3)),
  );
  return dateFormat({ hour: "2-digit", minute: "2-digit", hour12: false }).format(at);
}

interface RulesEditorProps {
  /** The account's rules in force, and any change waiting to apply. */
  view: RulesView;
  /** Whether they've been saved before; new ones start switched on. */
  saved: boolean;
  /** The account they're checked against, by its venue, and the venue's logo. */
  account: string;
  logo?: ReactNode;
  /** That account's equity, to start the account size from. */
  equity?: number;
  /** Where the account stands, for the day's count and the next release. */
  status?: RulesStatus;
  /** Saves them under a name; rejects with why not. */
  onSave: (name: string, on: boolean, rules: TradingRules) => Promise<void>;
  onCancel: () => void;
}

/**
 * Editing the rules, each a sentence with its values in place and what they
 * come to beside it. A rule that differs from the one in force says so, and
 * the panel at the side draws what the rules allow and says whether saving
 * applies now or at 00:00 UTC (Rust's `looser_than` decides; `ruleChanges`
 * mirrors it to explain). A change that's waiting for midnight is what's
 * edited, so it isn't lost.
 */
export function RulesEditor({
  view,
  saved,
  account,
  logo,
  equity,
  status,
  onSave,
  onCancel,
}: RulesEditorProps) {
  // Where the form began: new rules start switched on; saved ones keep their switch.
  const [start] = useState(() => ({
    rules: view.pending?.rules ?? view.rules,
    name: view.name,
    on: view.pending?.on ?? (view.on || !saved),
  }));
  const [draft, setDraft] = useState(start.rules);
  const [name, setName] = useState(start.name);
  const [on, setOn] = useState(start.on);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState<string>();
  const save = async () => {
    setSaving(true);
    setFailed(undefined);
    try {
      await onSave(name, on, draft);
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  };
  const set = (change: Partial<TradingRules>) => setDraft({ ...draft, ...change });
  const { challenge, tilt } = draft;
  const setChallenge = (change: Partial<TradingRules["challenge"]>) =>
    set({ challenge: { ...challenge, ...change } });
  const setTilt = (change: Partial<TradingRules["tilt"]>) => set({ tilt: { ...tilt, ...change } });
  const usd = amounts(draft);
  const edited =
    name !== start.name || on !== start.on || JSON.stringify(draft) !== JSON.stringify(start.rules);

  // What's checked now, where rules are on: a save is measured against it.
  const inForceRules = saved && view.on ? view.rules : undefined;
  const changes = useMemo(
    () => (inForceRules ? ruleChanges(inForceRules, draft) : []),
    [inForceRules, draft],
  );
  const turnsOff = inForceRules !== undefined && !on;
  const waits = turnsOff || changes.some((c) => c.looser);
  const changed = new Set(changes.map((c) => c.field));
  const inForce = (field: ChangeField) => {
    if (!inForceRules || !changed.has(field)) return undefined;
    const value = fieldValue(field, inForceRules);
    // Two settings can share a figure (5% of the balance, or of the equity).
    return value === fieldValue(field, draft)
      ? t("rules.edit.inForceKind")
      : t("rules.edit.inForce", { value });
  };
  const now = Date.now();
  const untilStart = span(Math.max(1, Math.ceil((nextUtcMidnight(now) - now) / 60_000)));

  const local = { from: localClock(draft.hours.from), to: localClock(draft.hours.to) };
  const sameClock = local.from === draft.hours.from && local.to === draft.hours.to;
  const time = (end: "from" | "to") => (
    <span className="rules-field" data-inline>
      <input
        type="time"
        aria-label={t(end === "from" ? "rules.from" : "rules.until")}
        value={draft.hours[end]}
        onChange={(e) =>
          e.target.value && set({ hours: { ...draft.hours, [end]: e.target.value } })
        }
      />
      <span className="rules-unit">UTC</span>
    </span>
  );
  const number = (
    label: string,
    value: number,
    onChange: (value: number) => void,
    unit: string,
    { whole = false, disabled = false } = {},
  ) => (
    <NumberField
      inline
      label={label}
      value={value}
      unit={unit}
      whole={whole}
      disabled={disabled}
      onChange={onChange}
    />
  );
  const min = t("rules.min");

  return (
    <div className="page rules-page rules-editor">
      <header className="rules-bar">
        <h1>{t("rules.page.edit")}</h1>
        <label className="rules-bar-field">
          {logo}
          <span className="rules-field" data-wide="text">
            <input
              type="text"
              maxLength={RULES_NAME_MAX}
              aria-label={t("rules.name")}
              placeholder={account}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </span>
        </label>
        <span className="rules-bar-field">
          {t("rules.accountSize")}
          <NumberField
            inline
            label={t("rules.accountSize")}
            value={challenge.size}
            unit="USD"
            onChange={(size) => setChallenge({ size })}
          />
          <InfoTip label={t("rules.accountSize")} help="rules.help.accountSize" />
          {equity !== undefined && Math.round(equity) !== challenge.size && (
            <button
              type="button"
              className="rules-link"
              onClick={() => setChallenge({ size: Math.round(equity) })}
            >
              {t("rules.useEquity", { equity: money(equity) })}
            </button>
          )}
        </span>
        <span className="rules-bar-field">
          {t("rules.edit.preset")}
          <Select
            label={t("rules.edit.preset")}
            value={draft.preset}
            options={options(PRESETS, PRESET_NAME)}
            onChange={(preset) => setDraft(withPreset(draft, preset))}
          />
        </span>
        <span className="rules-bar-field rules-bar-end">
          <Switch label={t("rules.on")} checked={on} onChange={setOn} />
          <strong>{t("rules.on")}</strong>
          <InfoTip label={t("rules.on")} help="rules.help.on" />
        </span>
      </header>

      <div className="rules-edit">
        <div className="rules-sections">
          <Section title={t("rules.section.losing")} body={t("rules.section.losingBody")}>
            <Line
              label={t("rules.dailyDrawdown")}
              help="rules.help.daily"
              of={draft.breach === "warn" ? "rules.line.dailyWarn" : "rules.line.dailyStop"}
              slots={{
                pct: number(
                  t("rules.dailyDrawdown"),
                  challenge.dailyPct,
                  (dailyPct) => setChallenge({ dailyPct }),
                  "%",
                ),
                from: (
                  <Select
                    label={t("rules.dailyDrawdown")}
                    value={challenge.dailyFrom}
                    options={options(DAILY_FROM, FROM_TEXT)}
                    onChange={(dailyFrom) => setChallenge({ dailyFrom })}
                  />
                ),
              }}
              comesTo={t("rules.res.aDay", { amount: money(usd.daily) })}
              inForce={inForce("daily")}
            />
            <Line
              label={t("rules.maxDrawdown")}
              help="rules.help.max"
              of="rules.line.max"
              slots={{
                pct: number(
                  t("rules.maxDrawdown"),
                  challenge.maxPct,
                  (maxPct) => setChallenge({ maxPct }),
                  "%",
                ),
                from: (
                  <Select
                    label={t("rules.maxDrawdown")}
                    value={challenge.maxKind}
                    options={options(MAX_KINDS, KIND_TEXT)}
                    onChange={(maxKind) => setChallenge({ maxKind })}
                  />
                ),
              }}
              comesTo={t("rules.res.inAll", { amount: money(usd.max) })}
              inForce={inForce("max")}
            />
            <Line
              label={t("rules.label.breach")}
              help="rules.help.breach"
              of="rules.line.breach"
              slots={{
                action: (
                  <Select
                    label={t("rules.label.breach")}
                    value={draft.breach}
                    options={options(BREACH_ACTIONS, BREACH_TEXT)}
                    onChange={(breach) => set({ breach })}
                  />
                ),
              }}
              comesTo={
                draft.breach === "warn"
                  ? t("rules.res.warnOnly")
                  : draft.breach === "lock"
                    ? t("rules.res.stopsAt", { amount: money(usd.daily) })
                    : t("rules.res.warnsAt", { amount: money(usd.daily * WARN_AT) })
              }
              inForce={inForce("breach")}
            />
          </Section>

          <Section title={t("rules.section.trade")} body={t("rules.section.tradeBody")}>
            <Line
              label={t("rules.tradeLoss")}
              help="rules.help.tradeLoss"
              of="rules.line.tradeLoss"
              slots={{
                pct: number(
                  t("rules.tradeLoss"),
                  draft.tradeLoss.pct,
                  (pct) => set({ tradeLoss: { ...draft.tradeLoss, pct } }),
                  "%",
                ),
                mode: (
                  <Select
                    label={t("rules.tradeLoss")}
                    value={draft.tradeLoss.mode}
                    options={options(["stop", "warn"] as const, {
                      stop: "rules.pick.refuse",
                      warn: "rules.pick.warnAbout",
                    })}
                    onChange={(mode) => set({ tradeLoss: { ...draft.tradeLoss, mode } })}
                  />
                ),
              }}
              comesTo={t("rules.res.aTrade", { amount: money(usd.tradeLoss) })}
              inForce={inForce("tradeLoss")}
            />
            <Line
              label={t("rules.label.position")}
              help="rules.help.position"
              of="rules.line.position"
              slots={{
                amount: number(
                  t("rules.label.position"),
                  draft.position.usd,
                  (v) => set({ position: { ...draft.position, usd: v } }),
                  "USD",
                ),
              }}
              comesTo={t("rules.res.margin", {
                amount: money(draft.position.usd / (draft.position.leverage || 1)),
                leverage: draft.position.leverage || 1,
              })}
              inForce={inForce("position")}
            />
            <Line
              label={t("rules.label.leverage")}
              help="rules.help.leverage"
              of="rules.line.leverage"
              slots={{
                factor: number(
                  t("rules.label.leverage"),
                  draft.position.leverage,
                  (leverage) => set({ position: { ...draft.position, leverage } }),
                  "×",
                ),
              }}
              comesTo={t("rules.res.total", {
                amount: money(challenge.size * draft.position.leverage),
              })}
              inForce={inForce("leverage")}
            />
            <Line
              label={t("rules.tradesPerDay")}
              help="rules.help.tradesPerDay"
              of="rules.line.trades"
              slots={{
                count: number(
                  t("rules.tradesPerDay"),
                  draft.tradesPerDay,
                  (tradesPerDay) => set({ tradesPerDay }),
                  t("rules.unit.trades"),
                  { whole: true },
                ),
              }}
              comesTo={status && t("rules.res.taken", { count: status.tradesToday })}
              inForce={inForce("tradesPerDay")}
            />
          </Section>

          <Section title={t("rules.section.when")} body={t("rules.section.whenBody")}>
            <Line
              label={t("rules.hours")}
              help="rules.help.hours"
              of="rules.line.hours"
              slots={{
                days: (
                  <Select
                    label={t("rules.hours")}
                    value={draft.hours.days}
                    options={options(HOUR_DAYS, DAYS_TEXT)}
                    onChange={(days) => set({ hours: { ...draft.hours, days } })}
                  />
                ),
                from: time("from"),
                to: time("to"),
              }}
              comesTo={sameClock ? undefined : t("rules.res.local", local)}
              inForce={inForce("hours")}
            />
            <Line
              label={t("rules.news")}
              help="rules.help.news"
              of="rules.line.news"
              slots={{
                minutes: number(
                  t("rules.news"),
                  draft.news.minutes,
                  (minutes) => set({ news: { ...draft.news, minutes } }),
                  min,
                  { whole: true, disabled: !draft.news.on },
                ),
              }}
              comesTo={
                status?.news && draft.news.on
                  ? t("rules.res.nextNews", {
                      title: status.news.title,
                      time: clockTime(status.news.at),
                    })
                  : undefined
              }
              inForce={inForce("news")}
              on={draft.news.on}
              onSwitch={(on) => set({ news: { ...draft.news, on } })}
            />
            <Line
              label={t("rules.noBots")}
              help="rules.help.noBots"
              of="rules.line.noBots"
              inForce={inForce("noBots")}
              on={draft.noBots}
              onSwitch={(noBots) => set({ noBots })}
            />
          </Section>

          <Section title={t("rules.section.after")} body={t("rules.section.afterBody")}>
            <Line
              label={t("rules.coolOffShort")}
              help="rules.help.coolOff"
              of="rules.line.coolOff"
              slots={{
                losses: number(
                  t("rules.coolOffLosses"),
                  draft.coolOff.losses,
                  (losses) => set({ coolOff: { ...draft.coolOff, losses } }),
                  t("rules.unit.losses"),
                  { whole: true },
                ),
                minutes: number(
                  t("rules.coolOffMinutes"),
                  draft.coolOff.minutes,
                  (minutes) => set({ coolOff: { ...draft.coolOff, minutes } }),
                  min,
                  { whole: true },
                ),
              }}
              inForce={inForce("coolOff")}
            />
            <Line
              label={t("rules.revenge")}
              help="rules.help.revenge"
              of="rules.line.revenge"
              slots={{
                minutes: number(
                  t("rules.reentryWithin"),
                  tilt.revenge.minutes,
                  (minutes) => setTilt({ revenge: { ...tilt.revenge, minutes } }),
                  min,
                  { whole: true, disabled: !tilt.revenge.on },
                ),
                mode: (
                  <Select
                    label={t("rules.revenge")}
                    value={tilt.revenge.mode}
                    options={options(["warn", "coolOff"] as const, {
                      warn: "rules.pick.warnMe",
                      coolOff: "rules.pick.refuseIt",
                    })}
                    onChange={(mode) => setTilt({ revenge: { ...tilt.revenge, mode } })}
                  />
                ),
              }}
              inForce={inForce("revenge")}
              on={tilt.revenge.on}
              onSwitch={(on) => setTilt({ revenge: { ...tilt.revenge, on } })}
            />
            <Line
              label={t("rules.sizeCreepShort")}
              help="rules.help.sizeCreep"
              of="rules.line.sizeCreep"
              slots={{
                factor: number(
                  t("rules.sizeCreepShort"),
                  tilt.sizeCreep.factor,
                  (factor) => setTilt({ sizeCreep: { ...tilt.sizeCreep, factor } }),
                  "×",
                  { disabled: !tilt.sizeCreep.on },
                ),
              }}
              inForce={inForce("sizeCreep")}
              on={tilt.sizeCreep.on}
              onSwitch={(on) => setTilt({ sizeCreep: { ...tilt.sizeCreep, on } })}
            />
            <Line
              label={t("rules.overtrading")}
              help="rules.help.overtrading"
              of="rules.line.overtrading"
              slots={{
                factor: number(
                  t("rules.overtrading"),
                  tilt.overtrading.factor,
                  (factor) => setTilt({ overtrading: { ...tilt.overtrading, factor } }),
                  "×",
                  { disabled: !tilt.overtrading.on },
                ),
              }}
              inForce={inForce("overtrading")}
              on={tilt.overtrading.on}
              onSwitch={(on) => setTilt({ overtrading: { ...tilt.overtrading, on } })}
            />
          </Section>

          {hasTarget(draft.preset) && (
            <Section title={t("rules.section.goal")} body={t("rules.section.goalBody")}>
              <Line
                label={t("rules.target")}
                help="rules.help.target"
                of="rules.line.target"
                slots={{
                  pct: number(
                    t("rules.target"),
                    challenge.targetPct,
                    (targetPct) => setChallenge({ targetPct }),
                    "%",
                  ),
                }}
                comesTo={t("rules.res.equity", { amount: money(challenge.size + usd.target) })}
                inForce={inForce("target")}
              />
              <Line
                label={t("rules.tradingDaysRange")}
                help="rules.help.days"
                of="rules.line.days"
                slots={{
                  min: number(
                    t("rules.minDays"),
                    challenge.minDays,
                    (minDays) => setChallenge({ minDays }),
                    t("rules.days"),
                    { whole: true },
                  ),
                  max: number(
                    t("rules.maxDaysLabel"),
                    challenge.maxDays,
                    (maxDays) => setChallenge({ maxDays }),
                    t("rules.days"),
                    { whole: true },
                  ),
                }}
                comesTo={challenge.maxDays > 0 ? undefined : t("rules.start.noDays")}
                inForce={inForce("days")}
              />
            </Section>
          )}
        </div>

        <aside className="rules-aside">
          {challenge.size > 0 && (
            <section className="rules-panel">
              <h3>{t("rules.allow.title")}</h3>
              <AllowLadder rules={draft} />
            </section>
          )}
          {/* What saving does: at once, or at 00:00 UTC, and what changes. */}
          <section className="rules-panel rules-saving">
            <div aria-live="polite">
              {inForceRules && (changes.length > 0 || turnsOff) ? (
                <>
                  <h3>
                    {changes.length + (turnsOff ? 1 : 0) === 1
                      ? t("rules.saving.one")
                      : t("rules.saving.many", { count: changes.length + (turnsOff ? 1 : 0) })}
                  </h3>
                  <ul className="rules-saving-list">
                    {turnsOff && (
                      <li data-looser>
                        <LuLockOpen size={15} aria-hidden />
                        <div>
                          <strong>{t("rules.saving.off")}</strong>
                          <p>{t("rules.saving.looser")}</p>
                        </div>
                      </li>
                    )}
                    {changes.map((c) => {
                      const from = fieldValue(c.field, inForceRules);
                      const to = fieldValue(c.field, draft);
                      return (
                        <li key={c.field} data-looser={c.looser || undefined}>
                          {c.looser ? (
                            <LuLockOpen size={15} aria-hidden />
                          ) : (
                            <LuLock size={15} aria-hidden />
                          )}
                          <div>
                            <strong>
                              {fieldLabel(c.field)}
                              {from !== to && <span> {t("rules.saving.from", { from, to })}</span>}
                            </strong>
                            <p>
                              {t(
                                c.looser
                                  ? "rules.saving.looser"
                                  : waits
                                    ? "rules.saving.tighterWaits"
                                    : "rules.saving.tighter",
                              )}
                            </p>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="rules-saving-note">
                    {waits ? t("rules.saving.waits", { time: untilStart }) : t("rules.saving.now")}
                    {changed.has("start") && ` ${t("rules.change.restart")}`}
                  </p>
                </>
              ) : (
                <>
                  <h3>{t(saved && !edited ? "rules.saving.none" : "rules.saving.new")}</h3>
                  <p className="rules-saving-note">
                    {t(
                      saved && !edited
                        ? "rules.saving.noneBody"
                        : on
                          ? "rules.saving.newBody"
                          : "rules.saving.newOffBody",
                    )}
                  </p>
                </>
              )}
              {failed && (
                <p className="rules-saving-failed" role="alert">
                  {failed}
                </p>
              )}
            </div>
            <button
              type="button"
              className="rules-button rules-primary"
              disabled={saving || (saved && !edited)}
              onClick={() => void save()}
            >
              {t(waits ? "rules.saving.later" : "rules.save")}
            </button>
            <button type="button" className="rules-button" onClick={onCancel}>
              {t(edited ? "rules.saving.discard" : "protect.cancel")}
            </button>
          </section>
        </aside>
      </div>
    </div>
  );
}
