import { t } from "@pewterdesk/ui/src/i18n";
import { useState } from "react";
import { useOnline, useQuotes, useShortcut, useStored } from "../ui/hooks";
import { Brand, IconButton, Live, openPanel, Tabs } from "../ui/parts";
import { FootStatus, Offline } from "../ui/states";
import { Calendar } from "./Calendar";
import { Movers } from "./Movers";
import { Watchlist } from "./Watchlist";

// The toolbar popup (design/extension 01, 02, 05, 08): the watchlist,
// the outcome markets' odds and the day's movers, on the trader's main venue.
// It reads market data and places nothing.

type Tab = "watch" | "calendar" | "movers";

export function Popup() {
  const popupKeys = useShortcut("_execute_action");
  const [settings, setSettings] = useStored("settings");
  const online = useOnline();
  const [tab, setTab] = useState<Tab>("watch");
  const [searchFocus, setSearchFocus] = useState(0);
  const venue = settings.mainVenue;
  const data = useQuotes(venue);

  return (
    <div className="popup surface">
      <header className="p-head">
        <Brand />
        <Live status={data.status} online={online} />
        <span className="sp" />
        <IconButton
          icon="search"
          label={t("ext.watch.search")}
          onClick={() => {
            setTab("watch");
            setSearchFocus((n) => n + 1);
          }}
        />
        <IconButton
          icon="panel"
          label={t("ext.openPanel")}
          onClick={() => void openPanel(venue, settings.pinned).then(() => window.close())}
        />
        <IconButton
          icon="gear"
          label={t("ext.options")}
          onClick={() => chrome.runtime.openOptionsPage()}
        />
      </header>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "watch", label: t("ext.tab.watchlist") },
          { id: "calendar", label: t("ext.tab.calendar") },
          { id: "movers", label: t("ext.tab.movers") },
        ]}
      />
      <div className="p-body">
        {!online ? <Offline updatedAt={data.updatedAt} /> : null}
        {online && tab === "watch" && (
          <Watchlist venue={venue} data={data} searchFocus={searchFocus} />
        )}
        {online && tab === "calendar" && <Calendar />}
        {online && tab === "movers" && (
          <Movers
            mainVenue={venue}
            mainData={data}
            venues={settings.venues}
            onMainVenue={(mainVenue) => void setSettings((s) => ({ ...s, mainVenue }))}
          />
        )}
      </div>
      <footer className="p-foot">
        <FootStatus venue={venue} status={data.status} online={online} updatedAt={data.updatedAt} />
        <span className="sp" />
        {popupKeys ? <span>{t("ext.shortcut", { keys: popupKeys })}</span> : null}
      </footer>
    </div>
  );
}
