import { dateFormat, formatNumber, type MessageKey, t } from "@pewterdesk/ui";
import { Fragment, type ReactNode, useState } from "react";
import { roomTone } from "../../lib/rulesRoom";

/** An amount in USD, as the rules show them: "500.00". */
export const money = (v: number) => formatNumber(v, 2);

/** A moment as its date and time here: "Oct 10, 01:00". */
export const clockTime = (at: number) =>
  dateFormat({ month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(at);

/** Minutes as "7h 56m", or "42m" under an hour. */
export const span = (minutes: number) =>
  minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`;

export type Tone = "ok" | "warn" | "over" | "info" | "brass" | "muted";

/** A moment's time of day in UTC, as the rules are written: "12:30". */
export const utcClock = (at: number) => new Date(at).toISOString().slice(11, 16);

/**
 * A sentence with its `{name}` places filled by figures or controls, so a
 * translation can put them where its own word order has them.
 */
export function Sentence({ of, slots }: { of: MessageKey; slots: Record<string, ReactNode> }) {
  return t(of)
    .split(/\{(\w+)\}/)
    .map((part, i) =>
      // The odd parts are the names between the braces.
      i % 2 ? <Fragment key={part}>{slots[part]}</Fragment> : part,
    );
}

/** How much of a limit is used, as a row of ticks; its name says what of. */
export function Meter({
  label,
  share,
  count = 30,
}: {
  label: string;
  /** 0 to 1, or past it; unset draws none filled. */
  share?: number;
  /** One tick each for a few things counted; thirty for an amount. */
  count?: number;
}) {
  const used = Math.min(Math.max(share ?? 0, 0), 1);
  // Something used always shows: one tick at least.
  const filled = used > 0 ? Math.max(Math.round(used * count), 1) : 0;
  return (
    <div
      className="rules-meter"
      data-tone={roomTone(share ?? 0)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(used * 100)}
    >
      {Array.from({ length: count }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a tick is its place in the row
        <i key={i} data-used={i < filled || undefined} />
      ))}
    </div>
  );
}

interface NumberFieldProps {
  label: string;
  value: number;
  onChange: (value: number) => void;
  /** After the number: "USD", "%", "×". */
  unit?: ReactNode;
  disabled?: boolean;
  /** Whole numbers only (a count). */
  whole?: boolean;
  /** Wider, for an amount of money. */
  wide?: boolean;
  /** Inside a sentence: as wide as its number. */
  inline?: boolean;
}

/** A number with its unit beside it. What's typed is kept until it reads as a number. */
export function NumberField({
  label,
  value,
  onChange,
  unit,
  disabled,
  whole,
  wide,
  inline,
}: NumberFieldProps) {
  const [text, setText] = useState<string>();
  const shown = text ?? String(value);
  return (
    <span
      className="rules-field"
      data-disabled={disabled || undefined}
      data-wide={wide || undefined}
      data-inline={inline || undefined}
    >
      <input
        style={inline ? { width: `${Math.max(shown.length, 1) + 0.5}ch` } : undefined}
        inputMode={whole ? "numeric" : "decimal"}
        aria-label={label}
        disabled={disabled}
        value={shown}
        onChange={(e) => {
          const next = e.target.value.replace(",", ".");
          if (!(whole ? /^\d*$/ : /^\d*\.?\d*$/).test(next)) return;
          setText(next);
          if (next !== "" && Number.isFinite(Number(next))) onChange(Number(next));
        }}
        onBlur={() => setText(undefined)}
      />
      {unit !== undefined && <span className="rules-unit">{unit}</span>}
    </span>
  );
}

/** A choice of a few, side by side. */
export function Segmented<V extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: V;
  options: readonly { value: V; label: string }[];
  onChange: (value: V) => void;
  disabled?: boolean;
}) {
  return (
    <div
      className="pd-segmented rules-seg"
      role="radiogroup"
      aria-label={label}
      data-disabled={disabled || undefined}
    >
      {options.map((o) => (
        // biome-ignore lint/a11y/useSemanticElements: compact segmented control, like the interval picker
        <button
          key={o.value}
          type="button"
          role="radio"
          disabled={disabled}
          aria-checked={o.value === value}
          data-checked={o.value === value || undefined}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
