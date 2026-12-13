import {
  dateFormat,
  EmptyState,
  formatNumber,
  formatPercent,
  type MessageKey,
  t,
} from "@pewterdesk/ui";
import { useMemo, useState } from "react";
import { useEventOdds } from "../../hooks/useVenueFeeds";
import {
  favourite,
  inFilter,
  type OddsRow,
  type OddsSet,
  oddsSets,
  subjectName,
  subjects,
} from "../../lib/eventOdds";

// The Calendar panel's Odds view: what Hyperliquid's outcome markets (HIP-4)
// price a rate decision or a price level at, as probabilities. Read-only:
// Rust reads them (`outcomes.rs`), and nothing here trades an outcome.

const WHEN: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
};

/** A level with as many decimals as it was set with, up to four. */
function level(n: number) {
  const decimals = Math.min(4, (String(n).split(".")[1] ?? "").length);
  return formatNumber(n, decimals);
}

function rowLabel(set: OddsSet, row: OddsRow) {
  switch (set.kind) {
    case "rate":
      return t(`odds.rate.${row.rate ?? "hold"}` as MessageKey);
    case "above":
      return t("odds.above", { level: level(row.low ?? 0) });
    case "touch":
      return t("odds.touch", { level: level(row.low ?? 0) });
    case "range":
      if (row.low === undefined) return t("odds.below", { level: level(row.high ?? 0) });
      if (row.high === undefined) return t("odds.above", { level: level(row.low) });
      return t("odds.between", { low: level(row.low), high: level(row.high) });
  }
}

function setTitle(set: OddsSet) {
  if (set.kind === "rate") return set.label ? `${set.subject} · ${set.label}` : set.subject;
  return t(`odds.title.${set.kind}` as MessageKey, { subject: subjectName(set.subject) });
}

function OddsCard({ set }: { set: OddsSet }) {
  const top = favourite(set);
  return (
    <section className="odds-card" data-kind={set.kind}>
      <header className="odds-card-head">
        <h3>{setTitle(set)}</h3>
        <span className="pd-muted pd-num">
          {t(set.kind === "touch" ? "odds.by" : "odds.at", {
            time: dateFormat(WHEN).format(set.time),
          })}
        </span>
      </header>
      <ul>
        {set.rows.map((row) => (
          <li key={row.id} className="odds-row" data-top={row === top || undefined}>
            <span className="odds-label pd-num">{rowLabel(set, row)}</span>
            <span className="odds-bar" aria-hidden>
              <span style={{ width: `${Math.round((row.yes ?? 0) * 100)}%` }} />
            </span>
            <span className="odds-pct pd-num">
              {row.yes === undefined ? "-" : formatPercent(row.yes, row.yes < 0.1 ? 1 : 0)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Outcome markets' odds, grouped, with a filter by market. */
export function EventOddsView({ now }: { now: number }) {
  const feed = useEventOdds(true);
  const [filter, setFilter] = useState("all");
  const data = feed.status === "live" ? feed.data : undefined;
  const sets = useMemo(() => (data ? oddsSets(data, now) : []), [data, now]);
  const names = useMemo(() => subjects(sets), [sets]);

  if (feed.status === "loading" || feed.status === "idle") {
    return <EmptyState>{t("feed.loading")}</EmptyState>;
  }
  if (feed.status === "error") return <EmptyState>{t("odds.unavailable")}</EmptyState>;

  const active = filter === "all" || names.includes(filter) ? filter : "all";
  const shown = sets.filter((s) => inFilter(s, active));
  return (
    <>
      <div className="odds-filters" role="toolbar" aria-label={t("odds.filter")}>
        {["all", ...names].map((name) => (
          <button
            key={name}
            type="button"
            className="odds-chip"
            aria-pressed={active === name}
            onClick={() => setFilter(name)}
          >
            {name === "all" ? t("odds.all") : name === "rates" ? t("odds.rates") : name}
          </button>
        ))}
      </div>
      <div className="calendar-list odds-list app-scroll">
        {shown.length === 0 ? (
          <EmptyState>{t("odds.empty")}</EmptyState>
        ) : (
          shown.map((set) => <OddsCard key={set.key} set={set} />)
        )}
      </div>
      <p className="calendar-source pd-muted">{t("odds.source")}</p>
    </>
  );
}
