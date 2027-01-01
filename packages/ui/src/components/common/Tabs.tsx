import type { ReactNode } from "react";

export interface Tab<Id extends string> {
  id: Id;
  label: ReactNode;
}

interface TabsProps<Id extends string> {
  tabs: readonly Tab<Id>[];
  active: Id;
  onChange: (id: Id) => void;
  /** Rendered at the right end of the tab strip. */
  aside?: ReactNode;
  /**
   * `sub`: a smaller strip for choices within a tab, under the main one.
   * `inline`: the strip alone, to sit inside a toolbar.
   */
  variant?: "main" | "sub" | "inline";
  /** Names the strip for screen readers; needed when a panel has two. */
  label?: string;
}

export function Tabs<Id extends string>({
  tabs,
  active,
  onChange,
  aside,
  variant = "main",
  label,
}: TabsProps<Id>) {
  return (
    <div className="pd-tabs" data-variant={variant}>
      <div className="pd-tabs-list" role="tablist" aria-label={label}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={tab.id === active}
            className="pd-tab"
            onClick={() => onChange(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      {aside && <div className="pd-tabs-aside">{aside}</div>}
    </div>
  );
}
