import type { FundingRate, VenueId } from "@pewterdesk/core";
import { dateFormat, t } from "@pewterdesk/ui/src/i18n";
import { useMemo, useState } from "react";
import { apr, num, pct } from "../lib/format";
import { useCall } from "../ui/hooks";
import { Empty, Seg, SkeletonRows, signed } from "../ui/parts";
import { intervalOf, meanRate } from "./marketMath";

// A market's funding history (design/extension 06c): the venue's own record
// (`funding_history`), as bars, with the average and what it comes to a year,
// and the payments newest first. Reads only.

export type FundingRange = "24h" | "7d" | "30d";
export const RANGE_MS: Record<FundingRange, number> = {
  "24h": 86_400_000,
  "7d": 7 * 86_400_000,
  "30d": 30 * 86_400_000,
};

const W = 400;
const H = 90;
const ROWS = 60;

/** A venue's payments on a market since `range` ago, oldest first. */
export function useFundingHistory(venue: VenueId, market: string, range: FundingRange) {
  // Asked again on a new market or range; the start is fixed for each.
  const key = `${venue}:${market}:${range}`;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the arguments
  const startTime = useMemo(() => Date.now() - RANGE_MS[range], [key]);
  const got = useCall<FundingRate[]>("funding_history", { venue, market, startTime }, key);
  const rates = useMemo(
    () =>
      got.data
        ? [...got.data].filter((r) => r.time >= startTime).sort((a, b) => a.time - b.time)
        : undefined,
    [got.data, startTime],
  );
  return { rates, failed: got.error !== undefined };
}

export function FundingHistory({
  venue,
  market,
  intervalSecs,
}: {
  venue: VenueId;
  market: string;
  /** The venue's interval for this market, for when the history is too short to tell. */
  intervalSecs: number;
}) {
  const [range, setRange] = useState<FundingRange>("7d");
  const { rates, failed } = useFundingHistory(venue, market, range);
  const every = rates ? intervalOf(rates, intervalSecs) : intervalSecs;
  const avg = rates ? meanRate(rates) : Number.NaN;
  const most = rates ? Math.max(...rates.map((r) => Math.abs(num(r.rate))), 0) || 1 : 1;
  const when = dateFormat(
    range === "24h"
      ? { hour: "2-digit", minute: "2-digit", hour12: false }
      : { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false },
  );
  const day = dateFormat({ month: "short", day: "numeric" });
  const anyNegative = rates?.some((r) => num(r.rate) < 0) ?? false;
  const zero = anyNegative ? H / 2 : H;
  const scale = anyNegative ? H / 2 : H;
  const bar = rates && rates.length > 0 ? W / rates.length : 0;

  return (
    <div className="fh">
      <div className="fh-bar">
        <Seg
          label={t("ext.fh.range")}
          value={range}
          onChange={setRange}
          options={(["24h", "7d", "30d"] as const).map((id) => ({ id, label: id }))}
        />
        <span className="sp" />
        {rates && rates.length > 0 ? (
          <span className="fh-avg">
            {t("ext.fh.avg")} <b className={signed(avg)}>{pct(avg, 4)}</b> · {t("ext.fh.apr")}{" "}
            <b className={signed(avg)}>{pct(apr(avg, every), 1)}</b>
          </span>
        ) : null}
      </div>
      {failed ? (
        <Empty title={t("ext.fh.failed")} />
      ) : !rates ? (
        <SkeletonRows rows={6} coin={false} />
      ) : rates.length === 0 ? (
        <Empty title={t("ext.fh.none")} />
      ) : (
        <>
          <svg
            className="fh-chart"
            viewBox={`0 0 ${W} ${H}`}
            preserveAspectRatio="none"
            aria-hidden
          >
            {rates.map((r, i) => {
              const v = num(r.rate);
              const h = Math.max(1, (Math.abs(v) / most) * scale);
              return (
                <rect
                  key={r.time}
                  className={v < 0 ? "dn" : "up"}
                  x={i * bar + bar * 0.15}
                  width={Math.max(0.6, bar * 0.7)}
                  y={v < 0 ? zero : zero - h}
                  height={h}
                />
              );
            })}
          </svg>
          <div className="fh-axis">
            <span>{day.format((rates[0] as FundingRate).time)}</span>
            <span>{day.format((rates[Math.floor(rates.length / 2)] as FundingRate).time)}</span>
            <span>{day.format((rates.at(-1) as FundingRate).time)}</span>
          </div>
          <table className="tbl fh-tbl">
            <thead>
              <tr>
                <th className="l">{t("ext.market.time")}</th>
                <th>{t("ext.fh.rate")}</th>
                <th>{t("ext.fh.apr")}</th>
              </tr>
            </thead>
            <tbody>
              {[...rates]
                .reverse()
                .slice(0, ROWS)
                .map((r) => (
                  <tr key={r.time}>
                    <td className="l">{when.format(r.time)}</td>
                    <td className={signed(num(r.rate))}>{pct(num(r.rate), 4)}</td>
                    <td className={signed(num(r.rate))}>{pct(apr(num(r.rate), every), 1)}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
