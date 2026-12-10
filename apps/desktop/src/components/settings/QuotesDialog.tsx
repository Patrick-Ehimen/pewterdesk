import { Switch, t } from "@pewterdesk/ui";
import { useEffect, useMemo, useState } from "react";
import { LuQuote, LuSend, LuX } from "react-icons/lu";
import { currentNoteTexts } from "../../hooks/useNotes";
import { quoteText, showTradingQuote } from "../../hooks/useTradingQuotes";
import {
  builtinQuotes,
  loadQuoteState,
  ownQuotes,
  type Quote,
  quoteKey,
  saveQuoteState,
  withHidden,
} from "../../lib/tradingQuotes";

function QuoteRow({ quote, children }: { quote: Quote; children?: React.ReactNode }) {
  return (
    <li className="quotes-row">
      <LuQuote size={14} aria-hidden className="quotes-mark" />
      <div className="quotes-words">
        <p>{quoteText(quote)}</p>
        <small>{quote.source ?? t("quotes.yours")}</small>
      </div>
      {children}
    </li>
  );
}

/**
 * Every trading quote the notifications draw from: the built-in ones, each
 * of which can be hidden, and the trader's own from their notes (a line
 * starting with "> "). "Show one now" sends one as a notification at once.
 */
export function QuotesDialog({ onClose }: { onClose: () => void }) {
  const [state, setState] = useState(loadQuoteState);
  const [sent, setSent] = useState<"sent" | "none">();
  const builtin = useMemo(builtinQuotes, []);
  const own = useMemo(() => ownQuotes(currentNoteTexts()), []);
  const shownCount = builtin.length - state.hidden.length + own.length;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const toggle = (id: string, show: boolean) => {
    const q = builtin.find((b) => b.kind === "builtin" && b.id === id);
    if (q?.kind !== "builtin") return;
    // Read again: a quote may have shown since the dialog opened.
    const next = withHidden(loadQuoteState(), q.id, !show);
    saveQuoteState(next);
    setState(next);
  };

  return (
    <div className="quotes-scrim">
      <div className="quotes-dialog" role="dialog" aria-modal="true" aria-label={t("quotes.all")}>
        <header className="quotes-head">
          <h2>{t("quotes.all")}</h2>
          <span className="quotes-count">{t("quotes.inRotation", { n: shownCount })}</span>
          <button
            type="button"
            className="pd-icon-button"
            aria-label={t("quotes.close")}
            onClick={onClose}
          >
            <LuX size={16} aria-hidden />
          </button>
        </header>
        <p className="quotes-intro">{t("quotes.intro")}</p>

        <div className="quotes-body">
          <h3 className="quotes-group">{t("quotes.builtin", { n: builtin.length })}</h3>
          <ul className="quotes-list">
            {builtin.map((q) =>
              q.kind === "builtin" ? (
                <QuoteRow key={quoteKey(q)} quote={q}>
                  <Switch
                    checked={!state.hidden.includes(q.id)}
                    onChange={(on) => toggle(q.id, on)}
                    label={t("quotes.include", { source: q.source })}
                  />
                </QuoteRow>
              ) : null,
            )}
          </ul>

          <h3 className="quotes-group">{t("quotes.own", { n: own.length })}</h3>
          {own.length > 0 ? (
            <ul className="quotes-list">
              {own.map((q) => (
                <QuoteRow key={quoteKey(q)} quote={q} />
              ))}
            </ul>
          ) : (
            <p className="quotes-empty">{t("quotes.ownEmpty")}</p>
          )}
        </div>

        <footer className="quotes-foot">
          {sent && (
            <span className="quotes-sent" role="status">
              {t(sent === "sent" ? "quotes.sent" : "quotes.noneToSend")}
            </span>
          )}
          <button
            type="button"
            className="settings-button"
            onClick={() => {
              const ok = showTradingQuote(true);
              setState(loadQuoteState());
              setSent(ok ? "sent" : "none");
            }}
          >
            <LuSend size={13} aria-hidden />
            {t("quotes.showNow")}
          </button>
        </footer>
      </div>
    </div>
  );
}
