import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { LuCheck, LuChevronDown } from "react-icons/lu";

/**
 * The Plan page's own dropdowns, in place of the browser's: a field that opens
 * a list (one pick or several), and a text box with suggestions. The list is
 * drawn over the page (a portal, fixed where its field is), so a panel's
 * `overflow: hidden` never cuts it off; it follows the field as the page
 * scrolls, and closes on Escape, Tab or a click elsewhere. Styles are
 * `jb-dd*` and `jb-menu*` in planBuilder.css.
 */

export interface Option<T> {
  value: T;
  label: ReactNode;
  /** A label hue (as tags have): a dot in the list, and the field's colour when picked. */
  hue?: number;
}

const hueVar = (hue: number) => ({ "--tag-h": hue }) as CSSProperties;

/** Where the list goes: under its field, or over it where there's no room below. */
function useMenuPlace(
  open: boolean,
  anchor: RefObject<HTMLElement | null>,
  menu: RefObject<HTMLElement | null>,
) {
  const [place, setPlace] = useState<{ top: number; left: number; width: number }>();
  const measure = useCallback(() => {
    const a = anchor.current?.getBoundingClientRect();
    if (!a) return;
    const h = menu.current?.offsetHeight ?? 0;
    const below = a.bottom + 4;
    const top = below + h > window.innerHeight - 8 && a.top - h - 4 > 8 ? a.top - h - 4 : below;
    const width = Math.max(a.width, 140);
    const left = Math.min(a.left, window.innerWidth - width - 8);
    setPlace({ top, left: Math.max(8, left), width });
  }, [anchor, menu]);
  useLayoutEffect(() => {
    if (!open) return;
    measure();
    // Once more, now the list has a height to place it by.
    const frame = requestAnimationFrame(measure);
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
    };
  }, [open, measure]);
  return place;
}

/** Closes the list on a press outside both the field and the list. */
function useOutside(open: boolean, refs: RefObject<HTMLElement | null>[], close: () => void) {
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => {
      const target = e.target as Node;
      if (!refs.some((r) => r.current?.contains(target))) close();
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open, refs, close]);
}

function Menu({
  id,
  open,
  anchor,
  menuRef,
  label,
  multi,
  children,
}: {
  id: string;
  open: boolean;
  anchor: RefObject<HTMLElement | null>;
  menuRef: RefObject<HTMLDivElement | null>;
  label: string;
  multi?: boolean;
  children: ReactNode;
}) {
  const place = useMenuPlace(open, anchor, menuRef);
  if (!open) return null;
  return createPortal(
    <div
      ref={menuRef}
      id={id}
      className="jb-menu"
      role="listbox"
      aria-label={label}
      aria-multiselectable={multi || undefined}
      style={
        place
          ? { top: place.top, left: place.left, minWidth: place.width }
          : { visibility: "hidden" }
      }
      // Keep focus in the field while the list is used with the pointer.
      onMouseDown={(e) => e.preventDefault()}
    >
      {children}
    </div>,
    document.body,
  );
}

function OptionRow({
  selected,
  active,
  multi,
  onPick,
  onHover,
  hue,
  children,
}: {
  selected: boolean;
  active: boolean;
  multi?: boolean;
  hue?: number;
  onPick: () => void;
  onHover: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest" });
  }, [active]);
  return (
    <div
      ref={ref}
      role="option"
      aria-selected={selected}
      data-active={active || undefined}
      className="jb-menu-opt"
      // Keys go to the field that opened the list; a row is still reachable on its own.
      tabIndex={-1}
      onMouseEnter={onHover}
      onClick={onPick}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onPick();
        }
      }}
    >
      {multi && (
        <span className="jb-menu-box">
          {selected && <LuCheck size={11} strokeWidth={3} aria-hidden />}
        </span>
      )}
      {hue !== undefined && <span className="jb-menu-dot" style={hueVar(hue)} aria-hidden />}
      <span className="jb-menu-text">{children}</span>
      {!multi && selected && <LuCheck size={13} className="jb-menu-tick" aria-hidden />}
    </div>
  );
}

/** Arrow keys, Home / End, Enter and Escape over a list, for the field that opens it. */
function listKeys(
  e: KeyboardEvent,
  {
    open,
    setOpen,
    count,
    active,
    setActive,
    pick,
  }: {
    open: boolean;
    setOpen: (open: boolean) => void;
    count: number;
    active: number;
    setActive: (i: number) => void;
    pick: (i: number) => void;
  },
): boolean {
  const move = (i: number) => setActive(count ? (i + count) % count : -1);
  switch (e.key) {
    case "ArrowDown":
      if (!open) setOpen(true);
      else move(active + 1);
      return true;
    case "ArrowUp":
      if (!open) setOpen(true);
      else move(active - 1);
      return true;
    case "Home":
      if (!open) return false;
      move(0);
      return true;
    case "End":
      if (!open) return false;
      move(count - 1);
      return true;
    case "Enter":
      if (!open || active < 0) return false;
      pick(active);
      return true;
    case "Escape":
      if (!open) return false;
      setOpen(false);
      return true;
    case "Tab":
      setOpen(false);
      return false;
    default:
      return false;
  }
}

type Look = "field" | "pick" | "chip" | "quiet";

const LOOK_CLASS: Record<Look, string> = {
  field: "jb-dd jb-dd-field",
  pick: "jb-dd jb-pick",
  chip: "jb-dd jb-dd-chip",
  quiet: "jb-dd jb-dd-quiet",
};

/** One value from a list: a field showing the pick, opening the list. */
export function Dropdown<T extends string | number>({
  value,
  options,
  onChange,
  label,
  look = "field",
  className,
}: {
  value: T;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
  label: string;
  look?: Look;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useOutside(open, [button, menu], close);
  const at = options.findIndex((o) => o.value === value);
  const hue = options[at]?.hue;
  const show = (next: boolean) => {
    setOpen(next);
    if (next) setActive(at);
  };
  const pick = (i: number) => {
    const o = options[i];
    if (o) onChange(o.value);
    setOpen(false);
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className={`${LOOK_CLASS[look]}${className ? ` ${className}` : ""}`}
        data-hue={hue === undefined ? undefined : ""}
        style={hue === undefined ? undefined : hueVar(hue)}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => show(!open)}
        onKeyDown={(e) => {
          if (
            listKeys(e, {
              open,
              setOpen: show,
              count: options.length,
              active,
              setActive,
              pick,
            })
          )
            e.preventDefault();
          else if ((e.key === " " || e.key === "Enter") && !open) {
            e.preventDefault();
            show(true);
          }
        }}
      >
        <span className="jb-dd-text">{options[at]?.label ?? ""}</span>
        <LuChevronDown size={look === "field" ? 14 : 12} aria-hidden />
      </button>
      <Menu id={id} open={open} anchor={button} menuRef={menu} label={label}>
        {options.map((o, i) => (
          <OptionRow
            key={String(o.value)}
            selected={i === at}
            active={i === active}
            hue={o.hue}
            onPick={() => pick(i)}
            onHover={() => setActive(i)}
          >
            {o.label}
          </OptionRow>
        ))}
      </Menu>
    </>
  );
}

/** Several values from a list, ticked; the field reads them through `summary`. */
export function MultiDropdown<T extends string>({
  values,
  options,
  onChange,
  label,
  summary,
  look = "field",
}: {
  values: readonly T[];
  options: readonly Option<T>[];
  onChange: (values: T[]) => void;
  label: string;
  summary: ReactNode;
  look?: Look;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useOutside(open, [button, menu], close);
  const toggle = (i: number) => {
    const o = options[i];
    if (!o) return;
    onChange(values.includes(o.value) ? values.filter((v) => v !== o.value) : [...values, o.value]);
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className={LOOK_CLASS[look]}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={() => {
          setOpen(!open);
          setActive(0);
        }}
        onKeyDown={(e) => {
          if (
            listKeys(e, {
              open,
              setOpen,
              count: options.length,
              active,
              setActive,
              pick: toggle,
            })
          )
            e.preventDefault();
        }}
      >
        <span className="jb-dd-text">{summary}</span>
        <LuChevronDown size={look === "field" ? 14 : 12} aria-hidden />
      </button>
      <Menu id={id} open={open} anchor={button} menuRef={menu} label={label} multi>
        {options.map((o, i) => (
          <OptionRow
            key={o.value}
            multi
            selected={values.includes(o.value)}
            active={i === active}
            onPick={() => toggle(i)}
            onHover={() => setActive(i)}
          >
            {o.label}
          </OptionRow>
        ))}
      </Menu>
    </>
  );
}

/**
 * A text box that suggests: what's typed narrows the list, a suggestion picked
 * (pointer, or arrows and Enter) goes in through `onPick`, or `onChange` where
 * there's none. Anything may still be typed.
 */
export function SuggestInput({
  value,
  onChange,
  onPick,
  suggestions,
  label,
  placeholder,
  className,
  onEnter,
  onBlur,
}: {
  value: string;
  onChange: (value: string) => void;
  onPick?: (value: string) => void;
  suggestions: readonly string[];
  label: string;
  placeholder?: string;
  className?: string;
  /** Enter with no suggestion chosen. */
  onEnter?: () => void;
  onBlur?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = useCallback(() => setOpen(false), []);
  useOutside(open, [input, menu], close);
  const q = value.trim().toLowerCase();
  const shown = suggestions
    .filter((s) => s.toLowerCase() !== q && (!q || s.toLowerCase().includes(q)))
    .slice(0, 12);
  const pick = (i: number) => {
    const s = shown[i];
    if (s === undefined) return;
    (onPick ?? onChange)(s);
    setOpen(false);
    setActive(-1);
  };
  return (
    <>
      <input
        ref={input}
        className={className}
        value={value}
        placeholder={placeholder}
        aria-label={label}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open && shown.length > 0}
        aria-controls={open ? id : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => {
          setOpen(false);
          onBlur?.();
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onKeyDown={(e) => {
          if (
            listKeys(e, {
              open: open && shown.length > 0,
              setOpen,
              count: shown.length,
              active,
              setActive,
              pick,
            })
          ) {
            e.preventDefault();
            return;
          }
          if (e.key === "Enter" && onEnter) {
            e.preventDefault();
            onEnter();
          }
        }}
      />
      <Menu id={id} open={open && shown.length > 0} anchor={input} menuRef={menu} label={label}>
        {shown.map((s, i) => (
          <OptionRow
            key={s}
            selected={false}
            active={i === active}
            onPick={() => pick(i)}
            onHover={() => setActive(i)}
          >
            {s}
          </OptionRow>
        ))}
      </Menu>
    </>
  );
}
