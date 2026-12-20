import type { VenueId } from "@pewterdesk/core";
import { t } from "@pewterdesk/ui/src/i18n";
import { useEffect, useState } from "react";
import { PANEL_TARGET, type PanelTarget } from "../engine/protocol";
import { VENUES } from "../lib/settings";
import { useStored } from "../ui/hooks";
import { Brand, Empty, IconButton, Tabs } from "../ui/parts";
import { Funding } from "./Funding";
import { MarketView } from "./MarketView";
import { Screener } from "./Screener";

// The side panel (design/extension 06, 07, 09): one market (chart, book and
// tape, depth, funding history), a screener, and funding across venues. Each
// tab draws its own footer. It reads market data only.

type Tab = "market" | "screener" | "funding" | "paper";

export function SidePanel() {
  const [settings] = useStored("settings");
  const [tab, setTab] = useState<Tab>("market");
  const [target, setTarget] = useState<{ venue: VenueId; coin: string }>();

  // Where the popup, a menu or a shortcut asked the panel to open.
  useEffect(() => {
    const read = () =>
      chrome.storage.session.get(PANEL_TARGET).then((got) => {
        const tgt = got[PANEL_TARGET] as PanelTarget | undefined;
        if (tgt && VENUES.includes(tgt.venue as VenueId)) {
          setTarget({ venue: tgt.venue as VenueId, coin: tgt.coin });
          setTab(tgt.tab === "screener" ? "screener" : "market");
        }
      });
    void read();
    const onChange = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "session" && PANEL_TARGET in changes) void read();
    };
    chrome.storage.onChanged.addListener(onChange);
    return () => chrome.storage.onChanged.removeListener(onChange);
  }, []);

  const current = target ?? { venue: settings.mainVenue, coin: settings.pinned };
  const open = (venue: VenueId, coin: string) => {
    setTarget({ venue, coin });
    setTab("market");
  };

  return (
    <div className="sidepanel surface">
      <header className="p-head">
        <Brand />
        <span className="sp" />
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
          { id: "market", label: t("ext.tab.market") },
          { id: "screener", label: t("ext.tab.screener") },
          { id: "funding", label: t("ext.tab.funding") },
          { id: "paper", label: t("ext.tab.paper") },
        ]}
      />
      <div className="p-body">
        {tab === "market" && (
          <MarketView
            venue={current.venue}
            coin={current.coin}
            venues={settings.venues}
            onChange={(venue, coin) => setTarget({ venue, coin })}
          />
        )}
        {tab === "screener" && (
          <Screener startVenue={settings.mainVenue} venues={settings.venues} onOpen={open} />
        )}
        {tab === "funding" && (
          <Funding venues={settings.venues} coin={current.coin} onOpen={open} />
        )}
        {tab === "paper" && (
          <>
            <div className="scroll">
              <Empty title={t("ext.paper.title")}>{t("ext.paper.body")}</Empty>
            </div>
            <footer className="p-foot">
              <span>{t("ext.readOnly")}</span>
            </footer>
          </>
        )}
      </div>
    </div>
  );
}
