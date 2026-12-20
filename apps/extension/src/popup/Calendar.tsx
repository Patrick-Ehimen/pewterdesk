import type { Candle } from "@pewterdesk/core";
import { dateFormat, type MessageKey, t } from "@pewterdesk/ui/src/i18n";
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { CalendarEvent, EventOdds } from "../../../desktop/src/api/venueClient";
import {
  byDay,
  countdown,
  daysFrom,
  type ImpactFloor,
  isPast,
  loadView,
  nextMajor,
  saveView,
  visibleEvents,
} from "../../../desktop/src/lib/calendar";
import {
  favourite,
  inFilter,
  type OddsRow,
  type OddsSet,
  oddsSets,
  subjectName,
  subjects,
} from "../../../desktop/src/lib/eventOdds";
import { allowCalendar, calendarAllowed, weekEvents } from "../lib/econCalendar";
import { num, pct, price, usd } from "../lib/format";
import { useCall, useSummaries } from "../ui/hooks";
import { Empty, Loader, Seg } from "../ui/parts";

// The calendar tab (design/extension 08). Events: this week's economic
// calendar (Forex Factory's export, `lib/econCalendar.ts`), by day in this
// machine's time zone, with the next high-impact release counted down and,
// inside its last 30 minutes, how BTC moved on this week's earlier ones and
// where it stands now. Odds: what Hyperliquid's outcome markets price rate
// decisions and price levels at, as the Calendar panel shows them.

const WHEN: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
};

function level(n: number) {
  const decimals = Math.min(4, (String(n).split(".")[1] ?? "").length);
  return n.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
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

/** The tag palette's hues (BRAND.md): none near green or red, which odds aren't. */
const HUES = [250, 300, 200, 340, 225, 280, 185, 320];

/** A subject's hue, the same every time it's drawn. */
function hueOf(subject: string) {
  let h = 0;
  for (const c of subject) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return HUES[h % HUES.length] ?? 250;
}

function setTitle(set: OddsSet) {
  if (set.kind === "rate") return set.label ? `${set.subject} · ${set.label}` : set.subject;
  return t(`odds.title.${set.kind}` as MessageKey, { subject: subjectName(set.subject) });
}

export function Calendar() {
  const [view, setView] = useState<"odds" | "events">("events");
  const [floor, setFloor] = useState<ImpactFloor>(() => loadView().floor);
  const pickFloor = (next: ImpactFloor) => {
    setFloor(next);
    saveView({ ...loadView(), floor: next });
  };
  return (
    <>
      <div className="cal-bar">
        <Seg
          label={t("odds.tabs")}
          value={view}
          onChange={setView}
          options={[
            { id: "events", label: t("ext.calendar.events") },
            { id: "odds", label: t("odds.tab.odds") },
          ]}
        />
        <span className="sp" />
        {view === "events" ? (
          <Seg
            label={t("calendar.impact")}
            value={floor}
            onChange={pickFloor}
            options={[
              { id: "high", label: t("calendar.floor.high") },
              { id: "medium", label: t("ext.calendar.medPlus") },
              { id: "all", label: t("calendar.floor.all") },
            ]}
          />
        ) : (
          <span className="dim cal-src">{t("ext.calendar.oddsSource")}</span>
        )}
      </div>
      {view === "odds" ? <Odds /> : <Events floor={floor} />}
    </>
  );
}

function Odds() {
  const [now] = useState(() => Date.now());
  const { data, error } = useCall<EventOdds[]>("event_odds", {}, "odds");
  const [filter, setFilter] = useState("all");
  const sets = useMemo(() => (data ? oddsSets(data, now) : []), [data, now]);
  const names = useMemo(() => subjects(sets).slice(0, 5), [sets]);

  if (error) return <Empty title={t("odds.unavailable")} />;
  if (!data) return <Loader label={t("ext.calendar.loading")} />;
  const shown = sets.filter((s) => inFilter(s, filter));
  return (
    <div className="scroll">
      <div
        className="chips"
        style={{ padding: "0 10px 8px" }}
        role="toolbar"
        aria-label={t("odds.filter")}
      >
        {["all", ...names].map((name) => (
          <button
            key={name}
            type="button"
            className={filter === name ? "chip on" : "chip"}
            onClick={() => setFilter(name)}
          >
            {name === "all" ? t("odds.all") : name === "rates" ? t("odds.rates") : name}
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <Empty title={t("odds.empty")} />
      ) : (
        shown.map((set) => {
          const top = favourite(set);
          return (
            <section
              key={set.key}
              className="card odds-card"
              style={{ "--h": hueOf(set.subject) } as CSSProperties}
            >
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  gap: 8,
                  marginBottom: 6,
                }}
              >
                <b style={{ fontWeight: 600 }}>
                  <i className="odds-dot" aria-hidden />
                  {setTitle(set)}
                </b>
                <span className="odds-when mono">
                  {t(set.kind === "touch" ? "odds.by" : "odds.at", {
                    time: dateFormat(WHEN).format(set.time),
                  })}
                </span>
              </div>
              {set.rows.map((row) => (
                <div key={row.id} className={row === top ? "odds-row top" : "odds-row"}>
                  <span className="mono">{rowLabel(set, row)}</span>
                  <span className="bar">
                    <i style={{ width: `${Math.round((row.yes ?? 0) * 100)}%` }} />
                  </span>
                  <span className="mono pc">
                    {row.yes === undefined
                      ? "–"
                      : `${(row.yes * 100).toFixed(row.yes < 0.1 ? 1 : 0)}%`}
                  </span>
                </div>
              ))}
            </section>
          );
        })
      )}
    </div>
  );
}

// --- events -------------------------------------------------------------------

/** Inside this, the next release's card turns the warning colour and counts minutes. */
const SOON_MS = 30 * 60_000;

const HOUR: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hour12: false };
const DAY: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" };
const WEEKDAY_HOUR: Intl.DateTimeFormatOptions = { weekday: "short", ...HOUR };
const SHORT_DAY: Intl.DateTimeFormatOptions = { day: "numeric", month: "short" };

type Week =
  | { state: "checking" }
  | { state: "ask"; denied?: boolean }
  | { state: "reading" }
  | { state: "failed" }
  | { state: "ready"; events: CalendarEvent[] };

/** The week's events once the trader has let the extension read the feed. */
function useWeek() {
  const [week, setWeek] = useState<Week>({ state: "checking" });
  const read = useCallback(async () => {
    setWeek({ state: "reading" });
    try {
      const { events } = await weekEvents();
      setWeek({ state: "ready", events });
    } catch {
      setWeek({ state: "failed" });
    }
  }, []);
  useEffect(() => {
    let live = true;
    void calendarAllowed().then((ok) => {
      if (!live) return;
      if (ok) void read();
      else setWeek({ state: "ask" });
    });
    return () => {
      live = false;
    };
  }, [read]);
  const allow = useCallback(async () => {
    if (await allowCalendar()) void read();
    else setWeek({ state: "ask", denied: true });
  }, [read]);
  return { week, allow, retry: read };
}

/** The clock, every second while a release is close, else every 15. */
function useNow(fast: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), fast ? 1_000 : 15_000);
    return () => clearInterval(id);
  }, [fast]);
  return now;
}

function Events({ floor }: { floor: ImpactFloor }) {
  const { week, allow, retry } = useWeek();
  const [fast, setFast] = useState(false);
  const now = useNow(fast);
  // USD releases only: what moves crypto. The feed has every currency's.
  const events = useMemo(
    () => (week.state === "ready" ? week.events.filter((e) => e.currency === "USD") : undefined),
    [week],
  );
  const next = useMemo(() => (events ? nextMajor(events, now) : undefined), [events, now]);
  const soon = next !== undefined && next.time - now <= SOON_MS;
  useEffect(() => setFast(soon), [soon]);

  if (week.state === "checking" || week.state === "reading")
    return <Loader label={t("ext.calendar.reading")} />;
  if (week.state === "ask")
    return (
      <Empty
        title={t("ext.calendar.allowTitle")}
        action={
          <button type="button" className="btn primary" onClick={() => void allow()}>
            {t("ext.calendar.allow")}
          </button>
        }
      >
        {week.denied ? t("ext.calendar.denied") : t("ext.calendar.allowBody")}
      </Empty>
    );
  if (week.state === "failed")
    return (
      <Empty
        title={t("calendar.unavailable")}
        action={
          <button type="button" className="btn" onClick={() => void retry()}>
            {t("ext.offline.retry")}
          </button>
        }
      />
    );
  return <EventList events={events ?? []} floor={floor} now={now} next={next} soon={soon} />;
}

/** "13:30 · forecast 0.3% · prev 0.2%", leaving out what the feed doesn't give. */
function detail(event: CalendarEvent, when: Intl.DateTimeFormatOptions) {
  return [
    dateFormat(when).format(event.time),
    event.forecast ? t("ext.calendar.forecast", { value: event.forecast }) : undefined,
    event.previous ? t("ext.calendar.prev", { value: event.previous }) : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** "12:04", minutes and seconds, for the last half hour. */
function minutesLeft(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function EventList({
  events,
  floor,
  now,
  next,
  soon,
}: {
  events: CalendarEvent[];
  floor: ImpactFloor;
  now: number;
  next: CalendarEvent | undefined;
  soon: boolean;
}) {
  const shown = useMemo(
    () => visibleEvents(events, { floor, showPast: true }, now),
    [events, floor, now],
  );
  const days = useMemo(() => byDay(shown), [shown]);
  // The now line goes before the first event not yet past (at the end if all are).
  const firstLive = shown.find((e) => !isPast(e, now));
  const nowRef = useRef<HTMLDivElement>(null);
  const scrolled = useRef(false);
  // Opens at the now line, past the week's earlier days; not with a release
  // close, whose panel sits at the top.
  useLayoutEffect(() => {
    if (scrolled.current || !nowRef.current) return;
    scrolled.current = true;
    if (!soon) nowRef.current.scrollIntoView({ block: "start" });
  });
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const nowLine = (
    <div ref={nowRef} className="cal-now mono">
      {t("ext.calendar.nowAt", { time: dateFormat(HOUR).format(now) })}
    </div>
  );

  return (
    <>
      {next ? (
        <div className={soon ? "cal-next soon" : "cal-next"}>
          <small>
            {t(soon ? "ext.calendar.highSoon" : "ext.calendar.nextHigh", {
              currency: next.currency,
            })}
          </small>
          <b title={next.title}>{next.title}</b>
          <span className="dim">{detail(next, soon ? HOUR : WEEKDAY_HOUR)}</span>
          <div className="cd mono">
            {soon ? minutesLeft(next.time - now) : countdown(next.time, now)}
            <span>{t(soon ? "ext.calendar.minToGo" : "ext.calendar.toGo")}</span>
          </div>
        </div>
      ) : (
        <div className="cal-next none dim">{t("ext.calendar.noneHigh")}</div>
      )}
      <div className="scroll">
        {soon && next ? <Close next={next} events={events} now={now} /> : null}
        {days.length === 0 ? (
          <Empty title={t("calendar.empty")} />
        ) : (
          days.map((day) => {
            const ahead = daysFrom(day.start, now);
            return (
              <section key={day.start}>
                <div className={ahead === 0 ? "cal-day today" : "cal-day"}>
                  <b>{dateFormat(DAY).format(day.start)}</b>
                  {ahead === 0 ? <span className="tag">{t("calendar.today")}</span> : null}
                  {ahead === 1 ? <span className="dim">{t("calendar.tomorrow")}</span> : null}
                </div>
                {day.events.map((e) => (
                  <EventRow
                    key={`${e.time}:${e.currency}:${e.title}`}
                    event={e}
                    past={isPast(e, now)}
                    before={e === firstLive ? nowLine : null}
                  />
                ))}
              </section>
            );
          })
        )}
        {!firstLive && days.length > 0 ? nowLine : null}
        <p className="cal-foot dim">{t("ext.calendar.foot", { zone })}</p>
      </div>
    </>
  );
}

const IMPACT_CLASS = { high: "h", medium: "m", low: "l", holiday: "" } as const;

function EventRow({
  event,
  past,
  before,
}: {
  event: CalendarEvent;
  past: boolean;
  before: ReactNode;
}) {
  return (
    <>
      {before}
      <div className={past ? "cal-ev past" : "cal-ev"}>
        <span className="tm mono">{dateFormat(HOUR).format(event.time)}</span>
        <span
          className={`imp ${IMPACT_CLASS[event.impact]}`}
          role="img"
          aria-label={t(`calendar.impact.${event.impact}` as MessageKey)}
          title={t(`calendar.impact.${event.impact}` as MessageKey)}
        >
          <i />
          <i />
          <i />
        </span>
        <div className="nm">
          <b title={event.title}>{event.title}</b>
          <span>{event.currency}</span>
        </div>
        <div className="fc mono">
          {event.forecast ?? "–"}
          {event.previous ? (
            <small>{t("ext.calendar.prev", { value: event.previous })}</small>
          ) : null}
        </div>
      </div>
    </>
  );
}

// --- a release close ------------------------------------------------------------

const BTC = "BTC";

/**
 * Inside the last half hour: how BTC moved in the hour of this week's last
 * three high-impact releases of the same currency (the calendar keeps no
 * history; Hyperliquid's hourly candles do), and where it stands now.
 */
function Close({
  next,
  events,
  now,
}: {
  next: CalendarEvent;
  events: CalendarEvent[];
  now: number;
}) {
  const [before] = useState(() => now + 60_000);
  const { data: hours } = useCall<Candle[]>(
    "candles",
    { venue: "hyperliquid", market: BTC, interval: "1h", before, count: 168 },
    "cal:btc:1h",
  );
  const { data: fives } = useCall<Candle[]>(
    "candles",
    { venue: "hyperliquid", market: BTC, interval: "5m", before, count: 12 },
    "cal:btc:5m",
  );
  const { summaries } = useSummaries("hyperliquid");
  const btc = summaries.get(BTC);

  const reactions = useMemo(() => {
    if (!hours?.length) return [];
    return events
      .filter(
        (e) => e.impact === "high" && e.currency === next.currency && e.time + 3_600_000 <= now,
      )
      .slice(-3)
      .reverse()
      .flatMap((e) => {
        const c = hours.find((h) => h.openTime <= e.time && e.time < h.openTime + 3_600_000);
        const open = c ? num(c.open) : 0;
        return c && open > 0 ? [{ event: e, change: num(c.close) / open - 1 }] : [];
      });
  }, [hours, events, next.currency, now]);

  // The last hour's 5-minute candles only, whatever else the venue sent back.
  const range = useMemo(() => {
    const hour = fives?.filter((c) => c.openTime >= before - 60_000 - 3_600_000) ?? [];
    if (hour.length === 0) return undefined;
    return {
      low: Math.min(...hour.map((c) => num(c.low))),
      high: Math.max(...hour.map((c) => num(c.high))),
    };
  }, [fives, before]);

  const funding = btc ? num(btc.fundingRate) : undefined;
  const oi = btc ? num(btc.openInterest) * num(btc.markPrice) : undefined;
  const sign = (v: number) => (v > 0 ? "up" : v < 0 ? "dn" : undefined);

  return (
    <div className="cal-close">
      {reactions.length > 0 ? (
        <>
          <div className="sec-h">{t("ext.calendar.reactions", { count: reactions.length })}</div>
          <div className="cal-react">
            {reactions.map(({ event, change }) => (
              <div key={event.time + event.title} className="stat" title={event.title}>
                <small>{dateFormat(SHORT_DAY).format(event.time)}</small>
                <b className={sign(change)}>
                  {t("ext.calendar.hourMove", { value: pct(change, 1) })}
                </b>
              </div>
            ))}
          </div>
        </>
      ) : null}
      <div className="sec-h">{t("ext.calendar.rightNow")}</div>
      <dl className="kv cal-kv">
        <dt>{t("ext.calendar.btcRange")}</dt>
        <dd>{range ? `${price(range.low)} – ${price(range.high)}` : "–"}</dd>
        <dt>{t("ext.calendar.fundingOn", { venue: "Hyperliquid" })}</dt>
        <dd className={funding === undefined ? undefined : sign(funding)}>
          {funding === undefined ? "–" : pct(funding, 4)}
        </dd>
        <dt>{t("ext.calendar.oi")}</dt>
        <dd>{oi ? usd(oi) : "–"}</dd>
      </dl>
      {next.currency === "USD" ? (
        <div className="banner">
          <svg viewBox="0 0 16 16" aria-hidden>
            <circle cx="8" cy="8" r="6" />
            <path d="M8 7v4M8 5v.2" />
          </svg>
          <div>{t("ext.calendar.blackout")}</div>
        </div>
      ) : null}
      <p className="cal-foot dim">{t("ext.calendar.reactFoot")}</p>
    </div>
  );
}
