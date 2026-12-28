// The Trading rules page's explanations: the "?" tips, how much
// room is left, the editor's sentences, the presets to start from, what saving
// a change does, and the order ticket's refusals with their figures. Kept apart from en.ts; spread into every
// locale's catalogue, so the other languages show them in English until
// they're translated.
export const rulesEn = {
  // Labels the page didn't have
  "rules.label.position": "Max position size",
  "rules.label.leverage": "Max leverage",
  "rules.label.breach": "When a loss limit is reached",
  "rules.label.start": "Preset or account size",
  "rules.help.open": "What is {label}?",

  // The "?" tips
  "rules.help.on":
    "Off, no order is checked. Turning rules off waits until 00:00 UTC, the same as loosening them.",
  "rules.help.accountSize":
    "Every percentage on this page is taken from this amount. Usually it's your balance when you start. Changing it starts the rules over.",
  "rules.help.breach":
    "What reaching the daily or overall loss limit does. Warn only: a notification, nothing is blocked. Warn at 80%: a warning first, then new positions are blocked. Lock: blocked at the limit, with no warning first.",
  "rules.help.target":
    "The profit the challenge asks for, as a share of the account size. Shown as progress; it never blocks an order.",
  "rules.help.days":
    "The fewest days you must trade, and the most the challenge allows. Shown as progress; they never block an order.",
  "rules.help.daily":
    "The most you may lose in one UTC day, open losses included. Day-start balance measures from the balance at 00:00 UTC; day-start equity from the balance plus open P&L then. It resets at 00:00 UTC.",
  "rules.help.max":
    "The most the account may fall in total. Static: the floor is fixed below the account size. Trailing intraday: the floor rises with the highest equity reached, until it reaches the account size. Trailing EOD: it rises with the highest end-of-day equity.",
  "rules.help.tradeLoss":
    "What one trade may lose if its stop-loss is hit: the distance from entry to stop, times the size. Require a stop refuses an order without a stop-loss; Warn only lets it through with a warning.",
  "rules.help.position":
    "The biggest one market's position may get, counted as its full size (quantity × price), not the margin, and including what you already hold there. 200 USD of position at 10× leverage uses 20 USD of margin, and counts as 200. Each market has its own room.",
  "rules.help.leverage":
    "All your open positions added together, divided by your equity. At 10× on 2,000 USD you may hold up to 20,000 USD across every market. This is a cap of yours, not the leverage set on the venue.",
  "rules.help.tradesPerDay":
    "How many trades you may make in one UTC day, counted from 00:00 UTC. Closing or reducing a position is never blocked.",
  "rules.help.hours":
    "New positions only inside this window, in UTC. Outside it you can still close, reduce and cancel.",
  "rules.help.news":
    "No new positions this many minutes before and after a high-impact USD release (CPI, FOMC, payrolls), from the economic calendar.",
  "rules.help.coolOff":
    "After this many losing trades in a row, new positions are blocked for this long.",
  "rules.help.revenge":
    "Re-entering a market soon after a loss on it. Warn only sends a notification; Require cool-off refuses the order until the time has passed.",
  "rules.help.sizeCreep":
    "A trade much bigger than your average, right after a loss. A warning only.",
  "rules.help.overtrading":
    "Trading faster than your own 30-day pace for this time of day. A warning only.",

  // What saving does
  "rules.change.restart": "A new preset or account size also starts the rules' progress over.",
  "rules.change.inForceTip":
    "This is what's checked until your change starts. Looser values wait for 00:00 UTC.",

  // The dashboard: a change waiting
  "rules.pending.title": "Changes waiting until {time}",
  "rules.pending.body":
    "Loosening waits for the next UTC day. Until then, the rules below still apply.",
  "rules.pending.offLine": "Rules turn off",
  "rules.pending.keep": "Keep current rules",
  "rules.pending.keepTip": "Cancel the waiting change and keep the rules in force.",

  // The ticket: why, with the figures
  "rules.check.positionSize":
    "This would make the position {value} USD; your limit is {limit} USD per market.",
  "rules.check.leverage":
    "This would put {value}× your equity in open positions; your limit is {limit}×.",
  "rules.check.tradeRisk": "This risks {value} USD to its stop; a trade may risk {limit} USD.",
  "rules.check.dailyLeft":
    "This risks {value} USD to its stop; today has {limit} USD of loss left.",
  "rules.check.tradesPerDay": "You've made {value} of your {limit} trades today.",
  "rules.check.needsStop": "Add a stop-loss: your rules need one on every opening order.",
  "rules.check.pending": "Your new limit ({limit}) starts {time}.",

  // The page: how much room is left. A {name} in the lines marked "slots"
  // is a figure or a control the page puts there, so it can be moved but not
  // left out.
  "rules.page.edit": "Edit rules",
  "rules.page.add": "Add rules",
  "rules.page.waiting": "change waiting",
  "rules.page.off": "off",
  // slots
  "rules.room.day": "You can lose {amount} USD more today",
  "rules.room.account": "You can lose {amount} USD more in all",
  "rules.room.pastDay": "You're {amount} USD past today's limit",
  "rules.room.pastAccount": "You're {amount} USD past your overall limit",
  "rules.room.stoppedFor": "New positions are stopped for {time}",
  // no slots
  "rules.room.stopped": "New positions are stopped",
  "rules.room.off": "These rules are off",
  "rules.room.offBody": "Orders on this account aren't checked. Edit the rules to turn them on.",
  "rules.room.reading": "Reading your account…",
  "rules.room.readingBody": "Your limits are below. Where you stand against them follows.",
  "rules.room.unread": "This account couldn't be read",
  "rules.room.unreadBody":
    "Until it can be, new positions are refused. Closing, reducing and cancelling still work.",
  "rules.room.trades.zero": "That's less than one trade at full risk.",
  "rules.room.trades.one": "That's 1 more trade at full risk.",
  "rules.room.trades.many": "That's {count} more trades at full risk.",
  "rules.room.trades.none": "You've taken all of today's trades.",
  "rules.room.then.day": "Past that, new positions stop until 00:00 UTC.",
  "rules.room.then.account": "Past that, new positions stop until you start the rules over.",
  "rules.room.then.warn": "Your rules only warn, so nothing is refused.",
  "rules.room.lockDay":
    "Today's loss reached your limit of {limit} USD. You can open again at 00:00 UTC.",
  "rules.room.lockAccount":
    "The account fell {limit} USD, the most your rules allow. It stays stopped until you start over with another preset or account size, which waits for 00:00 UTC.",
  "rules.room.dayOf": "Day {day} of {days}",
  "rules.room.dayN": "Day {day}",
  "rules.room.minLeft": "{done} of {days} trading days",
  "rules.room.minMet": "minimum met",

  // The equity chart
  "rules.corridor.label":
    "Equity {equity} USD. Today's floor {day} USD, the account's floor {account} USD.",
  "rules.corridor.target": "Target, {amount} to go",
  "rules.corridor.targetMet": "Target reached",
  "rules.corridor.equity": "Equity now",
  "rules.corridor.day": "Today's floor, {amount} away",
  "rules.corridor.dayPast": "Today's floor, passed",
  "rules.corridor.account": "Account floor, {amount} away",
  "rules.corridor.accountPast": "Account floor, passed",
  "rules.corridor.peak": "Peak {amount}",
  "rules.corridor.static": "Fixed below your account size",
  "rules.corridor.intraday": "Climbs with your peak, never falls",
  "rules.corridor.eod": "Climbs with your best close, never falls",
  "rules.corridor.capped": "At your account size, where it stops climbing",

  // Today, as one line. Times are UTC.
  "rules.day.open": "New positions are open.",
  "rules.day.openFor": "New positions are open for another {time}.",
  "rules.day.newsSoon": "New positions pause in {time} for {title}, at {at} UTC.",
  "rules.day.newsSoonWarn": "{title} is out in {time}, at {at} UTC.",
  "rules.day.coolOff": "Cooling off after {count} losses in a row, until {at} UTC.",
  "rules.day.news": "Paused for {title}, until {at} UTC.",
  "rules.day.trades": "That's all {count} of today's trades. The count starts again at 00:00 UTC.",
  "rules.day.hours": "Outside your trading hours, which open in {time}, at {at} UTC.",
  "rules.day.hoursNever": "Your trading hours have no length, so they never open.",
  "rules.day.lock": "Closing, reducing and cancelling still work.",
  "rules.day.warnOnly": "Your rules only warn.",
  "rules.day.stopped": "Stopped until 00:00",
  "rules.day.stoppedOpen": "Stopped",
  "rules.day.coolOffMark": "Cool-off",
  "rules.day.stillOpen": "Still open",

  // Room left, a meter each
  "rules.left.title": "Room left",
  "rules.left.limits": "Your limits",
  "rules.left.tradesPerDay": "Trades a day",
  "rules.left.today": "Today's loss",
  "rules.left.none": "None",
  "rules.left.of": "{used} of {limit}",
  "rules.left.trade": "Risk per trade",
  "rules.left.tradeLast": "Your newest position risks {risk}",
  "rules.left.tradeNoStop": "Your newest position has no stop-loss",
  "rules.left.tradeNone": "No open position",
  "rules.left.market": "One market",
  "rules.left.marketUsed": "Your largest is {used} of {limit}",
  "rules.left.leverage": "Leverage, all positions",
  "rules.left.leverageUsed": "Using {used}× of {limit}×",
  "rules.left.trades": "Trades today",
  "rules.left.tradesOne": "1 trade",
  "rules.left.tradesMany": "{count} trades",
  "rules.left.tradesUsed": "{used} of {limit} taken",
  "rules.left.losses": "Losses in a row",
  "rules.left.lossesOne": "1 to a pause",
  "rules.left.lossesMany": "{count} to a pause",
  "rules.left.lossesUsed": "{used} of {limit}, then {time} without new positions",
  "rules.left.pausing": "Paused",
  "rules.left.paused": "Pause served",

  // While stopped
  "rules.can.title": "What you can still do",
  "rules.can.close": "Close or reduce a position",
  "rules.can.cancel": "Cancel an order",
  "rules.can.stop": "Move a stop closer",
  "rules.can.open": "Open or add to a position",
  "rules.can.stopAway": "Move a stop further away",
  "rules.can.yes": "Allowed",
  "rules.can.no": "Refused",
  "rules.can.manage": "Manage",

  // Tilt signals
  "rules.signal.revenge": "Back into {coin} {minutes} min after losing on it",
  "rules.signal.size": "{size} USD on that trade, usually {usual}",
  "rules.signal.pace": "{today} trades by now, usually {usual}",
  "rules.signal.quiet": "None right now",
  "rules.signal.off": "These are turned off",

  // The start: presets to one scale
  "rules.start.title": "Decide your limits before the market does",
  "rules.start.body":
    "Orders that break your rules are refused before they are sent. Closing, reducing and cancelling always work.",
  // slots
  "rules.start.for": "Rules for {account} with an account size of {size}",
  "rules.start.connect": "Connect a {venue} account to set rules for it.",
  "rules.start.connectButton": "Connect {venue}",
  "rules.start.target": "+{pct}% target",
  "rules.start.targetThen": "+{pct}% target, then +{then}%",
  "rules.start.minDaysPhase": "At least {min} trading days a phase, no deadline",
  "rules.start.payoutDays": "3 trading days before a payout",
  "rules.start.noTarget": "No target",
  "rules.start.size": "Start, {size}",
  "rules.start.daily": "−{pct}% in a day",
  "rules.start.max.static": "−{pct}% in all",
  "rules.start.max.intraday": "−{pct}% in all, trails",
  "rules.start.max.eod": "−{pct}% in all, trails at day's end",
  "rules.start.yourDaily": "Your daily limit",
  "rules.start.yourMax": "Your overall limit",
  "rules.start.minDays": "At least {min} trading days, no deadline",
  "rules.start.noDays": "No time limit",
  "rules.start.youSet": "You set every limit",
  "rules.start.use": "Use {preset}",
  "rules.start.useOwn": "Set my own",
  "rules.start.note":
    "The first four follow HyroTrader's published terms for new accounts, as of November 2026: check theirs before you start. Where there's a target, one day counts for at most 40% of it, which isn't tracked here. You can change every number before you turn them on.",
  "rules.preset.hyroCore": "Hyro Core",
  "rules.preset.classicDesc": "Two phases, the widest limits",
  "rules.preset.oneStepDesc": "One phase, less room in a day",
  "rules.preset.instantDesc": "Funded from the start",
  "rules.preset.hyroCoreDesc": "One phase, tight limits",
  "rules.preset.ownDesc": "No challenge, just limits",

  // The editor: each rule a sentence. Every {name} here is a control (slots).
  "rules.line.dailyStop": "Stop new positions after losing {pct} in a day, counted from {from}",
  "rules.line.dailyWarn": "Warn me after losing {pct} in a day, counted from {from}",
  "rules.line.max": "Never fall more than {pct} below {from}",
  "rules.line.breach": "When I reach a limit, {action}",
  "rules.line.tradeLoss": "Risk at most {pct} on a trade, and {mode} orders with no stop-loss",
  "rules.line.position": "Hold at most {amount} in one market",
  "rules.line.leverage": "Keep all positions together under {factor} my equity",
  "rules.line.trades": "Take at most {count} a day",
  "rules.line.hours": "Trade {days} from {from} to {to}",
  "rules.line.news": "Stay out {minutes} either side of big US news",
  "rules.line.noBots": "Keep live bots off this account",
  "rules.line.coolOff": "After {losses} in a row, pause for {minutes}",
  "rules.line.revenge": "If I go back into a market within {minutes} of losing on it, {mode}",
  "rules.line.sizeCreep": "If a trade is over {factor} my usual size after a loss, warn me",
  "rules.line.overtrading": "If I trade over {factor} my 30-day pace, warn me",
  "rules.line.target": "Reach {pct} profit",
  "rules.line.days": "Trade at least {min} and finish within {max}",
  // What the menus in those sentences say
  "rules.pick.balance": "the day's opening balance",
  "rules.pick.equity": "the day's opening equity",
  "rules.pick.static": "my account size",
  "rules.pick.intraday": "my highest equity",
  "rules.pick.eod": "my highest daily close",
  "rules.pick.warn": "only warn me",
  "rules.pick.warnLock": "warn me at 80%, then stop me",
  "rules.pick.lock": "stop me",
  "rules.pick.refuse": "refuse",
  "rules.pick.warnAbout": "warn me about",
  "rules.pick.weekdays": "Monday to Friday",
  "rules.pick.everyDay": "every day",
  "rules.pick.warnMe": "warn me",
  "rules.pick.refuseIt": "refuse the order",
  // What each comes to, at the end of its row
  "rules.res.aDay": "{amount} USD a day",
  "rules.res.inAll": "{amount} USD in all",
  "rules.res.warnsAt": "Warns at {amount} USD",
  "rules.res.stopsAt": "Stops at {amount} USD",
  "rules.res.warnOnly": "No order is ever refused",
  "rules.res.aTrade": "{amount} USD a trade",
  "rules.res.margin": "{amount} USD margin at {leverage}×",
  "rules.res.total": "{amount} USD at your size",
  "rules.res.taken": "{count} taken today",
  "rules.res.local": "{from}–{to} for you",
  "rules.res.nextNews": "Next: {title}, {time}",
  "rules.res.equity": "{amount} USD equity",
  "rules.unit.trades": "trades",
  "rules.unit.losses": "losses",

  "rules.section.losing": "Losing",
  "rules.section.losingBody": "The two limits that stop you.",
  "rules.section.trade": "Each trade",
  "rules.section.tradeBody": "Checked before an order is sent.",
  "rules.section.when": "When",
  "rules.section.whenBody": "New positions only.",
  "rules.section.after": "After a loss",
  "rules.section.afterBody": "The habits that make it worse.",
  "rules.section.goal": "Challenge",
  "rules.section.goalBody": "Tracked. Never blocks an order.",
  "rules.edit.preset": "Preset",
  "rules.edit.inForce": "In force now: {value}",
  "rules.edit.inForceKind": "In force now: a different setting",

  "rules.allow.title": "What these rules allow",
  "rules.allow.label":
    "On a {size} USD account: stops for the day at {day} USD, account floor {account} USD.",
  "rules.allow.target": "Up {amount}: target reached",
  "rules.allow.size": "Account size, where you start",
  "rules.allow.day": "Down {amount} in a day: new positions stop until 00:00 UTC",
  "rules.allow.dayWarns": "Down {amount} in a day: you get a warning",
  "rules.allow.account": "Down {amount} in all:",
  "rules.allow.accountPeak": "Down {amount} from your peak:",
  "rules.allow.accountClose": "Down {amount} from your best close:",
  "rules.allow.thenStops": "new positions stop",
  "rules.allow.thenWarns": "you get a warning",

  "rules.saving.new": "Ready to save",
  "rules.saving.newBody":
    "These rules apply to every new order as soon as you save. Loosening them later waits for 00:00 UTC.",
  "rules.saving.newOffBody": "Saved but off: no order is checked until you turn them on.",
  "rules.saving.none": "No changes yet",
  "rules.saving.noneBody":
    "Tightening a rule applies at once. Loosening one, or turning rules off, waits for 00:00 UTC.",
  "rules.saving.one": "1 change",
  "rules.saving.many": "{count} changes",
  "rules.saving.from": "{from} to {to}",
  "rules.saving.looser": "Looser, so it waits for 00:00 UTC",
  "rules.saving.tighter": "Tighter, so it can apply at once",
  "rules.saving.tighterWaits": "Tighter, but saved in the same set",
  "rules.saving.off": "Rules turn off",
  "rules.saving.waits":
    "Something here loosens your rules, so everything you save starts at 00:00 UTC, in {time}. Until then the current rules apply.",
  "rules.saving.now": "These only make your rules stricter, so they apply as soon as you save.",
  "rules.saving.later": "Save for 00:00 UTC",
  "rules.saving.discard": "Discard changes",
};
