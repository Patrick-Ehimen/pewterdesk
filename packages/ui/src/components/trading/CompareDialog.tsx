import type { Market } from "@pewterdesk/core";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { LuCheck, LuPlus, LuSearch } from "react-icons/lu";
import { t } from "../../i18n";
import { compareChoices } from "../../lib/compareSearch";
import { COMPARE_MAX } from "../../lib/flowTools";
import { TokenIcon } from "./TokenIcon";

/**
 * The search for markets to draw over the chart's, in a popup of its own.
 * It stays open, so a few can be picked at once: a click or Enter adds a
 * market, or takes it off again. It sets what the chart draws, nothing else.
 */
export function CompareDialog({
  markets,
  market,
  picked,
  onToggle,
  onClose,
}: {
  markets: readonly Market[];
  /** The chart's own. */
  market: Market;
  /** The ids already compared. */
  picked: readonly string[];
  onToggle: (id: string) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const listId = useId();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const found = compareChoices(markets, market, query);
  const at = Math.min(active, Math.max(found.length - 1, 0));
  const full = picked.length >= COMPARE_MAX;
  // Closed by the dialog itself, which gives focus back to the button.
  const close = () => ref.current?.close();
  const toggle = (m: Market | undefined) => {
    if (m && (!full || picked.includes(m.id))) onToggle(m.id);
  };

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the active option moves
  useEffect(() => {
    list.current?.querySelector("[data-active]")?.scrollIntoView?.({ block: "nearest" });
  }, [at, query]);

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((found.length + at + step) % Math.max(found.length, 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      toggle(found[at]);
      e.currentTarget.select();
    }
  };

  return (
    <dialog
      ref={ref}
      className="pd-compare"
      aria-label={t("flow.compare")}
      onClose={onClose}
      onClick={(e) => e.target === e.currentTarget && close()}
      // Escape closes this and not the menu it opened from.
      onKeyDown={(e) => e.key === "Escape" && e.stopPropagation()}
    >
      <label className="pd-compare-field">
        <LuSearch size={16} aria-hidden />
        <input
          type="text"
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={found[at] ? `${listId}-${at}` : undefined}
          aria-label={t("flow.compare.search")}
          placeholder={t("flow.compare.search")}
          autoComplete="off"
          spellCheck={false}
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={onKeyDown}
        />
      </label>
      <div ref={list} id={listId} className="pd-compare-list" role="listbox" aria-multiselectable>
        {found.map((m, i) => {
          const on = picked.includes(m.id);
          return (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the field handles the keys; this is its listbox
            <div
              key={m.id}
              id={`${listId}-${i}`}
              role="option"
              tabIndex={-1}
              aria-selected={on}
              aria-disabled={(full && !on) || undefined}
              data-active={i === at || undefined}
              className="pd-compare-option"
              onPointerMove={() => setActive(i)}
              // The field keeps the focus, for the next search.
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => toggle(m)}
            >
              <TokenIcon market={m} size={20} />
              <span>{m.symbol}</span>
              {on ? <LuCheck size={15} aria-hidden /> : <LuPlus size={15} aria-hidden />}
            </div>
          );
        })}
        {found.length === 0 && <p className="pd-compare-none">{t("flow.compare.none")}</p>}
      </div>
      <footer className="pd-compare-foot">
        <span>
          {t(full ? "flow.compare.full" : "flow.compare.count", {
            count: picked.length,
            max: COMPARE_MAX,
          })}
        </span>
        <button type="button" className="pd-flow-load" onClick={close}>
          {t("flow.compare.done")}
        </button>
      </footer>
    </dialog>
  );
}
