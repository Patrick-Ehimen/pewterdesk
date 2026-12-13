import type { Candle, VenueId } from "@pewterdesk/core";
import { betaTo } from "@pewterdesk/ui";
import { useEffect, useState } from "react";
import { venueClient } from "../api/venueClient";
import { BETA_HOURS } from "../lib/scenarios";

/** How long a market's week of candles is kept before it's read again. */
const KEEP_MS = 30 * 60_000;
const cache = new Map<string, { at: number; candles: Candle[] }>();

async function week(venue: VenueId, market: string): Promise<Candle[]> {
  const key = `${venue}:${market}`;
  const held = cache.get(key);
  if (held && Date.now() - held.at < KEEP_MS) return held.candles;
  const candles = await venueClient.candles(venue, market, "1h", Date.now() + 1, BETA_HOURS);
  cache.set(key, { at: Date.now(), candles });
  return candles;
}

/**
 * Each of `markets`' beta to `btc` on `venue` over the last week of hourly
 * candles, by market id, as they come in; a market whose candles can't be
 * read, or are too few, has none. With BTC's last close, for its price.
 */
export function useBetas(
  venue: VenueId,
  markets: readonly string[],
  btc: string | undefined,
): {
  betas: ReadonlyMap<string, number>;
  /** The correlation of each one's hourly returns with BTC's, by market id. */
  correlations: ReadonlyMap<string, number>;
  btcPrice?: number;
} {
  const [betas, setBetas] = useState<ReadonlyMap<string, number>>(new Map());
  const [correlations, setCorrelations] = useState<ReadonlyMap<string, number>>(new Map());
  const [btcPrice, setBtcPrice] = useState<number>();
  const key = [...new Set(markets)].sort().join("|");
  useEffect(() => {
    setBetas(new Map());
    setCorrelations(new Map());
    setBtcPrice(undefined);
    if (!btc || !key) return;
    let live = true;
    void (async () => {
      let bench: Candle[];
      try {
        bench = await week(venue, btc);
      } catch {
        return;
      }
      const last = Number(bench[bench.length - 1]?.close);
      if (live && last > 0) setBtcPrice(last);
      for (const market of key.split("|")) {
        if (!live) return;
        if (market === btc) continue;
        try {
          const b = betaTo(await week(venue, market), bench, BETA_HOURS);
          if (b && live) {
            setBetas((was) => new Map(was).set(market, b.beta));
            setCorrelations((was) => new Map(was).set(market, b.correlation));
          }
        } catch {
          // Its candles couldn't be read: it goes without a beta.
        }
      }
    })();
    return () => {
      live = false;
    };
  }, [venue, key, btc]);
  return { betas, correlations, btcPrice };
}
