import type { CandleInterval, Market } from "@pewterdesk/core";
import { type ReactNode, useState } from "react";
import { LuPlus, LuX } from "react-icons/lu";
import { t } from "../../i18n";
import { INTERVAL_MS } from "../../lib/chart";
import { type PickedColor, readColor, writeColor } from "../../lib/chartColors";
import {
  LONGER,
  LONGER_INTERVALS,
  longerFor,
  NAKED,
  NAKED_BACKS,
  SESSION_BAR,
  SESSION_MAX,
  SESSIONS,
} from "../../lib/chartLevels";
import {
  type FlowTools,
  KEY_PARTS,
  type KeyPart,
  keyOnEvery,
  keySameOnEvery,
  type LevelPart,
  withKeyPart,
} from "../../lib/flowTools";
import { isNewFeature, type NewFeature } from "../../lib/newFeatures";
import { NewTag } from "../common/NewTag";
import { Switch } from "../common/Switch";
import { ColorPicker } from "./ChartColors";
import { PART_LOOK, SESSION_FILL, SESSION_HUE } from "./ChartLevelsLayer";
import { CompareDialog } from "./CompareDialog";

// The Order flow menu's Levels tab: what the chart marks by itself from its
// candles, and the markets drawn over it. It sets what the chart draws and
// nothing else.

export const LEVELS = [
  "keyLevels",
  "sessions",
  "opening",
  "naked",
  "gaps",
  "swings",
  "longer",
] as const satisfies readonly (keyof FlowTools)[];
export const LEVEL_FEATURE: Record<(typeof LEVELS)[number], NewFeature> = {
  keyLevels: "levels.key",
  sessions: "levels.sessions",
  opening: "levels.opening",
  naked: "levels.naked",
  gaps: "levels.gaps",
  swings: "levels.swings",
  longer: "levels.longer",
};

/** Whether a level is on, and not hidden whole on `interval`. */
export const levelShows = (
  tools: FlowTools,
  id: (typeof LEVELS)[number],
  interval: CandleInterval,
) =>
  tools[id] &&
  (id !== "sessions" || INTERVAL_MS[interval] / 1000 <= SESSION_MAX) &&
  (id !== "keyLevels" || (tools.keyHidden[interval]?.length ?? 0) < KEY_PARTS.length);

interface LevelsViewProps {
  tools: FlowTools;
  onTools: (tools: FlowTools) => void;
  interval: CandleInterval;
  market: Market;
  markets: readonly Market[];
  converted: boolean;
}

export function LevelsView({
  tools,
  onTools,
  interval,
  market,
  markets,
  converted,
}: LevelsViewProps) {
  const seconds = INTERVAL_MS[interval] / 1000;
  const turn = (id: (typeof LEVELS)[number], on: boolean) => {
    onTools({ ...tools, [id]: on });
  };
  const auto = longerFor(seconds);
  /** Why a tool that's on draws nothing on these candles. */
  const note = (id: (typeof LEVELS)[number]) => {
    if (!tools[id]) return undefined;
    if (id === "opening" && seconds > SESSION_BAR) return t("flow.levels.tooLong");
    if (id === "sessions" && seconds > SESSION_MAX) return t("flow.sessions.tooLong");
    const by = tools.longerBy === "auto" ? auto : tools.longerBy;
    if (id === "longer" && (!by || LONGER[by] <= seconds)) return t("flow.longer.tooShort");
    return undefined;
  };
  return (
    <>
      {converted && <p className="pd-flow-status">{t("flow.converted")}</p>}
      {LEVELS.map((id) => (
        <div key={id} className="pd-flow-tool">
          <div className="pd-flow-text">
            <span className="pd-flow-name">
              {t(`flow.${id}`)}
              {isNewFeature(LEVEL_FEATURE[id]) && <NewTag />}
            </span>
            <small>{t(`flow.${id}.what`)}</small>
          </div>
          <Switch checked={tools[id]} onChange={(on) => turn(id, on)} label={t(`flow.${id}`)} />
          {tools[id] && (
            <div className="pd-flow-options">
              {id === "naked" && <NakedOptions tools={tools} onTools={onTools} />}
              {id === "longer" && (
                <fieldset className="pd-segmented" aria-label={t("flow.longer.by")}>
                  {(["auto", ...LONGER_INTERVALS] as const).map((by) => (
                    <label key={by} data-checked={tools.longerBy === by || undefined}>
                      <input
                        type="radio"
                        name="flow-longer"
                        checked={tools.longerBy === by}
                        onChange={() => onTools({ ...tools, longerBy: by })}
                      />
                      {by === "auto" ? t("flow.longer.auto") : by}
                    </label>
                  ))}
                </fieldset>
              )}
              {id === "keyLevels" ? (
                <KeyOptions tools={tools} onTools={onTools} interval={interval} />
              ) : (
                <LevelColorsRow id={id} tools={tools} onTools={onTools} />
              )}
            </div>
          )}
          {note(id) && <p className="pd-flow-note">{note(id)}</p>}
        </div>
      ))}
      <Compare tools={tools} onTools={onTools} market={market} markets={markets} />
    </>
  );
}

/** Any colour the browser draws, as the picker's hex. */
function hexOf(color: string): string {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return "#000000";
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return readColor(`rgb(${r},${g},${b})`).hex;
}

/** The menu scrolls, and the picker opens near its foot. */
const intoView = (el: HTMLElement | null) => el?.scrollIntoView({ block: "nearest" });

interface Part<Id> {
  id: Id;
  name: string;
  /** Its colour and opacity until the trader picks one. */
  css: string;
  alpha: number;
}

/** A swatch for each part of a level; one pressed opens the picker under them. */
function ColorRow<Id extends string>({
  parts,
  colors,
  onColors,
  beside,
}: {
  parts: readonly Part<Id>[];
  colors: Readonly<Partial<Record<Id, string>>>;
  onColors: (colors: Partial<Record<Id, string>>) => void;
  /** Puts each part on a line of its own, with this at its end. */
  beside?: (part: Part<Id>) => ReactNode;
}) {
  const [open, setOpen] = useState<{ id: Id; value: PickedColor }>();
  const press = (part: Part<Id>, button: HTMLElement) => {
    if (open?.id === part.id) return setOpen(undefined);
    const picked = colors[part.id];
    const shown = getComputedStyle(button.firstElementChild as HTMLElement).backgroundColor;
    setOpen({
      id: part.id,
      value: picked ? readColor(picked) : { hex: hexOf(shown), alpha: part.alpha },
    });
  };
  return (
    <>
      <div className="pd-level-colors" data-lines={beside ? "" : undefined}>
        {parts.map((part) => {
          const picked = colors[part.id];
          const swatch = (
            <button
              key={part.id}
              type="button"
              aria-expanded={open?.id === part.id}
              aria-label={t("flow.levels.color", { name: part.name })}
              onClick={(e) => press(part, e.currentTarget)}
            >
              <span style={{ backgroundColor: picked ? readColor(picked).hex : part.css }} />
              {part.name}
            </button>
          );
          if (!beside) return swatch;
          return (
            <div key={part.id} className="pd-level-line">
              {swatch}
              {beside(part)}
            </div>
          );
        })}
        {parts.some((part) => colors[part.id]) && (
          <button
            type="button"
            className="pd-level-reset"
            onClick={() => {
              setOpen(undefined);
              const rest = { ...colors };
              for (const part of parts) delete rest[part.id];
              onColors(rest);
            }}
          >
            {t("flow.levels.reset")}
          </button>
        )}
      </div>
      {open && (
        <div className="pd-level-picker" ref={intoView}>
          <ColorPicker
            value={open.value}
            onChange={(value) => {
              setOpen({ ...open, value });
              onColors({ ...colors, [open.id]: writeColor(value) });
            }}
          />
        </div>
      )}
    </>
  );
}

/** The parts of each level that take a colour; the sessions keep their own, the key levels are `KeyOptions`'. */
const PARTS: Record<
  Exclude<(typeof LEVELS)[number], "sessions" | "keyLevels">,
  readonly LevelPart[]
> = {
  opening: ["opening"],
  naked: ["nakedPoc", "nakedValue"],
  gaps: ["gapUp", "gapDown"],
  swings: ["swing", "swingPoc"],
  longer: ["longerUp", "longerDown"],
};

function LevelColorsRow({
  id,
  tools,
  onTools,
}: { id: Exclude<(typeof LEVELS)[number], "keyLevels"> } & Pick<
  LevelsViewProps,
  "tools" | "onTools"
>) {
  if (id === "sessions") {
    return (
      <ColorRow
        parts={SESSIONS.map((s) => ({
          id: s.id,
          name: t(`flow.session.${s.id}`),
          css: `oklch(var(--pd-tag-l) var(--pd-tag-c) ${SESSION_HUE[s.id]})`,
          alpha: SESSION_FILL,
        }))}
        colors={tools.sessionColors}
        onColors={(sessionColors) => onTools({ ...tools, sessionColors })}
      />
    );
  }
  return (
    <ColorRow
      parts={PARTS[id]
        .filter((part) => part !== "nakedValue" || tools.nakedValue)
        .map((part) => ({ id: part, name: t(`flow.part.${part}`), ...PART_LOOK[part] }))}
      colors={tools.levelColors}
      onColors={(levelColors) => onTools({ ...tools, levelColors })}
    />
  );
}

const KEY_NAME = {
  day: "flow.key.day",
  week: "flow.key.week",
  month: "flow.key.month",
} as const satisfies Record<KeyPart, string>;

/** Each key level's colour, and whether it shows on the timeframe on screen. */
function KeyOptions({
  tools,
  onTools,
  interval,
}: Pick<LevelsViewProps, "tools" | "onTools" | "interval">) {
  const { keyHidden } = tools;
  return (
    <>
      <div className="pd-level-head">
        <span>
          {t("flow.key.color")}
          {isNewFeature("levels.keyOn") && <NewTag />}
        </span>
        <span>{t("flow.key.on", { interval })}</span>
      </div>
      <ColorRow
        parts={KEY_PARTS.map((part) => ({
          id: part,
          name: t(KEY_NAME[part]),
          ...PART_LOOK[part],
        }))}
        colors={tools.levelColors}
        onColors={(levelColors) => onTools({ ...tools, levelColors })}
        beside={({ id, name }) => (
          <Switch
            checked={!keyHidden[interval]?.includes(id)}
            onChange={(show) =>
              onTools({ ...tools, keyHidden: withKeyPart(keyHidden, interval, id, show) })
            }
            label={t("flow.key.show", { name, interval })}
          />
        )}
      />
      {keySameOnEvery(keyHidden) ? (
        <p className="pd-level-hint">{t("flow.key.each")}</p>
      ) : (
        <button
          type="button"
          className="pd-flow-load"
          onClick={() => onTools({ ...tools, keyHidden: keyOnEvery(keyHidden, interval) })}
        >
          {t("flow.key.every")}
        </button>
      )}
    </>
  );
}

/** How far back the naked levels go, and which of them. */
function NakedOptions({ tools, onTools }: Pick<LevelsViewProps, "tools" | "onTools">) {
  const { blocks } = NAKED[tools.nakedBack];
  return (
    <>
      <fieldset className="pd-segmented" aria-label={t("flow.naked.back")}>
        {NAKED_BACKS.map((back) => (
          <label key={back} data-checked={tools.nakedBack === back || undefined}>
            <input
              type="radio"
              name="flow-naked"
              checked={tools.nakedBack === back}
              onChange={() => onTools({ ...tools, nakedBack: back })}
            />
            {t(`flow.naked.back.${back}`)}
          </label>
        ))}
      </fieldset>
      <p className="pd-level-hint">
        {tools.nakedBack === "4h"
          ? t("flow.naked.fromHours")
          : tools.nakedBack === "1d"
            ? t("flow.naked.fromDay")
            : t("flow.naked.fromDays", { count: blocks })}
      </p>
      <div className="pd-level-option">
        <span>{t("flow.naked.value")}</span>
        <Switch
          checked={tools.nakedValue}
          onChange={(nakedValue) => onTools({ ...tools, nakedValue })}
          label={t("flow.naked.value")}
        />
      </div>
    </>
  );
}

function Compare({
  tools,
  onTools,
  market,
  markets,
}: Pick<LevelsViewProps, "tools" | "onTools" | "market" | "markets">) {
  const [searching, setSearching] = useState(false);
  const toggle = (id: string) => {
    const { compare } = tools;
    onTools({
      ...tools,
      compare: compare.includes(id) ? compare.filter((c) => c !== id) : [...compare, id],
    });
  };
  return (
    <div className="pd-flow-tool">
      <div className="pd-flow-text">
        <span className="pd-flow-name">
          {t("flow.compare")}
          {isNewFeature("levels.compare") && <NewTag />}
        </span>
        <small>{t("flow.compare.what")}</small>
      </div>
      <div className="pd-flow-options">
        {tools.compare.length > 0 && (
          <ul className="pd-flow-chips">
            {tools.compare.map((id) => {
              const name = markets.find((m) => m.id === id)?.symbol ?? id;
              return (
                <li key={id}>
                  {name}
                  <button
                    type="button"
                    aria-label={t("flow.compare.remove", { market: name })}
                    title={t("flow.compare.remove", { market: name })}
                    onClick={() => toggle(id)}
                  >
                    <LuX size={12} aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <button
          type="button"
          className="pd-flow-load pd-flow-add"
          aria-haspopup="dialog"
          onClick={() => setSearching(true)}
        >
          <LuPlus size={14} aria-hidden />
          {t("flow.compare.add")}
        </button>
        {searching && (
          <CompareDialog
            markets={markets}
            market={market}
            picked={tools.compare}
            onToggle={toggle}
            onClose={() => setSearching(false)}
          />
        )}
      </div>
    </div>
  );
}
