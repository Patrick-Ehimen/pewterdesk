// Features marked "New" for a while after they're built, so a trader can
// find what an update brought. Each is listed with the day it was built; the
// mark goes by itself `NEW_FOR_DAYS` later, whether or not it's been used.

/** A feature's id to the day it was built (UTC). Add new ones here; drop them once they've expired. */
const BUILT = {
  "flow.big": "2026-12-26",
  "flow.zones": "2026-12-26",
  "flow.auctions": "2026-12-26",
  "study.cvd": "2026-12-26",
  "command.search": "2026-12-26",
  "rules.page": "2026-12-26",
  "rules.hyroCore": "2026-12-26",
  "ai.openrouter": "2026-12-26",
  "study.delta": "2026-12-27",
  "study.cvdCandles": "2026-12-27",
  "levels.key": "2026-12-27",
  "levels.sessions": "2026-12-27",
  "levels.opening": "2026-12-27",
  "levels.naked": "2026-12-27",
  "levels.gaps": "2026-12-27",
  "levels.swings": "2026-12-27",
  "levels.longer": "2026-12-27",
  "levels.compare": "2026-12-27",
  "flow.alerts": "2026-12-27",
  "flow.replay": "2026-12-27",
  "flow.bookOn": "2026-12-27",
  "levels.keyOn": "2026-12-27",
  "backtest.delta": "2026-12-27",
  "markets.fullTabs": "2027-01-01",
  "chart.fonts": "2027-01-01",
  "dictation.whisper": "2027-01-01",
} as const;

export type NewFeature = keyof typeof BUILT;

/** How long a feature stays marked. */
export const NEW_FOR_DAYS = 30;
const DAY_MS = 86_400_000;

/** Whether a feature was built in the last `NEW_FOR_DAYS`. */
export const isNewFeature = (id: NewFeature, now: number = Date.now()): boolean =>
  now < Date.parse(BUILT[id]) + NEW_FOR_DAYS * DAY_MS;
