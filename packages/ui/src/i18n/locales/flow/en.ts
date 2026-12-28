// Order flow: the price ladder, the merged order book, the footprint chart
// type and book heatmap, and the iceberg and swarm algos. Kept apart from
// en.ts; spread into every locale's catalogue, so the other languages show
// it in English until it's translated.
export const flowEn = {
  "panel.ladder": "Price ladder",
  "panel.mergedBook": "Merged book",
  "preset.Order flow": "Order flow",
  "preset.Order flow.desc":
    "Trade from the price ladder beside the chart, with every venue's book for the coin as one, the algos, your account and positions.",

  "chart.type.footprint": "Footprint",
  "view.chart.heatmap": "Order book heatmap",
  "feature.new": "New",

  "algo.kind.iceberg": "Iceberg",
  "algo.kind.swarm": "Swarm",
  "algo.price": "Price",
  "algo.display": "Show at once",
  "algo.orders": "Orders",
  "algo.spread": "Spread",
  "algo.postOnly": "Post only",
  "algo.problem.display": "Show more than zero and no more than the size.",
  "algo.problem.spread": "A spread from 0.01% to 5%.",
  "algo.problem.swarmCount": "From 2 to 20 orders.",
  "algo.preview.iceberg":
    "Shows {display} {base} at {price} at a time; the next goes up as each fills.",
  "algo.preview.swarm":
    "{count} limit orders from the best price to {spread}% behind it, each kept there as the price moves.",
  "algo.reason.cancelled": "its order was cancelled on the venue",

  "ladder.noMarket": "Pick a market to see its ladder.",
  "ladder.size": "Size",
  "ladder.group": "Row size",
  "ladder.follow": "Keep the price in the middle",
  "ladder.arm": "Click to trade",
  "ladder.armed": "Armed",
  "ladder.paper": "Orders go to the {account} account.",
  "ladder.col.mine": "Mine",
  "ladder.col.bid": "Bid",
  "ladder.col.price": "Price",
  "ladder.col.ask": "Ask",
  "ladder.col.traded": "Traded",
  "ladder.orderHint": "Drag to another price to move it.",
  "ladder.cancelOrder": "Cancel order",
  "ladder.buyAt": "Buy at {price}",
  "ladder.sellAt": "Sell at {price}",
  "ladder.cantTrade": "This account can't trade here.",
  "ladder.notArmed": "Turn on Click to trade first.",
  "ladder.refused.size": "Enter a size.",
  "ladder.refused.minSize": "Below the market's minimum size.",
  "ladder.refused.crosses":
    "That price is across the spread: the ladder only rests orders. Use the ticket to take.",
  "ladder.refused.noBook": "Waiting for the order book.",
  "ladder.noReplay": "The ladder doesn't trade during a bar replay.",
  "ladder.noAccount": "Connect an account to trade from the ladder.",

  "mergedBook.noCoin": "Pick a market to see its coin across venues.",
  "mergedBook.bucket": "Bucket",
  "mergedBook.best": "Best bid {bid} ({bidVenue}) · ask {ask} ({askVenue})",
  "mergedBook.loading": "loading",
  "mergedBook.error": "unavailable",
  "mergedBook.notListed": "not listed",
  "mergedBook.empty": "No venue's book for this coin yet.",
  "mergedBook.price": "Price",
  "mergedBook.size": "Size",
  "mergedBook.total": "Total",
  "mergedBook.spread": "Spread {spread} ({bps} bps)",
  "mergedBook.view": "Book view",
  "mergedBook.view.both": "Bids and asks",
  "mergedBook.view.bids": "Bids only",
  "mergedBook.view.asks": "Asks only",
  "mergedBook.view.side": "Side by side",
} as const;
