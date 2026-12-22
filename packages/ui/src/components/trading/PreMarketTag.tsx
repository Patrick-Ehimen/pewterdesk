import type { Market } from "@pewterdesk/core";
import { t } from "../../i18n";

/**
 * "Pre-market" beside a market's name, for one trading before its full
 * listing (Bybit's pre-market perpetuals). A status, not an accent: pewter,
 * never brass or a market colour. Nothing for any other market.
 */
export function PreMarketTag({ market }: { market: Pick<Market, "preMarket"> | undefined }) {
  if (!market?.preMarket) return null;
  return (
    <span className="pd-premarket" title={t("market.preMarketHint")}>
      {t("market.preMarket")}
    </span>
  );
}
