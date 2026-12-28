import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { LuCornerDownLeft, LuSearch } from "react-icons/lu";
import { t } from "../../i18n";
import { isNewFeature } from "../../lib/newFeatures";
import { NewTag } from "./NewTag";

export interface PaletteItem {
  id: string;
  icon?: ReactNode;
  label: ReactNode;
  /** After the label, quieter: how an order goes, what a code opens. */
  detail?: ReactNode;
  /** At the row's right edge: a price, "2h ago", a shortcut. */
  meta?: ReactNode;
  /** Why it can't be run; the row is shown but skipped. */
  disabled?: string;
  /** What it would do, spelled out above the list while its row is the one picked. */
  preview?: PalettePreview;
  /** Run on Enter or a click. Returning `false` keeps the palette open. */
  onRun: () => boolean | undefined;
}

export interface PaletteSection {
  id: string;
  title: string;
  /** Only suggestions: Enter runs one once it's been picked, never by default. */
  suggest?: boolean;
  items: PaletteItem[];
}

/** What a typed command was understood as, above the list. */
export interface PalettePreview {
  badge: string;
  tone: "buy" | "sell" | "plain";
  title: string;
  detail?: string;
  /** At its right edge, e.g. "review" or "press Enter again". */
  hint?: string;
  /** Waiting on a second Enter. */
  armed?: boolean;
}

interface CommandPaletteProps {
  open: boolean;
  query: string;
  onQuery: (query: string) => void;
  onClose: () => void;
  placeholder: string;
  sections: PaletteSection[];
  /** Lines typed before, newest first: the up arrow on an empty line brings them back. */
  history: readonly string[];
  /** In place of the list when there's nothing to show. */
  empty: string;
}

const rowId = (id: string) => `pd-cmd-${id.replace(/\s+/g, "_")}`;

/**
 * The command palette: one line to type into, what it was understood as,
 * and the things it could mean, run with the keyboard. It only presents;
 * the app decides what each row does.
 */
export function CommandPalette({
  open,
  query,
  onQuery,
  onClose,
  placeholder,
  sections,
  history,
  empty,
}: CommandPaletteProps) {
  const items = useMemo(() => sections.flatMap((s) => s.items), [sections]);
  const runnable = items.filter((i) => !i.disabled);
  const [activeId, setActiveId] = useState<string>();
  const active =
    runnable.find((i) => i.id === activeId) ??
    sections.flatMap((s) => (s.suggest ? [] : s.items)).find((i) => !i.disabled);
  const listRef = useRef<HTMLDivElement>(null);

  // The row the keyboard is on stays in view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the row changes
  useEffect(() => {
    listRef.current?.querySelector("[data-active]")?.scrollIntoView({ block: "nearest" });
  }, [active?.id]);

  if (!open) return null;

  // The picked row's own preview. On a row without one, the command's first
  // stays, faded and without its hint, since Enter wouldn't run it.
  const preview = active?.preview ?? items.find((i) => i.preview)?.preview;
  const previewLive = Boolean(active?.preview);

  const run = (item: PaletteItem) => {
    if (item.onRun() !== false) onClose();
  };
  const move = (by: 1 | -1) => {
    if (runnable.length === 0) return;
    // With nothing picked, down starts at the first row and up at the last.
    const at = active ? runnable.indexOf(active) : by > 0 ? -1 : 0;
    setActiveId(runnable[(at + by + runnable.length) % runnable.length]?.id);
  };
  /** The line before the one shown, as in a terminal; undefined where up moves the rows. */
  const older = () => {
    if (activeId) return undefined;
    if (!query) return history[0];
    const at = history.indexOf(query);
    return at < 0 ? undefined : (history[at + 1] ?? query);
  };
  const nothing = sections.every((s) => s.suggest || s.items.length === 0);

  return createPortal(
    // biome-ignore lint/a11y/noStaticElementInteractions: a click outside closes it, as Escape does
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes it (see the input)
    <div className="pd-cmd-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="pd-cmd" role="dialog" aria-modal="true" aria-label={t("cmd.open")}>
        <div className="pd-cmd-input">
          <LuSearch className="pd-cmd-search" size={18} aria-hidden />
          <input
            // biome-ignore lint/a11y/noAutofocus: it opens to be typed into
            autoFocus
            type="text"
            role="combobox"
            aria-expanded={items.length > 0}
            aria-controls="pd-cmd-list"
            aria-activedescendant={active && rowId(active.id)}
            value={query}
            placeholder={placeholder}
            aria-label={placeholder}
            spellCheck={false}
            autoComplete="off"
            onChange={(e) => {
              setActiveId(undefined);
              onQuery(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") move(1);
              else if (e.key === "ArrowUp") {
                const line = older();
                if (line === undefined) move(-1);
                else onQuery(line);
              } else if (e.key === "Enter" && active) run(active);
              else if (e.key === "Escape") onClose();
              else return;
              e.preventDefault();
            }}
          />
          {isNewFeature("command.search") && <NewTag />}
          <kbd>esc</kbd>
        </div>

        {preview && (
          <div
            className="pd-cmd-preview"
            data-tone={preview.tone}
            data-armed={(previewLive && preview.armed) || undefined}
            data-idle={!previewLive || undefined}
            aria-live="polite"
          >
            <span className="pd-cmd-badge">{preview.badge}</span>
            <strong>{preview.title}</strong>
            {preview.detail && <span className="pd-cmd-preview-detail">{preview.detail}</span>}
            {previewLive && preview.hint && (
              <span className="pd-cmd-preview-hint">
                <kbd>
                  <LuCornerDownLeft size={12} aria-hidden />
                </kbd>
                {preview.hint}
              </span>
            )}
          </div>
        )}

        <div className="pd-cmd-list" id="pd-cmd-list" role="listbox" ref={listRef}>
          {query.trim() && nothing && <p className="pd-cmd-empty">{empty}</p>}
          {sections
            .filter((s) => s.items.length > 0)
            .map((section) => (
              <Fragment key={section.id}>
                <h3 id={`pd-cmd-title-${section.id}`}>{section.title}</h3>
                {/* biome-ignore lint/a11y/useSemanticElements: a group of options, not a form's fieldset */}
                <div role="group" aria-labelledby={`pd-cmd-title-${section.id}`}>
                  {section.items.map((item) => (
                    <button
                      key={item.id}
                      id={rowId(item.id)}
                      data-id={item.id}
                      type="button"
                      role="option"
                      aria-selected={item.id === active?.id}
                      tabIndex={-1}
                      className="pd-cmd-row"
                      data-active={item.id === active?.id || undefined}
                      disabled={Boolean(item.disabled)}
                      title={item.disabled}
                      onMouseMove={() => !item.disabled && setActiveId(item.id)}
                      onClick={() => run(item)}
                    >
                      {item.icon && (
                        <span className="pd-cmd-icon" aria-hidden>
                          {item.icon}
                        </span>
                      )}
                      <span className="pd-cmd-label">{item.label}</span>
                      {item.detail && <span className="pd-cmd-detail">{item.detail}</span>}
                      <span className="pd-cmd-meta">{item.disabled ?? item.meta}</span>
                    </button>
                  ))}
                </div>
              </Fragment>
            ))}
        </div>

        <footer className="pd-cmd-foot">
          {!query && history.length > 0 && (
            <span>
              <kbd>↑</kbd> {t("cmd.recent")}
            </span>
          )}
          <span>
            <kbd>↑↓</kbd> {t("cmd.move")}
          </span>
          <span>
            <kbd>
              <LuCornerDownLeft size={11} aria-hidden />
            </kbd>{" "}
            {t("cmd.run")}
          </span>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
