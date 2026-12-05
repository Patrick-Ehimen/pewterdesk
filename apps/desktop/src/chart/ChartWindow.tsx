import type { VenueId } from "@pewterdesk/core";
import {
  type DrawnChartsNav,
  EmptyState,
  Toasts,
  TokenIconProvider,
  t,
  toast,
} from "@pewterdesk/ui";
import { isTauri } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { useEffect, useMemo, useState } from "react";
import { Cell, useVenueData } from "../components/pages/MultiChartPage";
import { peekSavedIcon } from "../lib/iconCache";
import { loadIcon } from "../lib/loadIcon";
import { loadMultiChart, popoutCell } from "../lib/multiChart";
import { isVenue, VENUES } from "../lib/venues";

/**
 * One chart in a window of its own, popped out of the Multi-chart page
 * (`chart_window.rs`): the market its address names, with its own timeframe,
 * style, indicators and settings. A chart only - nothing here places an order.
 */
export function ChartWindow() {
  const [cell, setCell] = useState(() => popoutCell(location.hash));
  // The Multi-chart page's starred timeframes and chart types, as they were
  // when it opened; they're starred and unstarred on the page.
  const [favorites] = useState(loadMultiChart);
  const data = useVenueData(cell?.venue ?? "bybit", cell !== undefined);
  const markets = data.markets ?? [];
  const symbol = markets.find((m) => m.id === cell?.market)?.symbol ?? cell?.market;
  const venue = cell && VENUES[cell.venue].label;
  const interval = cell?.interval;

  // A chart picked from the toolbar's list of those with drawings: this
  // window shows it instead. The library keeps the market in upper case, so
  // it's matched to the venue's own id once that venue's markets are in.
  const [pick, setPick] = useState<{ venue: VenueId; market: string }>();
  const picked = useVenueData(pick?.venue ?? "bybit", pick !== undefined).markets;
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the pick's markets arrive
  useEffect(() => {
    if (!pick || !picked || !cell) return;
    const wanted = pick.market.toUpperCase();
    const found = picked.find((m) => m.id.toUpperCase() === wanted);
    if (found) setCell({ ...cell, venue: pick.venue, market: found.id });
    else toast({ title: t("chart.drawnGone", { market: pick.market }) });
    setPick(undefined);
  }, [pick, picked]);
  const drawn = useMemo<DrawnChartsNav>(
    () => ({
      venueName: (id) => (isVenue(id) ? VENUES[id].label : id),
      onOpen: (id, market) => {
        if (isVenue(id)) setPick({ venue: id, market });
      },
    }),
    [],
  );

  // The window is named after what it shows, to tell several apart.
  useEffect(() => {
    if (!symbol || !isTauri()) return;
    void getCurrentWindow()
      .setTitle(`${symbol} · ${interval} · ${venue}`)
      .catch(() => {});
  }, [symbol, interval, venue]);

  if (!cell) {
    return (
      <div className="chart-window">
        <EmptyState>{t("chart.empty")}</EmptyState>
      </div>
    );
  }
  const change = (next: Partial<typeof cell>) => setCell({ ...cell, ...next });
  return (
    <TokenIconProvider load={loadIcon} peek={peekSavedIcon}>
      <div className="chart-window">
        <Cell
          cell={cell}
          markets={markets}
          summary={data.summaries?.find((s) => s.market === cell.market)}
          onMarket={(market) => change({ market })}
          onInterval={(interval) => change({ interval })}
          favoriteIntervals={favorites.favoriteIntervals}
          favoriteTypes={favorites.favoriteChartTypes}
          onLayout={(chart) => change({ chart })}
          onSettings={(settings) => change({ settings })}
          markSize={56}
          maximised
          drawn={drawn}
        />
      </div>
      <Toasts />
    </TokenIconProvider>
  );
}
