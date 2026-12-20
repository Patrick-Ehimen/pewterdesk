import type { VenueId } from "@pewterdesk/core";
import { t } from "@pewterdesk/ui/src/i18n";
import { useEffect, useState } from "react";
import { ago, clock, clockSecs } from "../lib/format";
import { VENUE_NAMES } from "../lib/settings";
import { type FeedStatus, RETRY_MS } from "./hooks";
import { VenueLogo } from "./parts";

// What the popup shows when a venue is down or late, and when the browser is
// offline (design/extension 02d, 02e): each says what's going on and what to
// do. Offline is the browser's own word (`navigator.onLine`), so a single
// venue's outage is called that venue's, never "offline".

/** The time now, ticking every `everyMs`, for "2 min ago". */
export function useNow(everyMs = 5_000): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

/** Whether a venue's prices can't be taken as live. */
export const isDown = (status: FeedStatus) => status === "off" || status === "stale";

/**
 * "Aster isn't answering. Prices below are from 2 min ago. Retrying every
 * 15 s. Switch to Hyperliquid": over a list while its venue is down or late.
 */
export function VenueDown({
  venue,
  status,
  updatedAt,
  venues,
  onSwitch,
}: {
  venue: VenueId;
  status: FeedStatus;
  updatedAt?: number;
  venues: readonly VenueId[];
  onSwitch: (venue: VenueId) => void;
}) {
  const now = useNow();
  if (!isDown(status)) return null;
  const other = venues.find((v) => v !== venue);
  const name = VENUE_NAMES[venue];
  return (
    <div className="venue-down" role="status">
      <svg viewBox="0 0 16 16" aria-hidden>
        <path d="M8 2.2 14.5 13.5h-13z" />
        <path d="M8 6.5v3M8 11.6v.1" />
      </svg>
      <p>
        <b>
          {status === "stale"
            ? t("ext.down.lateTitle", { venue: name })
            : t("ext.down.title", { venue: name })}
        </b>{" "}
        {updatedAt ? t("ext.down.from", { ago: ago(updatedAt, now) }) : t("ext.down.nothing")}{" "}
        {t("ext.down.retrying", { seconds: RETRY_MS / 1000 })}
        {other ? (
          <>
            {" "}
            <button type="button" className="link" onClick={() => onSwitch(other)}>
              <VenueLogo venue={other} />
              {t("ext.down.switch", { venue: VENUE_NAMES[other] })}
            </button>
          </>
        ) : null}
      </p>
    </div>
  );
}

/** The whole popup body while the browser is offline. */
export function Offline({ updatedAt }: { updatedAt?: number }) {
  const [trying, setTrying] = useState(false);
  return (
    <div className="empty state-view">
      <div className="ill">
        <svg viewBox="0 0 24 24" aria-hidden>
          <path d="M2 8.8a15 15 0 0 1 4.2-2.6M10.4 5.1A15 15 0 0 1 22 8.8" />
          <path d="M5 12.6a10 10 0 0 1 3.4-2M13.6 10.1A10 10 0 0 1 19 12.6" />
          <path d="M8.5 16.4a5 5 0 0 1 7 0" />
          <path d="M12 20h.01" />
          <path d="M3 3l18 18" />
        </svg>
      </div>
      <h3>{t("ext.offline.title")}</h3>
      <p>{t("ext.offline.body")}</p>
      {updatedAt ? (
        <p className="dim">{t("ext.offline.last", { time: clock(updatedAt) })}</p>
      ) : null}
      <button
        type="button"
        className="btn"
        disabled={trying}
        onClick={() => {
          setTrying(true);
          // The page starts over, feeds and all, once the browser is back.
          setTimeout(() => (navigator.onLine ? location.reload() : setTrying(false)), 600);
        }}
      >
        {trying ? t("ext.offline.trying") : t("ext.offline.retry")}
      </button>
    </div>
  );
}

/** The popup's footer line: how fresh the prices are, else that it's read-only. */
export function FootStatus({
  venue,
  status,
  online,
  updatedAt,
}: {
  venue: VenueId;
  status: FeedStatus;
  online: boolean;
  updatedAt?: number;
}) {
  if (!online)
    return (
      <span>
        {updatedAt ? t("ext.foot.last", { time: clock(updatedAt) }) : t("ext.offline.title")}
      </span>
    );
  if (isDown(status))
    return (
      <span className="warn">
        {updatedAt
          ? t("ext.foot.venueLast", { venue: VENUE_NAMES[venue], time: clockSecs(updatedAt) })
          : t("ext.foot.venueNone", { venue: VENUE_NAMES[venue] })}
      </span>
    );
  if (status === "loading")
    return <span>{t("ext.foot.connecting", { venue: VENUE_NAMES[venue] })}</span>;
  return <span>{t("ext.readOnly")}</span>;
}
