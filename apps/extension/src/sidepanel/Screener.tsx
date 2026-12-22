import type { VenueId } from "@pewterdesk/core";
import { Select } from "@pewterdesk/ui/src/components/common/Select";
import { PreMarketTag } from "@pewterdesk/ui/src/components/trading/PreMarketTag";
import { type MessageKey, t } from "@pewterdesk/ui/src/i18n";
import {
  opsFor,
  parseScreenNumber,
  ratingOf,
  runScreen,
  SCREEN_COLUMNS,
  SCREEN_PRESETS,
  SCREEN_STATES,
  SCREEN_UNIT,
  type Screen,
  type ScreenColumn,
  type ScreenFilter,
  type ScreenInput,
  type ScreenOp,
  type ScreenValue,
} from "@pewterdesk/ui/src/lib/screens";
import { useMemo, useState } from "react";
import { pct, price, usd } from "../lib/format";
import { addList, toggleCoin } from "../lib/lists";
import { useHistories, useQuotes, useStored } from "../ui/hooks";
import { Coin, IconButton, Live, SkeletonRows, signed, VenueSelect } from "../ui/parts";
import { breadthOf, type Group, groupsOn, isNew, isTradfi, marketsIn } from "./screenerGroups";

// The Screener (design/extension 07a), cut down from the app's page to the
// side panel's column: one venue's markets through the app's screens (its
// presets, columns and filters, `screens.ts`), worked out from each market's
// summary and its last week of hourly candles. A row opens the market; what
// passes can be saved as a watchlist. It reads, and places nothing.

const SHOWN = 200;
/** Columns the editor offers: every one but price and market cap (CoinGecko's). */
const FILTERABLE = SCREEN_COLUMNS.filter((c) => c !== "marketCap" && c !== "price");
const OP_SIGN: Record<ScreenOp, string> = { above: ">", below: "<", between: "", is: "=" };

const presetOf = (id: string) =>
  SCREEN_PRESETS.find((p) => p.id === id) ?? (SCREEN_PRESETS[0] as Screen);
const colLabel = (c: ScreenColumn) => t(`screens.col.${c}` as MessageKey);
const presetLabel = (s: Screen) => t(`screens.preset.${s.name}` as MessageKey);

/** A filter's number as typed: a percentage for "pct" columns, an amount for "usd". */
function filterNumber(column: ScreenColumn, n: number): string {
  if (SCREEN_UNIT[column] === "usd") return usd(n);
  if (SCREEN_UNIT[column] === "pct") return `${n}%`;
  return String(n);
}

function stateLabel(column: ScreenColumn, state: string): string {
  return SCREEN_UNIT[column] === "rating"
    ? t(`screens.rating.${state}` as MessageKey)
    : t(`screens.state.${column}.${state}` as MessageKey);
}

/** A cell, as its column reads. */
function cell(column: ScreenColumn, value: ScreenValue): { text: string; tone?: string } {
  if (value === undefined) return { text: "—" };
  if (typeof value === "string") return { text: stateLabel(column, value) };
  switch (SCREEN_UNIT[column]) {
    case "pct":
      return { text: pct(value, column === "funding" ? 1 : 2), tone: signed(value) };
    case "usd":
      return { text: usd(value) };
    case "rating":
      return { text: stateLabel(column, ratingOf(value)), tone: signed(value) };
    default:
      return { text: value.toFixed(1) };
  }
}

export function Screener({
  startVenue,
  venues,
  onOpen,
}: {
  startVenue: VenueId;
  venues: VenueId[];
  onOpen: (venue: VenueId, coin: string) => void;
}) {
  const [venue, setVenue] = useState(startVenue);
  const [screen, setScreen] = useState<Screen>(() => presetOf("preset:movers"));
  const [group, setGroup] = useState<Group>("all");
  const [adding, setAdding] = useState(false);
  const [saved, setSaved] = useState<string>();
  const [lists, setLists] = useStored("lists");
  const [watchlist, setWatchlist] = useStored("watchlist");
  const { markets, quotes, summaries, status } = useQuotes(venue);
  const { histories } = useHistories(venue);
  const [now] = useState(() => Date.now());

  const byMarket = useMemo(() => new Map(quotes.map((q) => [q.market, q] as const)), [quotes]);
  const groups = useMemo(() => groupsOn(markets ?? [], now), [markets, now]);
  const shown = useMemo(
    () => marketsIn(groups.includes(group) ? group : "all", markets ?? [], byMarket, now),
    [markets, byMarket, group, groups, now],
  );
  // TradFi chips take every market; the rest keep to the screen's own scope.
  const scoped: Screen = useMemo(
    () => ({ ...screen, scope: isTradfi(group) ? "all" : screen.scope }),
    [screen, group],
  );
  const inputs = useMemo<ScreenInput[]>(
    () =>
      shown.map((market) => ({
        market,
        summary: summaries.get(market.id),
        candles: histories.get(market.id),
        now,
      })),
    [shown, summaries, histories, now],
  );
  const inScope = useMemo(
    () => runScreen({ ...scoped, filters: [] }, inputs).map((r) => r.market.id),
    [scoped, inputs],
  );
  const rows = useMemo(() => runScreen(scoped, inputs), [scoped, inputs]);
  const breadth = useMemo(
    () => breadthOf(inScope.flatMap((id) => byMarket.get(id) ?? [])),
    [inScope, byMarket],
  );
  const columns: ScreenColumn[] = [
    "change24h",
    ...screen.columns.filter((c) => c !== "price" && c !== "change24h" && c !== "marketCap"),
  ];
  const total = markets?.length ?? 0;
  const reading = total > 0 && histories.size < total * 0.9;

  const sortBy = (column: ScreenColumn) =>
    setScreen((s) => ({
      ...s,
      sort: { column, desc: s.sort.column === column ? !s.sort.desc : true },
    }));

  const saveList = () => {
    const base = presetLabel(screen);
    let name = base;
    for (let n = 2; lists.some((l) => l.name.toLowerCase() === name.toLowerCase()); n++) {
      name = `${base} ${n}`;
    }
    const coins = [...new Set(rows.flatMap((r) => byMarket.get(r.market.id)?.coin ?? []))];
    const made = addList(lists, name, coins.slice(0, 100));
    if (!made.id) return;
    void setLists(made.lists);
    setSaved(name);
  };

  return (
    <>
      <div className="scr-bar">
        <VenueSelect venues={venues} value={venue} onChange={setVenue} />
        <Select
          className="pick"
          label={t("ext.scr.screen")}
          value={screen.id}
          onChange={(id) => {
            setScreen(presetOf(id));
            setSaved(undefined);
          }}
          options={SCREEN_PRESETS.map((p) => ({
            value: p.id,
            label: t("ext.scr.screenName", { name: presetLabel(p) }),
          }))}
        />
        <span className="sp" />
        <IconButton
          icon="filter"
          label={t("ext.scr.addFilter")}
          onClick={() => setAdding((a) => !a)}
        />
      </div>
      <div className="scroll">
        <div className="scr-breadth">
          <div className="b">
            <span className="dim">{t("ext.scr.breadth", { count: breadth.total })}</span>
            <div className="scr-meter" aria-hidden>
              <i className="up" style={{ flex: breadth.up }} />
              <i className="flat" style={{ flex: breadth.flat }} />
              <i className="dn" style={{ flex: breadth.down }} />
            </div>
            <div className="scr-counts">
              <span className="up">{t("ext.scr.up", { count: breadth.up })}</span>
              <span className="dim">{t("ext.scr.flat", { count: breadth.flat })}</span>
              <span className="dn">{t("ext.scr.down", { count: breadth.down })}</span>
            </div>
          </div>
          <div className="f">
            <div className="kpi">
              <span className="dim">{t("ext.scr.avgFunding")}</span>
              <b className={signed(breadth.avgFunding)}>{pct(breadth.avgFunding, 4)}</b>
              {Number.isFinite(breadth.avgFunding) ? (
                <small className="dim mono">
                  {t("ext.scr.apr", { value: pct(breadth.avgFunding * 8760, 1) })}
                </small>
              ) : null}
            </div>
            {breadth.top ? (
              <div className="kpi">
                <span className="dim">{t("ext.scr.topMover")}</span>
                <button
                  type="button"
                  className={`link mono ${signed(breadth.top.change) ?? ""}`}
                  onClick={() => breadth.top && onOpen(venue, breadth.top.coin)}
                >
                  {`${breadth.top.coin} ${pct(breadth.top.change, 0)}`}
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="chips scr-filters">
          {screen.filters.map((f, i) => (
            <span key={`${f.column}:${f.op}:${f.value}:${f.to}`} className="chip filter">
              {colLabel(f.column)}
              <span className="dim">
                {f.op === "between"
                  ? `${filterNumber(f.column, Number(f.value))}–${filterNumber(f.column, f.to ?? 0)}`
                  : f.op === "is"
                    ? `${OP_SIGN.is} ${stateLabel(f.column, String(f.value))}`
                    : `${OP_SIGN[f.op]} ${filterNumber(f.column, Number(f.value))}`}
              </span>
              <button
                type="button"
                className="x"
                aria-label={t("ext.scr.removeFilter", { name: colLabel(f.column) })}
                onClick={() =>
                  setScreen((s) => ({ ...s, filters: s.filters.filter((_, j) => j !== i) }))
                }
              >
                ×
              </button>
            </span>
          ))}
          <button type="button" className="chip dashed" onClick={() => setAdding((a) => !a)}>
            {t("ext.scr.filter")}
          </button>
        </div>
        {adding ? (
          <FilterForm
            onAdd={(f) => {
              setScreen((s) => ({
                ...s,
                filters: [...s.filters, f],
                columns: s.columns.includes(f.column) ? s.columns : [...s.columns, f.column],
              }));
              setAdding(false);
            }}
            onCancel={() => setAdding(false)}
          />
        ) : null}

        {groups.length > 2 ? (
          <div className="chips scr-groups">
            {groups.map((g) => (
              <button
                key={g}
                type="button"
                className={g === group ? "chip on" : "chip"}
                onClick={() => setGroup(g)}
              >
                {t(`ext.scr.group.${g}` as MessageKey)}
              </button>
            ))}
          </div>
        ) : null}

        {quotes.length === 0 && status !== "off" ? <SkeletonRows rows={10} /> : null}
        <div className="scr-table" hidden={quotes.length === 0}>
          <table className="tbl">
            <thead>
              <tr>
                <th className="l">#</th>
                <th className="l">{t("ext.scr.market")}</th>
                <th>{t("ext.col.price")}</th>
                {columns.map((c) => (
                  <th
                    key={c}
                    className={screen.sort.column === c ? "sort" : undefined}
                    aria-sort={
                      screen.sort.column === c
                        ? screen.sort.desc
                          ? "descending"
                          : "ascending"
                        : undefined
                    }
                  >
                    <button type="button" className="th-btn" onClick={() => sortBy(c)}>
                      {c === "change24h" ? t("ext.col.change") : colLabel(c)}
                      {screen.sort.column === c ? (screen.sort.desc ? " ↓" : " ↑") : ""}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, SHOWN).map((row, i) => {
                const q = byMarket.get(row.market.id);
                const coin = q?.coin ?? row.market.base;
                const starred = watchlist.includes(coin);
                return (
                  <tr key={row.market.id} onClick={() => onOpen(venue, coin)} className="click">
                    <td className="l dim">
                      <span className="scr-num">
                        {/* Stars the coin in place; the row's own click opens it. */}
                        <button
                          type="button"
                          className={starred ? "star on" : "star"}
                          aria-label={t(starred ? "ext.watch.unstar" : "ext.watch.star", { coin })}
                          aria-pressed={starred}
                          onClick={(e) => {
                            e.stopPropagation();
                            void setWatchlist((l) => toggleCoin(l, coin));
                          }}
                        >
                          {starred ? "★" : "☆"}
                        </button>
                        {i + 1}
                      </span>
                    </td>
                    <td className="l">
                      <span className="cell-coin">
                        <Coin
                          coin={coin}
                          size="sm"
                          price={q?.price}
                          venue={venue}
                          market={row.market.id}
                        />
                        <b>{row.market.listedBy ? row.market.symbol : coin}</b>
                        {isNew(row.market, now) ? (
                          <span className="tag">{t("ext.scr.new")}</span>
                        ) : null}
                        <PreMarketTag market={row.market} />
                      </span>
                    </td>
                    <td>{q ? price(q.price) : "—"}</td>
                    {columns.map((c) => {
                      const v = cell(c, row.values[c]);
                      return (
                        <td key={c} className={v.tone}>
                          {v.text}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <footer className="p-foot">
        <span>
          {t("ext.scr.pass", { count: rows.length, total: inScope.length })}
          {" · "}
          {reading ? t("ext.scr.reading", { count: histories.size, total }) : t("ext.scr.candles")}
        </span>
        <span className="sp" />
        {saved ? (
          <span className="dim">{t("ext.scr.saved", { name: saved })}</span>
        ) : (
          <button type="button" className="link" disabled={rows.length === 0} onClick={saveList}>
            {t("ext.scr.saveList")}
          </button>
        )}
        <Live status={status} />
      </footer>
    </>
  );
}

/** "+ Filter": a column, how it compares, and a value. */
function FilterForm({
  onAdd,
  onCancel,
}: {
  onAdd: (filter: ScreenFilter) => void;
  onCancel: () => void;
}) {
  const [column, setColumn] = useState<ScreenColumn>("change24h");
  const ops = opsFor(column);
  const [op, setOp] = useState<ScreenOp>(ops[0] as ScreenOp);
  const states = SCREEN_STATES[column] ?? [];
  const [value, setValue] = useState("");
  const [to, setTo] = useState("");
  const [state, setState] = useState(states[0] ?? "");
  const n = parseScreenNumber(value);
  const top = parseScreenNumber(to);
  const ok =
    op === "is" ? state !== "" : n !== undefined && (op !== "between" || top !== undefined);
  const pctUnit = SCREEN_UNIT[column] === "pct";

  return (
    <form
      className="scr-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!ok) return;
        onAdd(
          op === "is"
            ? { column, op, value: state }
            : op === "between"
              ? { column, op, value: n as number, to: top as number }
              : { column, op, value: n as number },
        );
      }}
    >
      <Select
        className="pick"
        label={t("ext.scr.column")}
        value={column}
        onChange={(c) => {
          setColumn(c);
          const next = opsFor(c);
          setOp(next.includes(op) ? op : (next[0] as ScreenOp));
          setState(SCREEN_STATES[c]?.[0] ?? "");
        }}
        options={FILTERABLE.map((c) => ({ value: c, label: colLabel(c) }))}
      />
      <Select
        className="pick"
        label={t("ext.scr.op")}
        value={op}
        onChange={setOp}
        options={ops.map((o) => ({ value: o, label: t(`screens.op.${o}` as MessageKey) }))}
      />
      {op === "is" ? (
        <Select
          className="pick"
          label={t("ext.scr.value")}
          value={state}
          onChange={setState}
          options={states.map((s) => ({ value: s, label: stateLabel(column, s) }))}
        />
      ) : (
        <>
          <label className="input">
            <input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              placeholder={SCREEN_UNIT[column] === "usd" ? "20m" : "0"}
              aria-label={t("ext.scr.value")}
              inputMode="decimal"
            />
            {pctUnit ? <span className="suf">%</span> : null}
          </label>
          {op === "between" ? (
            <label className="input">
              <input
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="0"
                aria-label={t("ext.scr.to")}
                inputMode="decimal"
              />
              {pctUnit ? <span className="suf">%</span> : null}
            </label>
          ) : null}
        </>
      )}
      <div className="scr-form-do">
        <button type="button" className="btn sm ghost" onClick={onCancel}>
          {t("ext.scr.cancel")}
        </button>
        <button type="submit" className="btn sm primary" disabled={!ok}>
          {t("ext.scr.add")}
        </button>
      </div>
    </form>
  );
}
