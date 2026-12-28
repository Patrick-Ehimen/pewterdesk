import { dateFormat, formatNumber, type MessageKey, t } from "@pewterdesk/ui";
import { useEffect, useId, useRef, useState } from "react";
import { equityPoints, type Room, spread } from "../../lib/rulesRoom";
import { amounts, hasTarget, type RulesStatus, type TradingRules } from "../../lib/tradingRules";
import { money } from "./parts";

/** Room on the right for each line's figure, and between two of them. */
const LABELS = 196;
const LABEL_GAP = 36;
/** Today's share of the chart's width, once there are days before it. */
const TODAY_SHARE = 0.14;

/** An element's size in pixels, followed as it changes; zero until measured. */
function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, ...size };
}

const CLIMBS: Record<TradingRules["challenge"]["maxKind"], MessageKey> = {
  static: "rules.corridor.static",
  intraday: "rules.corridor.intraday",
  eod: "rules.corridor.eod",
};

interface EquityCorridorProps {
  rules: TradingRules;
  status: RulesStatus;
  room: Room;
}

/**
 * Equity since the rules were started, in the corridor it has to stay in: the
 * target above, the account's floor climbing below, and today's floor across
 * today. Each line's figure and how far off it is stand beside it.
 */
export function EquityCorridor({ rules, status, room }: EquityCorridorProps) {
  const { ref, width, height } = useSize();
  const { size } = rules.challenge;
  return (
    <div className="rules-corridor">
      <div
        ref={ref}
        className="rules-corridor-plot"
        role="img"
        aria-label={t("rules.corridor.label", {
          equity: money(status.equity),
          day: money(room.dayFloor),
          account: money(room.accountFloor),
        })}
      >
        {width > LABELS + 80 && height > 80 && size > 0 && (
          <Drawing rules={rules} status={status} room={room} width={width} height={height} />
        )}
      </div>
      <div className="rules-corridor-axis" aria-hidden>
        <span>{dateFormat({ month: "short", day: "numeric" }).format(status.startedAt)}</span>
        <span>{t("rules.today")}</span>
      </div>
    </div>
  );
}

function Drawing({
  rules,
  status,
  room,
  width,
  height,
}: EquityCorridorProps & { width: number; height: number }) {
  const hatch = useId();
  const { size, targetPct, maxKind } = rules.challenge;
  const points = equityPoints(rules, status);
  const target =
    hasTarget(rules.preset) && targetPct > 0 ? size + amounts(rules).target : undefined;
  const { dayFloor, accountFloor } = room;

  const values = [
    ...points.flatMap((p) => [p.equity, p.floor]),
    dayFloor,
    accountFloor,
    ...(target === undefined ? [] : [target]),
  ];
  const range = Math.max(...values) - Math.min(...values) || size * 0.01;
  const hi = Math.max(...values) + range * 0.08;
  const lo = Math.min(...values) - range * 0.1;
  const w = width - LABELS;
  const y = (v: number) => ((hi - v) / (hi - lo)) * height;

  // The days before by date, today a stretch of its own at the end.
  const past = points.slice(0, -1);
  const [first, before, last] = [points[0], past.at(-1), points.at(-1)];
  if (!first || !before || !last) return null;
  const todayX = past.length > 1 ? w * (1 - TODAY_SHARE) : 0;
  const x = (i: number) => {
    if (i >= past.length) return w;
    const length = before.at - first.at;
    return length > 0 ? (((points[i]?.at ?? 0) - first.at) / length) * todayX : 0;
  };

  const line = points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.equity)}`).join("");
  const floor = points.map((p, i) => (i ? `H${x(i)}V${y(p.floor)}` : `M0,${y(p.floor)}`)).join("");

  const peak = past.reduce((best, p, i) => (p.equity > (past[best]?.equity ?? 0) ? i : best), 0);
  const peakAt = past[peak];
  const showPeak =
    peakAt !== undefined && past.length > 2 && peakAt.equity > Math.max(status.equity, size);

  const dayPast = status.equity <= dayFloor;
  const accountPast = status.equity <= accountFloor;
  const labels = spread(
    [
      ...(target === undefined
        ? []
        : [
            {
              tone: "target",
              value: target,
              text:
                status.equity >= target
                  ? t("rules.corridor.targetMet")
                  : t("rules.corridor.target", { amount: money(target - status.equity) }),
            },
          ]),
      { tone: "equity", value: status.equity, text: t("rules.corridor.equity") },
      {
        tone: dayPast ? "past" : "day",
        value: dayFloor,
        text: dayPast
          ? t("rules.corridor.dayPast")
          : t("rules.corridor.day", { amount: money(status.equity - dayFloor) }),
      },
      {
        tone: "account",
        value: accountFloor,
        text: accountPast
          ? t("rules.corridor.accountPast")
          : t("rules.corridor.account", { amount: money(status.equity - accountFloor) }),
      },
    ].map((l) => ({ ...l, at: Math.max(y(l.value), 14) })),
    LABEL_GAP,
    height - 18,
  );

  // What the floor does, said inside it where there's room.
  const floorRoom = height - y(accountFloor);
  const climbs =
    maxKind !== "static" && accountFloor >= size ? "rules.corridor.capped" : CLIMBS[maxKind];

  return (
    <svg width={width} height={height} aria-hidden>
      <defs>
        <pattern
          id={hatch}
          width="7"
          height="7"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect className="rules-hatch-fill" width="7" height="7" />
          <rect className="rules-hatch-line" width="1.4" height="7" />
        </pattern>
      </defs>
      <path
        className="rules-corridor-room"
        d={`${floor}V${target === undefined ? 0 : y(target)}H0Z`}
      />
      <path d={`${floor}V${height}H0Z`} fill={`url(#${hatch})`} />
      <path className="rules-corridor-floor" d={floor} />
      {target !== undefined && (
        <line className="rules-corridor-target" x1={0} x2={w} y1={y(target)} y2={y(target)} />
      )}
      {/* Today: from where the day began down to where it stops */}
      <g data-past={dayPast || status.lock?.reason === "dailyLoss" || undefined}>
        <rect
          className="rules-corridor-today"
          x={todayX}
          width={w - todayX}
          y={y(status.dayStart)}
          height={Math.max(y(dayFloor) - y(status.dayStart), 0)}
        />
        <line className="rules-corridor-day" x1={todayX} x2={w} y1={y(dayFloor)} y2={y(dayFloor)} />
      </g>
      <path className="rules-corridor-line" d={line} />
      {showPeak && peakAt && (
        <>
          <circle className="rules-corridor-peak" cx={x(peak)} cy={y(peakAt.equity)} r={3.5} />
          <text
            className="rules-corridor-note"
            x={Math.min(Math.max(x(peak), 40), w - 40)}
            y={y(peakAt.equity) + 24}
            textAnchor="middle"
          >
            {t("rules.corridor.peak", { amount: formatNumber(peakAt.equity, 0) })}
          </text>
        </>
      )}
      {floorRoom > 34 && w > 380 && (
        <text
          className="rules-corridor-note"
          data-tone="floor"
          x={w - 16}
          y={y(accountFloor) + floorRoom / 2 + 4}
          textAnchor="end"
        >
          {t(climbs)}
        </text>
      )}
      <g data-locked={status.lock ? true : undefined}>
        <circle className="rules-corridor-halo" cx={w} cy={y(status.equity)} r={9} />
        <circle className="rules-corridor-dot" cx={w} cy={y(status.equity)} r={4.5} />
      </g>
      {labels.map((l) => (
        <g key={l.text} className="rules-corridor-label" data-tone={l.tone}>
          <text x={w + 18} y={l.at + 1}>
            {money(l.value)}
          </text>
          <text x={w + 18} y={l.at + 16}>
            {l.text}
          </text>
        </g>
      ))}
    </svg>
  );
}
