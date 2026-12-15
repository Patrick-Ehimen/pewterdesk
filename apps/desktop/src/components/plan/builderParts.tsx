import { t } from "@pewterdesk/ui";
import { type ReactNode, type RefObject, useEffect, useRef, useState } from "react";
import { LuCheck, LuPlus } from "react-icons/lu";
import type { Done } from "../../lib/planBuilder";
import { MultiDropdown } from "./Dropdown";
import { Track } from "./insightParts";
import { TIMEFRAMES, timeframesOf } from "./parts";

/**
 * The plan and playbook builders' frame (mockups 114 and 117): the sections
 * down the left with how far each is written, each section a panel, and the
 * one the trader is in marked as they scroll. Styles in planBuilder.css
 * (`jb-*`), panels from planInsights.css (`jx-*`).
 */

export const sectionDomId = (id: string) => `jb-sec-${id}`;

/** Written, half written, or not yet, as a small mark. */
export function DoneMark({ done }: { done: Done }) {
  return (
    <span className="jb-done" data-done={done} title={t(`plan.b.done.${done}` as const)}>
      {done === "done" && <LuCheck size={9} strokeWidth={3} aria-hidden />}
      <span className="pd-visually-hidden">{t(`plan.b.done.${done}` as const)}</span>
    </span>
  );
}

export interface NavItem {
  id: string;
  label: string;
  icon: ReactNode;
  done: Done;
}

export interface NavGroup {
  label?: string;
  items: readonly NavItem[];
}

/** Brings a section into view, in the scrolling page. */
export function goToSection(id: string) {
  document.getElementById(sectionDomId(id))?.scrollIntoView({ behavior: "smooth", block: "start" });
}

/** The section on screen: the last one whose top has passed the upper third. */
export function useSpy(ids: readonly string[]): string | undefined {
  const [on, setOn] = useState<string | undefined>(ids[0]);
  const key = ids.join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` stands for the ids
  useEffect(() => {
    const els = ids
      .map((id) => document.getElementById(sectionDomId(id)))
      .filter((el): el is HTMLElement => el !== null);
    if (!els.length || typeof IntersectionObserver === "undefined") return;
    const seen = new Map<string, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          seen.set(e.target.id, e.isIntersecting ? e.boundingClientRect.top : NaN);
        const visible = [...seen.entries()].filter(([, top]) => !Number.isNaN(top));
        visible.sort((a, b) => a[1] - b[1]);
        const first = visible[0]?.[0];
        if (first) setOn(first.slice("jb-sec-".length));
      },
      { rootMargin: "-15% 0px -55% 0px" },
    );
    for (const el of els) io.observe(el);
    return () => io.disconnect();
  }, [key]);
  return on;
}

/** The builder's left column: what it is, how much is done, and its sections. */
export function BuilderNav({
  icon,
  title,
  sub,
  doneLabel,
  done,
  total,
  share,
  groups,
  active,
  onAdd,
  addLabel,
}: {
  icon: ReactNode;
  title: string;
  sub: string;
  doneLabel: string;
  done: number;
  total: number;
  share: number;
  groups: readonly NavGroup[];
  active?: string;
  onAdd?: () => void;
  addLabel?: string;
}) {
  return (
    <nav className="jb-nav" aria-label={title}>
      <div className="jb-nav-head">
        <span className="jb-nav-title">
          <span className="jx-icon">{icon}</span>
          <span>
            <strong>{title}</strong>
            <span className="jb-muted">{sub}</span>
          </span>
        </span>
        <span className="jb-nav-meter">
          <span>{doneLabel}</span>
          <span className="pd-num">{t("plan.b.nOfM", { n: done, m: total })}</span>
        </span>
        <Track share={share} accent />
      </div>
      {groups.map((g, gi) => {
        const finished = g.items.filter((i) => i.done === "done").length;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: groups are fixed in order
          <div className="jb-nav-group" key={gi}>
            {g.label && (
              <span className="jb-nav-label">
                {g.label}
                <span className="pd-num">
                  {finished}/{g.items.length}
                </span>
              </span>
            )}
            {g.items.map((i) => (
              <button
                key={i.id}
                type="button"
                className="jb-nav-item"
                aria-current={i.id === active ? "location" : undefined}
                onClick={() => goToSection(i.id)}
              >
                <span className="jb-nav-icon">{i.icon}</span>
                <span className="jb-nav-text">{i.label}</span>
                <DoneMark done={i.done} />
              </button>
            ))}
          </div>
        );
      })}
      {onAdd && (
        <button type="button" className="jb-nav-add" onClick={onAdd}>
          <LuPlus size={13} aria-hidden /> {addLabel}
        </button>
      )}
    </nav>
  );
}

/** One section of a builder: a panel with an id the nav scrolls to. */
export function Section({
  id,
  icon,
  title,
  sub,
  actions,
  children,
}: {
  id: string;
  icon: ReactNode;
  title: ReactNode;
  sub?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={sectionDomId(id)} className="jx-panel jb-section">
      <header className="jx-head">
        <span className="jx-icon">{icon}</span>
        <div className="jx-titles">
          <h3>{title}</h3>
          {sub && <p>{sub}</p>}
        </div>
        {actions && <div className="jx-actions">{actions}</div>}
      </header>
      <div className="jb-section-body">{children}</div>
    </section>
  );
}

/** A small label over a control, the builders' own (no `Field` card look). */
export function Labeled({
  label,
  children,
  hint,
  wide,
}: {
  label: string;
  children: ReactNode;
  hint?: ReactNode;
  wide?: boolean;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: the control is the child
    <label className="jb-labeled" data-wide={wide || undefined}>
      <span className="jb-label">{label}</span>
      {children}
      {hint && <span className="jb-hint">{hint}</span>}
    </label>
  );
}

/** A choice drawn as a card: an icon, a name and a line, picked or not. */
export function ChoiceCard({
  icon,
  title,
  line,
  on,
  onClick,
}: {
  icon: ReactNode;
  title: string;
  line: string;
  on: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="jb-choice" aria-pressed={on} onClick={onClick}>
      <span className="jb-choice-icon">{icon}</span>
      <strong>{title}</strong>
      <span>{line}</span>
      {on && <span className="jb-choice-dot" aria-hidden />}
    </button>
  );
}

/** A half-circle gauge in brass, 0 to 100, its figure in the middle. */
export function Gauge({ value, children }: { value: number; children: ReactNode }) {
  const W = 180;
  const r = 70;
  const cx = W / 2;
  const cy = 86;
  const v = Math.max(0, Math.min(100, value)) / 100;
  const at = (share: number) => {
    const a = Math.PI * (1 - share);
    return [cx + r * Math.cos(a), cy - r * Math.sin(a)] as const;
  };
  const [x0, y0] = at(0);
  const [x1, y1] = at(1);
  const [xv, yv] = at(v);
  return (
    <div className="jb-gauge">
      <svg viewBox={`0 0 ${W} 100`} aria-hidden>
        <path d={`M${x0},${y0} A${r},${r} 0 0 1 ${x1},${y1}`} className="jb-gauge-track" />
        {v > 0 && (
          <path d={`M${x0},${y0} A${r},${r} 0 0 1 ${xv},${yv}`} className="jb-gauge-fill" />
        )}
        <circle cx={xv} cy={yv} r={6} className="jb-gauge-knob" />
      </svg>
      <div className="jb-gauge-label">{children}</div>
    </div>
  );
}

/** The 24 hours with a window marked, as the templates and the plan's figures show a session. */
export function DayStrip({ start, end, days }: { start: string; end: string; days?: number }) {
  const mins = (s: string) => {
    const [h, m] = s.split(":").map(Number);
    return ((h ?? 0) * 60 + (m ?? 0)) / 1440;
  };
  const a = mins(start);
  const b = mins(end);
  const spans: [number, number][] =
    b > a
      ? [[a, b]]
      : [
          [a, 1],
          [0, b],
        ];
  return (
    <span className="jb-strip" aria-hidden data-days={days}>
      {spans.map(([x, y]) => (
        <i key={x} style={{ left: `${x * 100}%`, width: `${(y - x) * 100}%` }} />
      ))}
    </span>
  );
}

/** The timeframes read, as "15m entry · 1h bias": the shortest enters, the longest sets the bias. */
export function timeframesLine(list: string[]): string {
  if (list.length === 0) return t("plan.b.tfNone");
  if (list.length === 1) return list[0] ?? "";
  if (list.length === 2)
    return t("plan.b.tfEntryBias", { entry: list[0] ?? "", bias: list[1] ?? "" });
  return list.join(" · ");
}

/** The timeframes as a field like the others, opening a list to tick. Keeps at least one. */
export function TimeframeSelect({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  const now = timeframesOf(value);
  return (
    <MultiDropdown
      label={label}
      values={now}
      options={TIMEFRAMES.map((tf) => ({ value: tf as string, label: tf }))}
      summary={timeframesLine(now)}
      onChange={(next) => {
        if (next.length) onChange(timeframesOf(next.join(", ")).join(", "));
      }}
    />
  );
}

/**
 * The builders' columns: the section nav and the rail stand the height of the
 * page's scrolling body (`--jb-view`, measured), sticky as the middle scrolls.
 */
export function BuilderLayout({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useViewHeight(ref);
  return (
    <div ref={ref} className="jb-layout">
      {children}
    </div>
  );
}

function useViewHeight(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    const body = el?.closest<HTMLElement>(".jr-body");
    if (!el || !body) return;
    const set = () => el.style.setProperty("--jb-view", `${body.clientHeight}px`);
    set();
    const watch = new ResizeObserver(set);
    watch.observe(body);
    return () => watch.disconnect();
  }, [ref]);
}
