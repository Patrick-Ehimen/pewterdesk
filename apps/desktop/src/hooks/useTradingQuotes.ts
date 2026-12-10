import { t } from "@pewterdesk/ui";
import { useEffect } from "react";
import { notifyEvent } from "../lib/notifications";
import {
  afterShown,
  loadQuoteState,
  pickQuote,
  QUOTE_START_DELAY_MS,
  type Quote,
  quoteDue,
  quotePool,
  saveQuoteState,
} from "../lib/tradingQuotes";
import { currentNoteTexts } from "./useNotes";

/** How often it looks whether a quote is due. */
const CHECK_MS = 60 * 1000;

/** A quote's words, in the app's language for a built-in one. */
export const quoteText = (quote: Quote): string =>
  quote.kind === "builtin" ? t(`quote.${quote.id}`) : quote.text;

/**
 * Shows a trading quote now, if one is due (or `always`), and counts it as
 * the last. Whether one showed. The Settings list's "Show one now" sends
 * one whatever the time.
 */
export function showTradingQuote(always = false): boolean {
  const now = Date.now();
  const state = loadQuoteState();
  if (!always && !quoteDue(state, now)) return false;
  const quote = pickQuote(quotePool(currentNoteTexts(), state.hidden), state.recent);
  if (!quote) return false;
  saveQuoteState(afterShown(state, quote, now));
  notifyEvent({
    type: "quote",
    title: quote.source ?? t("quotes.yours"),
    body: `“${quoteText(quote)}”`,
    tone: "neutral",
    // Its kind's own sound, if that's on (off to start).
    sound: "alert",
  });
  return true;
}

/**
 * A trading quote as a notification at least every 6 hours while the app
 * runs: when it opens, if 6 hours have gone since the last (a moment after
 * the start), and every 6 hours after. A toast in the app, a desktop
 * notification while it's in the background, as Settings > Notifications
 * says for quotes. Nothing with the app quit. When the last one showed is
 * kept on this machine, so a restart doesn't bring another.
 */
export function useTradingQuotes() {
  useEffect(() => {
    const check = () => void showTradingQuote();
    let every: ReturnType<typeof setInterval> | undefined;
    const start = setTimeout(() => {
      check();
      every = setInterval(check, CHECK_MS);
    }, QUOTE_START_DELAY_MS);
    return () => {
      clearTimeout(start);
      clearInterval(every);
    };
  }, []);
}
