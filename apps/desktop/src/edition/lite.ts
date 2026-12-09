// The lite edition's stand-ins for what it leaves out (`full.ts` has the
// real ones). Vite points `@pd/locked` here in a lite build, so none of the
// features' code is in it: only these, typed as the real ones (the types are
// erased), each rendering nothing, holding nothing or refusing. Nothing here
// is reached in practice: the pages and panels are locked (`lib/edition.ts`).
import { t } from "@pewterdesk/ui";
import type * as Full from "./full";

export type { PlanTarget } from "./full";

/** A page or panel that isn't in this build. */
function Nothing(): null {
  return null;
}
const nothing = <T>() => Nothing as unknown as T;
const refused = () => Promise.reject(new Error(t("edition.lockedHint")));
const unreachable = (): never => {
  throw new Error(t("edition.lockedHint"));
};

export const BacktestPage = nothing<typeof Full.BacktestPage>();
export const IdeaChartChip = nothing<typeof Full.IdeaChartChip>();
export const IdeasPage = nothing<typeof Full.IdeasPage>();
export const AiPage = nothing<typeof Full.AiPage>();
export const AlgoChartChips = nothing<typeof Full.AlgoChartChips>();
export const AlgosPanel = nothing<typeof Full.AlgosPanel>();
export const IdeasPanel = nothing<typeof Full.IdeasPanel>();
export const PlanPage = nothing<typeof Full.PlanPage>();

// Only ever called with an idea, and there are none here.
export const ideaAnalysis: typeof Full.ideaAnalysis = unreachable;
export const ideaPreset: typeof Full.ideaPreset = unreachable;

const NO_ALGOS: [] = [];
/** No algos: none run, and starting or halting one is refused. */
export const useAlgos: typeof Full.useAlgos = () => ({
  algos: NO_ALGOS,
  history: NO_ALGOS,
  loadHistory: () => {},
  start: refused,
  halt: refused,
  pause: refused,
  resume: refused,
  stop: refused,
});

export const useBotNotices: typeof Full.useBotNotices = () => {};
export const useIdeaAlerts: typeof Full.useIdeaAlerts = () => {};

const NO_IDEAS: [] = [];
/** No ideas: none are read, and saving one is refused. */
export const useIdeas: typeof Full.useIdeas = () => ({
  ideas: NO_IDEAS,
  load: { state: "ready" },
  saveError: undefined,
  save: unreachable,
  remove: unreachable,
});
