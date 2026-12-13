import type { Position } from "@pewterdesk/core";

// Portfolio scenarios, after Bloomberg's PORT and thinkorswim's Analyze
// tab: if BTC moves by some percent and every other market by its beta to
// BTC, what each position makes or loses and which reach their liquidation
// price; and the book's exposure in BTC terms. Arithmetic on the account
// and hourly candles the app already reads. It changes nothing.

/** BTC moves offered as one click, in percent. */
export const SCENARIO_MOVES = [-30, -20, -10, -5, 5, 10, 20] as const;
/** The largest move that can be typed, either way. */
export const MAX_MOVE = 90;
/** The hours of candles a beta is worked out over: a week. */
export const BETA_HOURS = 168;

export interface ScenarioRow {
  position: Position;
  /** The beta used: 1 for BTC itself and where none could be worked out with `sameMove`. */
  beta: number;
  /** Whether `beta` came from the candles, not a stand-in. */
  measured: boolean;
  mark: number;
  /** The mark after the move. */
  price: number;
  /** The price's change, in percent. */
  move: number;
  /** Signed: long positive, short negative, in base units. */
  size: number;
  /** What the move makes or loses, in the quote asset. */
  pnl: number;
  /** The position's unrealized PnL after it. */
  upnlAfter: number;
  liquidation?: number;
  /** The move takes the price through the position's liquidation price. */
  liquidated: boolean;
}

export interface Scenario {
  rows: ScenarioRow[];
  /** Every position's `pnl` added up. */
  pnl: number;
  equityAfter: number;
  /** `pnl` over equity now. */
  pnlShare: number;
  liquidated: number;
}

const num = (v: string | undefined) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Each position after BTC moves `btcMove` percent: a market by its beta
 * (`betas`, by market id) times that, or by `btcMove` itself where it has
 * none and `sameMove` is on. Without a beta and with `sameMove` off, a
 * market stays where it is. `btcMarket` is BTC's id, whose beta is 1.
 */
export function runScenario(
  positions: readonly Position[],
  equity: number,
  btcMove: number,
  betas: ReadonlyMap<string, number>,
  btcMarket: string | undefined,
  sameMove = true,
): Scenario {
  const rows = positions.map((position): ScenarioRow => {
    const measuredBeta = position.market === btcMarket ? 1 : betas.get(position.market);
    const measured = measuredBeta !== undefined;
    const beta = measuredBeta ?? (sameMove ? 1 : 0);
    const mark = num(position.markPrice);
    // A move can't take a price below nothing.
    const move = Math.max(-100, beta * btcMove);
    const price = mark * (1 + move / 100);
    const size = num(position.size) * (position.side === "long" ? 1 : -1);
    const pnl = size * (price - mark);
    const liquidation = position.liquidationPrice ? num(position.liquidationPrice) : undefined;
    const liquidated =
      liquidation !== undefined &&
      liquidation > 0 &&
      (position.side === "long" ? price <= liquidation : price >= liquidation);
    return {
      position,
      beta,
      measured,
      mark,
      price,
      move,
      size,
      pnl,
      upnlAfter: num(position.unrealizedPnl) + pnl,
      liquidation,
      liquidated,
    };
  });
  const pnl = rows.reduce((a, r) => a + r.pnl, 0);
  return {
    rows,
    pnl,
    equityAfter: equity + pnl,
    pnlShare: equity > 0 ? pnl / equity : 0,
    liquidated: rows.filter((r) => r.liquidated).length,
  };
}

export interface BtcExposure {
  /** Every position's notional times its beta, signed, in the quote asset. */
  value: number;
  /** The same in BTC, at BTC's price; undefined without one. */
  btc?: number;
  /** `value` over equity: the book's beta-weighted leverage. */
  leverage: number;
}

/**
 * The book's exposure in BTC terms, after beta-weighted delta: what a
 * 1% move in BTC makes or loses is `value` / 100.
 */
export function btcExposure(scenario: Scenario, equity: number, btcPrice?: number): BtcExposure {
  const value = scenario.rows.reduce((a, r) => a + r.size * r.mark * r.beta, 0);
  return {
    value,
    btc: btcPrice && btcPrice > 0 ? value / btcPrice : undefined,
    leverage: equity > 0 ? value / equity : 0,
  };
}
