import type { Market } from "@pewterdesk/core";
import { venueClient } from "../api/venueClient";

let list: Promise<Market[]> | undefined;

/** Binance's markets, read once; again after a failure. */
export function binanceMarkets(): Promise<Market[]> {
  list ??= venueClient.markets("binance").catch((e) => {
    list = undefined;
    throw e;
  });
  return list;
}
