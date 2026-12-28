// The walkthrough shown the first time the app opens, and again from
// Settings. Kept apart from en.ts; spread into every locale's catalogue, so
// the other languages show it in English until it's translated.
export const tourEn = {
  "tour.stepOf": "{step} of {total}",
  "tour.skip": "Skip tour",
  "tour.skipTo": "Skip to {page}",
  "tour.back": "Back",
  "tour.next": "Next",
  "tour.start": "Show me around",
  "tour.done": "Start trading",

  "tour.welcome.title": "Welcome to PewterDesk",
  "tour.welcome.body":
    "A look at each page, one part at a time. Skip ahead to the next page or leave whenever you like: you can take the tour again from Settings.",
  "tour.pages.title": "Every page is in this menu",
  "tour.pages.body":
    "You're on Trade. Open the menu for the other pages: charts, screener, maps, news and more. The + opens another tab, so you can keep several at hand.",
  "tour.venues.title": "Pick an exchange",
  "tour.venues.body":
    "Each logo is a venue. Click one and the whole screen follows: its markets, its prices and your account there.",
  "tour.market.title": "Pick a market",
  "tour.market.body":
    "The market on screen. Click it to search every market on the venue, and star the ones you want to keep close.",
  "tour.chart.title": "Read the chart",
  "tour.chart.body":
    "Change the interval, add indicators, and draw with the tools down the side. The tabs above it hold market depth, the screener and your watchlist.",
  "tour.book.title": "Watch the order book",
  "tour.book.body":
    "Live bids and asks, with the spread between them, and the trades as they happen.",
  "tour.ticket.title": "Place an order",
  "tour.ticket.body":
    "Choose a side, an order type and a size. You can set a take-profit and a stop-loss before you send it.",
  "tour.paper.title": "Practise with paper money",
  "tour.paper.body":
    "Hyperliquid and Aster have a Live / Paper switch here. Paper fills a simulated account at live prices, so nothing you send is real.",
  "tour.paper.webBody":
    "On Hyperliquid and Aster your orders go to a paper account: simulated money, filled at live prices. Nothing you send here is real.",
  "tour.connect.title": "Connect when you're ready",
  "tour.connect.body":
    "Add a wallet or an exchange API key. Keys are kept on this device, never on a server of ours, and live trading stays off until you turn it on for an account.",
  "tour.connect.webBody":
    "The web terminal is for market data and paper trading. To trade a real account, use the desktop app, where your keys stay on your own machine.",
  "tour.positions.title": "Follow your positions",
  "tour.positions.body":
    "What you hold, your open orders and your history. Close a position or change its take-profit and stop-loss from here.",
  "tour.tools.title": "Your shortcuts",
  "tour.tools.body":
    "Search finds any market or page ({key}). Beside it are quick trade, notes, price alerts and notifications. The arrows open layout, language, theme and settings.",
  "tour.screener.title": "Find something to trade",
  "tour.screener.body":
    "The Screener ranks a venue's markets by what you choose, such as price change, volume, funding or RSI. Click a row for that market's details.",

  "tour.charts.title": "Watch several charts at once",
  "tour.charts.body":
    "Pick a grid, then give each chart its own market and interval. Sync ties them together, so one change moves them all.",

  "tour.maps.title": "See the whole market",
  "tour.maps.body":
    "Maps reads every market on the venue at once. The top row is the kind of question, the chips under it are the maps. Here are four worth knowing.",
  "tour.mapRsi.title": "RSI heatmap",
  "tour.mapRsi.body":
    "Every market placed by its RSI: the top has run hot, the bottom has sold off. Click a market for its readings.",
  "tour.mapScanner.title": "Scanner",
  "tour.mapScanner.body":
    "One table of trend, key levels, stretch and volatility for every market. Filter it down to the setups you trade.",
  "tour.mapFunding.title": "Funding across venues",
  "tour.mapFunding.body":
    "What longs pay shorts, or the reverse, for the same coin on each exchange. A wide gap shows where holding costs less.",
  "tour.mapLiq.title": "Liquidation heatmap",
  "tour.mapLiq.body":
    "Where leveraged positions would likely be forced to close. The bright bands are estimates, not reported orders.",

  "tour.news.title": "Keep up with the news",
  "tour.news.body":
    "Exchange announcements and crypto headlines in one feed. Filter it to listings, delistings or your own positions, and turn sources on and off at the right.",
  "tour.news.webBody":
    "Exchange announcements such as listings, delistings and maintenance. The desktop app adds headlines from crypto news sites.",
  "tour.newsCalendar.title": "See what's coming",
  "tour.newsCalendar.body":
    "Switch to Calendar to lay the same items out by day, with each announcement at the time it takes effect.",

  "tour.ai.title": "Ask an analyst",
  "tour.ai.body":
    "PewterDesk AI answers questions about the market and can mark levels on a chart. It uses your own key for Claude, Gemini, ChatGPT, Mistral or OpenRouter's free models, and it can't place orders.",
  "tour.traders.title": "See what top traders hold",
  "tour.traders.body":
    "Public leaderboards from Hyperliquid and OKX. Star a trader to follow them and hear when they open or close a position. Nothing is copied for you.",
  "tour.ideas.title": "Keep your trade ideas",
  "tour.ideas.body":
    "Write down a coin you're watching, why, and the prices that matter. It tells you when price reaches a level. Ideas need a sign-in, so they can be saved.",

  "tour.planToday.title": "Start the day with a check-in",
  "tour.planToday.body":
    "Plan & journal is where you prepare and look back. Today walks you through your plan, the day's news, your bias and how ready you feel. It needs a sign-in, so it can be saved.",
  "tour.planToday.webBody":
    "Plan & journal is where you prepare and look back. It's in the desktop app for now, and here's what it does. Today walks you through your plan, the day's news and your bias.",
  "tour.planPlan.title": "Write your trading plan",
  "tour.planPlan.body":
    "Your goal, risk, hours and routine, from a template or from scratch. Playbooks, the next tab, describes each setup you trade and keeps its record.",
  "tour.planJournal.title": "Journal every trade",
  "tour.planJournal.body":
    "Your closed trades are filled in by day. Add notes, screenshots and what you'd do differently, and each day gets a discipline score.",
  "tour.planReview.title": "Review what works",
  "tour.planReview.body":
    "Your week or last 90 days against the plan: results by playbook, rules you broke, and what following the plan would have made.",

  "tour.rules.title": "Set your own limits",
  "tour.rules.body":
    "Choose a daily loss limit, maximum drawdown, risk per trade, trades a day, trading hours and more. Each connected account has its own set.",
  "tour.rules.webBody":
    "Choose a daily loss limit, maximum drawdown, risk per trade, trades a day, trading hours and more. Rules belong to a connected account, so you set them in the desktop app.",
  "tour.rulesHold.title": "Rules that hold you to it",
  "tour.rulesHold.body":
    "An order that breaks a rule is refused before it's sent. Closing a position always goes through. Tightening a rule applies at once; loosening one waits until 00:00 UTC.",

  "tour.backtest.title": "Test a strategy on the past",
  "tour.backtest.body":
    "Pick a market and a ready-made strategy, then run it on the venue's own price history. You see what it would have made after costs, next to simply holding.",
  "tour.backtest.webBody":
    "Pick a market and a ready-made strategy, and open it on the canvas to see how it works or change it. Running the test needs the desktop app for now.",
  "tour.backtestTabs.title": "From idea to proof",
  "tour.backtestTabs.body":
    "Builder is where you draw the rules. Results and Report show how it did, Robustness and Optimize check it wasn't luck, and Compare puts strategies side by side.",

  "tour.settings.title": "That's the tour",
  "tour.settings.body":
    "Language, theme, hotkeys and layouts are all in Settings. Come back here whenever you want to take the tour again.",

  "settings.tour": "App tour",
  "settings.tourHelp": "Walk through the app again, one part at a time.",
  "settings.tourButton": "Take the tour",
};
