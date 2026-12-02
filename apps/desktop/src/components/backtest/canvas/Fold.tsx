import { t } from "@pewterdesk/ui";
import { useCallback, useState } from "react";
import { LuPanelLeftOpen, LuPanelRightOpen } from "react-icons/lu";

/** A panel's folded state, kept on this machine (`pd.backtest.fold.<key>`). */
export function useFold(key: string): [boolean, (v: boolean) => void] {
  const storeKey = `pd.backtest.fold.${key}`;
  const [folded, setFolded] = useState(() => {
    try {
      return localStorage.getItem(storeKey) === "1";
    } catch {
      return false;
    }
  });
  const set = useCallback(
    (v: boolean) => {
      setFolded(v);
      try {
        localStorage.setItem(storeKey, v ? "1" : "0");
      } catch {
        // Full or off: kept for this session.
      }
    },
    [storeKey],
  );
  return [folded, set];
}

/** A folded panel: a slim rail with its name, opened again by a click. */
export function Rail({
  label,
  side,
  onOpen,
}: {
  label: string;
  /** Which edge of the canvas it sits on; the icon points into the page. */
  side: "left" | "right";
  onOpen: () => void;
}) {
  const Icon = side === "left" ? LuPanelLeftOpen : LuPanelRightOpen;
  return (
    <button
      type="button"
      className="lab-panel gx-rail"
      title={t("bt.g.open", { panel: label })}
      aria-label={t("bt.g.open", { panel: label })}
      onClick={onOpen}
    >
      <Icon size={15} aria-hidden />
      <span>{label}</span>
    </button>
  );
}
