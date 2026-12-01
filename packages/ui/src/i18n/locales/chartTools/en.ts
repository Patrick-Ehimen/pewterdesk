// The drawing rail's tool menus: their search, counts, and a line on what
// each tool does, shown when a tool is pointed at. Kept apart from en.ts;
// spread into every locale's catalogue, so the other languages show it in
// English until it's translated. A description's key is the library's tool
// id (`chart.toolDesc.<id>`); a tool without one shows its name only.
export const chartToolsEn = {
  "chart.toolMenu.search": "Search tools…",
  "chart.toolMenu.count": "{n} tools",
  "chart.toolMenu.countOne": "1 tool",
  "chart.toolMenu.countOf": "{n} of {total} tools",
  "chart.toolMenu.none": "No tool matches.",
  "chart.toolMenu.priceAction": "Price action",

  // The price action tools (`priceActionTools.ts`): names, what's written on
  // the chart, and their settings.
  "chart.pa.fvg": "Fair Value Gap",
  "chart.pa.ob": "Order Block",
  "chart.pa.liquidity": "Liquidity",
  "chart.pa.fvgLabel": "FVG",
  "chart.pa.bullOb": "Bull OB",
  "chart.pa.bearOb": "Bear OB",
  "chart.pa.bsl": "BSL",
  "chart.pa.ssl": "SSL",
  "chart.pa.filled": "filled",
  "chart.pa.broken": "broken",
  "chart.pa.swept": "swept",
  "chart.pa.noGap":
    "No fair value gap near there. Click inside a gap, or on the candles of the move that left it.",
  "chart.pa.bullColor": "Bullish",
  "chart.pa.bearColor": "Bearish",
  "chart.pa.opacity": "Opacity",
  "chart.pa.extend": "Extend right",
  "chart.pa.stopOnFill": "End where it's filled",
  "chart.pa.end": "Ends",
  "chart.pa.endTouch": "When price comes back to it",
  "chart.pa.endBreak": "When a candle closes through it",
  "chart.pa.endNever": "Never",
  "chart.pa.showBreaker": "Breaker once broken",
  "chart.pa.breaker": "Breaker",
  "chart.pa.mitigated": "mitigated",
  "chart.pa.stopOnSweep": "End where it's swept",
  "chart.pa.showMid": "Midline (50%)",
  "chart.pa.showLabel": "Label",
  "chart.pa.zone": "Zone",
  "chart.pa.zoneWicks": "Wicks",
  "chart.pa.zoneBody": "Body",

  // Lines
  "chart.toolDesc.trend-line": "A straight line between two points.",
  "chart.toolDesc.ray": "A line from one point through another, running on past it.",
  "chart.toolDesc.extended-line": "A line through two points, running on both ways.",
  "chart.toolDesc.arrow": "A line with an arrowhead, to point at a move.",
  "chart.toolDesc.info-line": "A line that shows the price change, bars and time between its ends.",
  "chart.toolDesc.trend-angle": "A trend line that shows its angle.",
  "chart.toolDesc.horizontal-line": "A level across the whole chart at one price.",
  "chart.toolDesc.horizontal-ray": "A level from one point on to the right.",
  "chart.toolDesc.vertical-line": "A line down the chart at one time.",
  "chart.toolDesc.cross-line": "A horizontal and a vertical line through one point.",

  // Channels and pitchforks
  "chart.toolDesc.parallel-channel": "Two parallel lines that hold a trend between them.",
  "chart.toolDesc.fib-channel": "A channel with Fibonacci levels between and beyond its sides.",
  "chart.toolDesc.disjoint-channel":
    "Two lines of their own slopes, for a widening or narrowing range.",
  "chart.toolDesc.flat-top-bottom": "A channel with one flat side, for wedges and triangles.",
  "chart.toolDesc.regression-channel":
    "A best-fit line through the closes, with bands either side.",
  "chart.toolDesc.pitchfork":
    "Andrews' pitchfork: a median line from three pivots, with parallels.",
  "chart.toolDesc.schiff-pitchfork": "A pitchfork whose handle starts halfway up the first swing.",
  "chart.toolDesc.modified-schiff-pitchfork":
    "A pitchfork whose handle starts halfway along the first swing.",
  "chart.toolDesc.inside-pitchfork":
    "A pitchfork drawn from inside the swing, for a shallower slope.",

  // Fibonacci and Gann
  "chart.toolDesc.fib-retracement": "Fibonacci levels between a swing's high and low.",
  "chart.toolDesc.fib-extension": "Extend Fibonacci levels beyond a price move.",
  "chart.toolDesc.fib-time-zone": "Vertical lines at Fibonacci intervals of time.",
  "chart.toolDesc.fib-fan": "Lines fanning out from a swing at Fibonacci ratios.",
  "chart.toolDesc.fib-extension-two-point":
    "Fibonacci targets projected from a move and its pullback.",
  "chart.toolDesc.fib-speed-resistance-fan":
    "A grid of Fibonacci ratios in price and time, with fan lines.",
  "chart.toolDesc.trend-fib-time": "Fibonacci time zones projected from a move and its pullback.",
  "chart.toolDesc.fib-circles": "Circles at Fibonacci distances from a swing.",
  "chart.toolDesc.fib-speed-resistance-arcs":
    "Arcs at Fibonacci ratios, for support in price and time.",
  "chart.toolDesc.fib-wedge": "Fibonacci arcs inside a wedge from one point.",
  "chart.toolDesc.fib-spiral": "A golden spiral, for where a move may turn.",
  "chart.toolDesc.gann-fan": "Gann angles fanning out from one pivot.",
  "chart.toolDesc.gann-box": "A box split at Gann's ratios in price and time.",
  "chart.toolDesc.gann-square": "Gann's square: price and time in balance, with its angles.",

  // Shapes
  "chart.toolDesc.rectangle": "A box over a price and time range, for zones.",
  "chart.toolDesc.rotated-rectangle": "A box that can lie at any angle.",
  "chart.toolDesc.ellipse": "An ellipse to circle an area of the chart.",
  "chart.toolDesc.circle": "A circle from its centre out.",
  "chart.toolDesc.triangle": "A triangle from three points.",
  "chart.toolDesc.path": "Connected lines ending in an arrow, for a path price may take.",
  "chart.toolDesc.polyline": "Connected lines through any number of points.",
  "chart.toolDesc.arc": "A curve through three points.",
  "chart.toolDesc.curve": "A smooth curve bent by one control point.",
  "chart.toolDesc.double-curve": "An S-shaped curve bent by two control points.",

  // Cycles
  "chart.toolDesc.cyclic-lines": "Vertical lines repeating at one interval.",
  "chart.toolDesc.time-cycles": "Arcs repeating at one interval, for time cycles.",
  "chart.toolDesc.sine-line": "A sine wave of the period and height you draw.",

  // Patterns
  "chart.toolDesc.xabcd-pattern": "A five-point harmonic pattern, with its ratios.",
  "chart.toolDesc.abcd-pattern": "Two equal legs with a pullback between, with their ratios.",
  "chart.toolDesc.head-shoulders": "A head and shoulders, with its neckline.",
  "chart.toolDesc.elliott-impulse": "An Elliott impulse wave, labelled 1 to 5.",
  "chart.toolDesc.elliott-correction": "An Elliott corrective wave, labelled A, B, C.",
  "chart.toolDesc.elliott-triangle": "An Elliott triangle: five waves narrowing, labelled A to E.",
  "chart.toolDesc.elliott-double-combo":
    "An Elliott double combination: two corrections joined, W, X, Y.",
  "chart.toolDesc.elliott-triple-combo":
    "An Elliott triple combination: three corrections joined, W, X, Y, X, Z.",
  "chart.toolDesc.gartley": "The Gartley harmonic pattern, with its ratios.",
  "chart.toolDesc.bat": "The Bat harmonic pattern, with its ratios.",
  "chart.toolDesc.butterfly": "The Butterfly harmonic pattern, with its ratios.",
  "chart.toolDesc.crab": "The Crab harmonic pattern, with its ratios.",
  "chart.toolDesc.shark": "The Shark harmonic pattern, with its ratios.",
  "chart.toolDesc.cypher": "The Cypher harmonic pattern, with its ratios.",

  // Geometric studies
  "chart.toolDesc.dedekind-tessellation":
    "A tiling of arcs from one swing, for where price may react.",
  "chart.toolDesc.sonic": "Sonic: a swing's measure projected forward in price and time.",
  "chart.toolDesc.supersonic": "Supersonic: Sonic's projection at a wider ratio.",
  "chart.toolDesc.golden-sonic": "Sonic's projection at the golden ratio.",
  "chart.toolDesc.golden-supersonic": "Supersonic's projection at the golden ratio.",

  // Arrows and marks
  "chart.toolDesc.arrow-up": "An up arrow mark on a bar.",
  "chart.toolDesc.arrow-down": "A down arrow mark on a bar.",
  "chart.toolDesc.arrow-left": "A left arrow mark.",
  "chart.toolDesc.arrow-right": "A right arrow mark.",
  "chart.toolDesc.flag-mark": "A flag on a bar, to mark a moment.",
  "chart.toolDesc.icon-stamp": "An icon placed on the chart.",
  "chart.toolDesc.price-label": "A label that shows the price where it's placed.",
  "chart.toolDesc.signpost": "A signpost on a bar with a note of your own.",

  // Forecasting
  "chart.toolDesc.long-position": "Plan a long: entry, stop and target, with the reward to risk.",
  "chart.toolDesc.short-position": "Plan a short: entry, stop and target, with the reward to risk.",
  "chart.toolDesc.forecast": "Sketch where price may go, with the change and time to get there.",

  // Volume studies
  "chart.toolDesc.anchored-vwap": "The volume-weighted average price from a bar you pick.",
  "chart.toolDesc.fixed-range-volume-profile": "The volume at each price over a range you pick.",

  // Measurers
  "chart.toolDesc.price-range": "Measure a price move, in price and percent.",
  "chart.toolDesc.date-range": "Measure a stretch of time, in bars and duration.",
  "chart.toolDesc.measure": "Measure price, percent, bars and time between two points.",

  // Price action
  "chart.toolDesc.fair-value-gap":
    "Click in or beside a gap a three-candle move left: it finds the gap, colours it by direction and shows when price fills it.",
  "chart.toolDesc.order-block":
    "Click near a swing low (bullish) or high (bearish): the last candle against the move becomes the zone, until price comes back to it. Broken, it carries on as a breaker.",
  "chart.toolDesc.liquidity":
    "Click a swing high or low: a level over the high or under the low, marked where price sweeps it.",

  // Text and notes
  "chart.toolDesc.text": "Text placed anywhere on the chart.",
  "chart.toolDesc.note": "A note pinned to a point on the chart.",
  "chart.toolDesc.callout": "Text in a box with a pointer to what it's about.",
  "chart.toolDesc.balloon": "Text in a speech balloon.",
  "chart.toolDesc.comment": "A comment bubble on the chart.",
  "chart.toolDesc.price-note": "A note tied to a price, with a line to it.",
  "chart.toolDesc.table": "A small table of your own on the chart.",
  "chart.toolDesc.brush": "Draw freehand.",
  "chart.toolDesc.highlighter": "A see-through freehand stroke to highlight an area.",
} as const;
