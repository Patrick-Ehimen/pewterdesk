import { t } from "@pewterdesk/ui";
import { LuLock } from "react-icons/lu";
import { panelLocked } from "../../lib/edition";
import { PANEL_KINDS, type PanelKind, panelTitle } from "../../lib/panels";

interface PanelPaletteProps {
  /** Kinds already on the grid: each can be there once, so these can't be added. */
  placed: ReadonlySet<PanelKind>;
  onDragStart: (kind: PanelKind) => void;
  onDragEnd: () => void;
  /** Click (or keyboard) fallback for dragging: adds the panel at the bottom. */
  onAdd: (kind: PanelKind) => void;
}

export function PanelPalette({ placed, onDragStart, onDragEnd, onAdd }: PanelPaletteProps) {
  return (
    <aside className="ws-palette" aria-label={t("palette.title")}>
      <h2>{t("palette.title")}</h2>
      <p className="pd-muted">{t("palette.help")}</p>
      <ul>
        {PANEL_KINDS.map((kind) => {
          // A panel goes in once: one that's placed can't be dragged or clicked in again.
          const there = placed.has(kind);
          // Locked in this edition: listed, so it's known to be there, but never added.
          const locked = panelLocked(kind);
          const off = there || locked;
          return (
            <li key={kind}>
              <button
                type="button"
                className="ws-palette-item"
                aria-disabled={off || undefined}
                title={locked ? t("edition.lockedHint") : there ? t("palette.already") : undefined}
                draggable={!off}
                onDragStart={(e) => {
                  if (off) return e.preventDefault();
                  // Firefox won't start a drag without data.
                  e.dataTransfer.setData("text/plain", kind);
                  onDragStart(kind);
                }}
                onDragEnd={onDragEnd}
                onClick={() => !off && onAdd(kind)}
              >
                <span className="ws-grip" aria-hidden>
                  ⠿
                </span>
                {panelTitle(kind)}
                {locked ? (
                  <span className="ws-palette-tag">
                    <LuLock size={11} aria-hidden /> {t("edition.locked")}
                  </span>
                ) : (
                  there && <span className="ws-palette-tag">{t("palette.inLayout")}</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </aside>
  );
}
