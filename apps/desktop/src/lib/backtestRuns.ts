import { cloudClient } from "../api/cloudClient";
import type { Part } from "./backtestLab";

/**
 * Each strategy's last backtest, kept in PewterDesk Cloud (`backtest_runs`,
 * behind the Plan page's sign-in) so its results are there after a restart.
 * One run per strategy: a new one replaces it, and deleting the strategy
 * deletes it. A run is public market data and the engine's arithmetic over
 * it - no account, no key. Signed out, results last while the app runs.
 */

export interface SavedRun {
  /** When it ran, ms. */
  at: number;
  /** The strategy's version it ran: an older one marks the results stale. */
  version: number;
  parts: Part[];
}

/** A stored value as a run, or undefined when it isn't one (an older shape, damage). */
export function asSavedRun(v: unknown): SavedRun | undefined {
  if (typeof v !== "object" || v === null) return undefined;
  const { at, version, parts } = v as Record<string, unknown>;
  if (typeof at !== "number" || typeof version !== "number" || !Array.isArray(parts)) {
    return undefined;
  }
  if (parts.length === 0) return undefined;
  const ok = parts.every((p: unknown) => {
    if (typeof p !== "object" || p === null) return false;
    const { market, run } = p as Record<string, unknown>;
    if (typeof market !== "string" || typeof run !== "object" || run === null) return false;
    const r = run as Record<string, unknown>;
    return (
      Array.isArray(r.bars) &&
      Array.isArray(r.trades) &&
      Array.isArray(r.equity) &&
      Array.isArray(r.buyHold) &&
      typeof r.holdOutFrom === "number"
    );
  });
  return ok ? { at, version, parts: parts as Part[] } : undefined;
}

/** A strategy's kept run, or undefined when there's none (or it can't be read). */
export async function loadRun(id: string): Promise<SavedRun | undefined> {
  return asSavedRun(await cloudClient.backtestRun(id));
}

export const saveRun = (id: string, run: SavedRun) => cloudClient.putBacktestRun(id, run);

export const deleteRun = (id: string) => cloudClient.removeBacktestRun(id);
