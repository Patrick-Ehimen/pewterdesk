import { formatNumber, isNewFeature, type MessageKey, NewTag, t } from "@pewterdesk/ui";
import { type CSSProperties, type ReactNode, useState } from "react";
import {
  type Challenge,
  DEFAULT_RULES,
  type MaxKind,
  PRESET_TERMS,
  PRESETS,
  type Preset,
  SECOND_TARGET,
} from "../../lib/tradingRules";
import { money, NumberField, Sentence } from "./parts";
import { PRESET_NAME } from "./presets";

const PRESET_DESC: Record<Preset, MessageKey> = {
  classic: "rules.preset.classicDesc",
  oneStep: "rules.preset.oneStepDesc",
  instant: "rules.preset.instantDesc",
  hyroCore: "rules.preset.hyroCoreDesc",
  own: "rules.preset.ownDesc",
};
const MAX_LINE: Record<MaxKind, MessageKey> = {
  static: "rules.start.max.static",
  intraday: "rules.start.max.intraday",
  eod: "rules.start.max.eod",
};

/** One scale for them all: from just over the highest target to under the lowest floor. */
const TOP = 12;
const BOTTOM = -12.5;
const at = (pct: number) => `${((TOP - pct) / (TOP - BOTTOM)) * 100}%`;
const band = (from: number, to: number): CSSProperties => ({
  top: at(from),
  height: `${((from - to) / (TOP - BOTTOM)) * 100}%`,
});

/** How long a preset takes, or asks for, in a line. */
function daysText(preset: Preset): string {
  const { minDays } = PRESET_TERMS[preset];
  if (preset === "own") return t("rules.start.youSet");
  if (preset === "instant") return t("rules.start.payoutDays");
  return t(preset in SECOND_TARGET ? "rules.start.minDaysPhase" : "rules.start.minDays", {
    min: minDays,
  });
}

/** A preset's target, daily limit and floor, drawn against the starting size. */
function Shape({ preset, size }: { preset: Preset; size?: number }) {
  const terms: Omit<Challenge, "size"> = PRESET_TERMS[preset];
  const mine = preset === "own";
  const then = SECOND_TARGET[preset];
  return (
    <div className="rules-shape">
      {terms.targetPct > 0 ? (
        <>
          <i data-band="target" style={band(terms.targetPct, 0)} />
          <p data-line="target" style={{ top: at(terms.targetPct) }}>
            {then === undefined
              ? t("rules.start.target", { pct: terms.targetPct })
              : t("rules.start.targetThen", { pct: terms.targetPct, then })}
          </p>
        </>
      ) : (
        <p style={{ top: at(8) }}>{t("rules.start.noTarget")}</p>
      )}
      {mine ? (
        <>
          <p data-line="yours" style={{ top: at(-4) }}>
            {t("rules.start.yourDaily")}
          </p>
          <p data-line="yours" style={{ top: at(-8) }}>
            {t("rules.start.yourMax")}
          </p>
        </>
      ) : (
        <>
          <i data-band="day" style={band(0, -terms.dailyPct)} />
          <p data-line="day" style={{ top: at(-terms.dailyPct) }}>
            {t("rules.start.daily", { pct: terms.dailyPct })}
          </p>
          <i data-band="account" className="rules-hatch" style={band(-terms.maxPct, BOTTOM)} />
          <p data-line="account" style={{ top: at(-terms.maxPct) }}>
            {t(MAX_LINE[terms.maxKind], { pct: terms.maxPct })}
          </p>
        </>
      )}
      <p data-line="size" style={{ top: at(0) }}>
        {size !== undefined && t("rules.start.size", { size: formatNumber(size, 0) })}
      </p>
    </div>
  );
}

interface RulesStartProps {
  /** The venue's name, and its logo. */
  venue: string;
  logo: ReactNode;
  /** Whether an account is connected on it, to set rules for. */
  connected: boolean;
  /** That account's equity, to start the account size from. */
  equity?: number;
  /** Goes on to the editor, from a preset. */
  onPick: (preset: Preset, size: number) => void;
  onConnect: () => void;
}

/**
 * An account with no rules yet: the presets side by side, drawn to one scale
 * so the stricter one looks it, and the way into the editor from each.
 */
export function RulesStart({ venue, logo, connected, equity, onPick, onConnect }: RulesStartProps) {
  const [typed, setTyped] = useState<number>();
  const size =
    typed ??
    (equity !== undefined && equity >= 1 ? Math.round(equity) : DEFAULT_RULES.challenge.size);
  // The preset the pointer or the keyboard is on stands out; the first to begin with.
  const [lit, setLit] = useState<Preset>("classic");
  return (
    <div className="rules-start">
      <header className="rules-start-head">
        <h2>{t("rules.start.title")}</h2>
        <p>{t("rules.start.body")}</p>
        {connected ? (
          <div className="rules-start-for">
            <Sentence
              of="rules.start.for"
              slots={{
                account: (
                  <strong className="rules-start-account">
                    {logo}
                    {venue}
                  </strong>
                ),
                size: (
                  <NumberField
                    inline
                    label={t("rules.accountSize")}
                    value={size}
                    unit="USD"
                    onChange={setTyped}
                  />
                ),
              }}
            />
            {typed !== undefined && equity !== undefined && Math.round(equity) !== typed && (
              <button type="button" className="rules-link" onClick={() => setTyped(undefined)}>
                {t("rules.useEquity", { equity: money(equity) })}
              </button>
            )}
          </div>
        ) : (
          <div className="rules-start-for">
            {t("rules.start.connect", { venue })}
            <button type="button" className="rules-button rules-primary" onClick={onConnect}>
              {t("rules.start.connectButton", { venue })}
            </button>
          </div>
        )}
      </header>
      <div className="rules-shapes">
        {PRESETS.map((preset, i) => {
          const own = preset === "own";
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: only lights the preset; its button is the control
            <section
              key={preset}
              className="rules-panel"
              data-lit={(connected && lit === preset) || undefined}
              onPointerEnter={() => setLit(preset)}
              onFocus={() => setLit(preset)}
            >
              <Shape preset={preset} size={i === 0 && connected ? size : undefined} />
              <div className="rules-shape-text">
                <h3>
                  {t(PRESET_NAME[preset])}{" "}
                  {preset === "hyroCore" && isNewFeature("rules.hyroCore") && <NewTag />}
                </h3>
                <p>{t(PRESET_DESC[preset])}</p>
                <p>{daysText(preset)}</p>
                {connected && (
                  <button
                    type="button"
                    className={`rules-button ${lit === preset ? "rules-primary" : ""}`}
                    disabled={size <= 0}
                    onClick={() => onPick(preset, size)}
                  >
                    {own
                      ? t("rules.start.useOwn")
                      : t("rules.start.use", { preset: t(PRESET_NAME[preset]) })}
                  </button>
                )}
              </div>
            </section>
          );
        })}
      </div>
      <footer className="rules-foot">{t("rules.start.note")}</footer>
    </div>
  );
}
