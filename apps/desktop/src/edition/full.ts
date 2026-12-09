// The features the lite edition leaves out, as the full edition has them.
// The app imports them only through `@pd/locked`, which Vite points here in
// a full build and at `lite.ts` in a lite one (`vite.config.ts`), so a lite
// build doesn't contain their code at all. See `lib/edition.ts`.
export { BacktestPage } from "../components/backtest/BacktestPage";
export { IdeaChartChip } from "../components/ideas/IdeaChartChip";
export { IdeasPage } from "../components/ideas/IdeasPage";
export { ideaAnalysis, ideaPreset } from "../components/ideas/parts";
export { AiPage } from "../components/pages/AiPage";
export { AlgoChartChips, AlgosPanel } from "../components/panels/AlgosPanel";
export { IdeasPanel } from "../components/panels/IdeasPanel";
export { PlanPage, type PlanTarget } from "../components/plan/PlanPage";
export { useAlgos } from "../hooks/useAlgos";
export { useBotNotices } from "../hooks/useBotNotices";
export { useIdeaAlerts } from "../hooks/useIdeaAlerts";
export { useIdeas } from "../hooks/useIdeas";
