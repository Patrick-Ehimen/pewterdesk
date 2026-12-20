import mark from "@pewterdesk/assets/logo/pewterdesk-mark-dark-bg.svg";
import aster from "@pewterdesk/assets/venues/aster.svg";
import binance from "@pewterdesk/assets/venues/binance.svg";
import blofin from "@pewterdesk/assets/venues/blofin.png";
import bybit from "@pewterdesk/assets/venues/bybit.svg";
import hyperliquid from "@pewterdesk/assets/venues/hyperliquid.svg";
import type { VenueId } from "@pewterdesk/core";
import { Select } from "@pewterdesk/ui/src/components/common/Select";
import { type MessageKey, t } from "@pewterdesk/ui/src/i18n";
import { type ReactNode, useState } from "react";
import type { ToBackground } from "../engine/protocol";
import { hyperliquidLogo, logoUrl } from "../lib/logos";
import { VENUE_NAMES } from "../lib/settings";
import { type Command, type FeedStatus, useLogoIndex, useShortcut } from "./hooks";

// The pieces every page shares, after the mockups in design/extension.

const LOGOS: Record<VenueId, string> = { hyperliquid, aster, bybit, binance, blofin };

export function VenueLogo({ venue }: { venue: VenueId }) {
  return <img className="vlogo" src={LOGOS[venue]} alt="" />;
}

export function Brand() {
  return (
    <>
      <img src={mark} alt="" width={20} height={20} />
      <span className="word">
        Pewter<b>Desk</b>
      </span>
    </>
  );
}

export function Live({ status, online = true }: { status: FeedStatus; online?: boolean }) {
  // Offline is the browser's word; a venue that stopped answering is "Down".
  const cls = !online
    ? "live off"
    : status === "live"
      ? "live"
      : status === "loading"
        ? "live off"
        : "live stale";
  const key: MessageKey = !online
    ? "ext.offline"
    : status === "live"
      ? "ext.live"
      : status === "off"
        ? "ext.down"
        : status === "stale"
          ? "ext.stale"
          : "ext.connecting";
  return (
    <span className={cls}>
      <i />
      {t(key)}
    </span>
  );
}

/** Logos that failed to load this session, so they aren't asked for again. */
const failed = new Set<string>();

/**
 * A coin's logo (Hyperliquid's, when it lists the coin at about `price`, one
 * coin's price here: `lib/logos.ts`), or its first letters until, or unless,
 * one loads. Images only (the CSP's `img-src`), never fetched as data.
 */
export function Coin({
  coin,
  size,
  price,
  venue,
  market,
}: {
  coin: string;
  size?: "sm" | "lg";
  price?: number;
  /** The venue and market the row is for: Hyperliquid's own need no check. */
  venue?: VenueId;
  market?: string;
}) {
  const index = useLogoIndex();
  const url =
    venue === "hyperliquid" && market
      ? hyperliquidLogo(market)
      : index
        ? logoUrl(index, coin, price)
        : undefined;
  // Which address loaded, so a new coin starts over without an effect that
  // could undo a load that came first (a cached image loads at once).
  const [loaded, setLoaded] = useState<string>();
  const [, setFailures] = useState(0);
  const show = url !== undefined && !failed.has(url);
  const ok = show && loaded === url;
  // While the sources are read or the image loads, a skeleton; the letters
  // only once it's known there's no logo.
  const waiting = !ok && (show || (index === undefined && venue !== "hyperliquid"));
  const cls = ["coin", size, waiting && "skel"].filter(Boolean).join(" ");
  return (
    <span className={cls} data-logo={ok || undefined}>
      {!ok && !waiting && coin.slice(0, size === "sm" ? 3 : 4)}
      {show && (
        <img
          key={url}
          src={url}
          alt=""
          referrerPolicy="no-referrer"
          hidden={!ok}
          onLoad={() => setLoaded(url)}
          onError={() => {
            failed.add(url);
            setFailures((n) => n + 1);
          }}
        />
      )}
    </span>
  );
}

/** The day's line, scaled to its own range: green when it ends above where it began, red below. */
export function Spark({
  values,
  width = 64,
  height = 24,
}: {
  values?: number[];
  width?: number;
  height?: number;
}) {
  if (!values || values.length < 2)
    return <svg className="spark" width={width} height={height} aria-hidden />;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = height - 2 - ((v - lo) / span) * (height - 4);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  const last = values[values.length - 1] ?? 0;
  const first = values[0] ?? 0;
  const color =
    last > first ? "var(--pd-buy)" : last < first ? "var(--pd-sell)" : "var(--pd-pewter)";
  const fill = `spark-${last > first ? "up" : last < first ? "dn" : "flat"}`;
  return (
    <svg
      className="spark"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden
    >
      <polygon points={`0,${height} ${points} ${width},${height}`} fill={`url(#${fill})`} />
      <polyline points={points} fill="none" stroke={color} strokeWidth={1.4} />
      <defs>
        <linearGradient id={fill} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity={0.28} />
          <stop offset="1" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
    </svg>
  );
}

const PATHS = {
  search: "M11 11l4 4M7 12.5A5.5 5.5 0 1 0 7 1.5a5.5 5.5 0 0 0 0 11z",
  panel: "M2 3h12v10H2zM10 3v10",
  plus: "M8 3v10M3 8h10",
  close: "M4 4l8 8M12 4l-8 8",
  pin: "M6 2h4l-.5 4 2.5 2.5H4L6.5 6zM8 8.5V14",
  chart: "M2 13h12M4 10l3-3 2 2 4-5",
  trash: "M3 4h10M6 4V2.5h4V4M4.5 4l.5 9.5h6l.5-9.5",
  back: "M10 3L5 8l5 5",
  filter: "M2 4h12M4.5 8h7M7 12h2",
  swap: "M3 5.5h10l-3-3M13 10.5H3l3 3",
  app: "M9 2.5h4.5V7M13.5 2.5L8 8M11.5 9.5v4h-9v-9h4",
} as const;

/**
 * The settings cog: Lucide's `settings` (ISC), which the app shows through
 * react-icons. Drawn on its own 24-unit grid, its stroke scaled to match.
 */
const GEAR =
  "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z";

type IconName = keyof typeof PATHS | "gear";

export function Icon({ name }: { name: IconName }) {
  if (name === "gear") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden style={{ strokeWidth: 2, strokeLinejoin: "round" }}>
        <path d={GEAR} />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}

export function IconButton({
  icon,
  label,
  onClick,
  on,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
  on?: boolean;
}) {
  return (
    <button
      type="button"
      className={on ? "ib on" : "ib"}
      title={label}
      aria-label={label}
      onClick={onClick}
    >
      <Icon name={icon} />
    </button>
  );
}

export function Tabs<T extends string>({
  tabs,
  value,
  onChange,
  line = false,
}: {
  tabs: readonly { id: T; label: string; count?: number }[];
  value: T;
  onChange: (id: T) => void;
  /** Underlined, as the side panel's inner tabs (design/extension 06). */
  line?: boolean;
}) {
  return (
    <div className={line ? "tabs line" : "tabs"} role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={tab.id === value}
          className={tab.id === value ? "on" : undefined}
          onClick={() => onChange(tab.id)}
        >
          {tab.label}
          {tab.count ? <span className="n">{tab.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Seg<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        // biome-ignore lint/a11y/useSemanticElements: a segmented choice, like the app's others
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={o.id === value}
          className={o.id === value ? "on" : undefined}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Loading: the brand's mark, breathing, with an optional line under it. */
export function Loader({ label }: { label?: string }) {
  return (
    <div className="loader" role="status" aria-label={label ?? t("ext.loading")}>
      <img src={mark} alt="" width={28} height={28} />
      {label ? <span>{label}</span> : null}
    </div>
  );
}

/** Loading rows, the shape of what's coming: a coin, two lines, figures on the right. */
export function SkeletonRows({ rows = 5, coin = true }: { rows?: number; coin?: boolean }) {
  return (
    <div aria-hidden className="skel-rows">
      {Array.from({ length: rows }, (_, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: placeholders, never reordered
        <div key={i} className="skel-row">
          {coin ? <span className="skel round" /> : null}
          <span className="skel-col">
            <span className="skel" style={{ width: `${46 + ((i * 17) % 30)}%` }} />
            <span className="skel thin" style={{ width: `${30 + ((i * 11) % 25)}%` }} />
          </span>
          <span className="skel-col end">
            <span className="skel" style={{ width: 64 }} />
            <span className="skel thin" style={{ width: 40 }} />
          </span>
        </div>
      ))}
    </div>
  );
}

/** A block the size of what's loading, a chart or a table. */
export function SkeletonBlock({ height }: { height: number }) {
  return <div aria-hidden className="skel block" style={{ height }} />;
}

export function Empty({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children ? <p>{children}</p> : null}
      {action}
    </div>
  );
}

export function VenueSelect({
  venues,
  value,
  onChange,
}: {
  venues: readonly VenueId[];
  value: VenueId;
  onChange: (venue: VenueId) => void;
}) {
  return (
    <Select<VenueId>
      className="pick"
      label={t("ext.venue")}
      value={value}
      onChange={onChange}
      options={venues.map((v) => ({ value: v, label: VENUE_NAMES[v], icon: LOGOS[v] }))}
    />
  );
}

/** A command's shortcut as Chrome has it set, or "Not set". */
export function Keys({ command }: { command: Command }) {
  const keys = useShortcut(command);
  if (keys === undefined) return null;
  return keys ? <kbd>{keys}</kbd> : <span className="dim">{t("ext.opt.keyNone")}</span>;
}

export const signed = (v: number) => (v > 0 ? "up" : v < 0 ? "dn" : undefined);

/** Opens the side panel on a coin, from a click (Chrome wants a user gesture). */
/** "Open in PewterDesk": the service worker checks the market and hands Chrome the link. */
export function openInApp(venue: VenueId, market: string) {
  void chrome.runtime
    .sendMessage({ type: "app:open", venue, market } satisfies ToBackground)
    .catch(() => undefined);
}

export async function openPanel(venue: VenueId, coin: string, tab?: "market" | "screener") {
  await chrome.storage.session.set({ "panel:target": { venue, coin, tab } });
  const win = await chrome.windows.getCurrent();
  if (win.id !== undefined) await chrome.sidePanel.open({ windowId: win.id });
}
