import type { VenueId } from "@pewterdesk/core";
import { Select } from "@pewterdesk/ui/src/components/common/Select";
import { type MessageKey, t } from "@pewterdesk/ui/src/i18n";
import { type ReactNode, useState } from "react";
import {
  type BadgeMode,
  load,
  type Settings,
  sitePattern,
  VENUE_NAMES,
  VENUES,
} from "../lib/settings";
import { THEMES } from "../lib/themes";
import { applyAppearance } from "../ui/boot";
import { useStored } from "../ui/hooks";
import { Brand, Keys, Seg, VenueLogo, VenueSelect } from "../ui/parts";

// The options page (design/extension 10): appearance, venues and the badge,
// hover cards and the sites they run on, shortcuts, and
// what the extension keeps.

type Section = "appearance" | "data" | "cards" | "shortcuts" | "privacy";

const SECTIONS: readonly { id: Section; label: MessageKey }[] = [
  { id: "appearance", label: "ext.opt.appearance" },
  { id: "data", label: "ext.opt.data" },
  { id: "cards", label: "ext.opt.cards" },
  { id: "shortcuts", label: "ext.opt.shortcuts" },
  { id: "privacy", label: "ext.opt.privacy" },
];

function Setting({ title, desc, children }: { title: string; desc?: string; children: ReactNode }) {
  return (
    <div className="set">
      <div className="d">
        <b>{title}</b>
        {desc ? <span>{desc}</span> : null}
      </div>
      {children}
    </div>
  );
}

export function Options() {
  const [settings, setSettings, ready] = useStored("settings");
  const [section, setSection] = useState<Section>("appearance");
  const change = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    // This page turns before the save goes round; the others on its change.
    if ("theme" in patch || "colorblind" in patch) applyAppearance(next);
    void setSettings(next);
  };

  if (!ready) return null;
  return (
    <div
      style={{ display: "grid", gridTemplateColumns: "240px 1fr", minHeight: "100vh" }}
      className="surface"
    >
      <nav
        className="opt-nav"
        style={{
          borderRight: "1px solid var(--pd-border)",
          padding: "18px 12px",
          display: "flex",
          flexDirection: "column",
          gap: 2,
        }}
      >
        <div className="p-head" style={{ border: 0, padding: "0 8px 12px", height: "auto" }}>
          <Brand />
        </div>
        {SECTIONS.map((s) => (
          <button
            key={s.id}
            type="button"
            className={section === s.id ? "btn ghost on" : "btn ghost"}
            style={{ justifyContent: "flex-start" }}
            onClick={() => setSection(s.id)}
          >
            {t(s.label)}
          </button>
        ))}
        <span className="dim" style={{ marginTop: "auto", padding: 10, fontSize: 11 }}>
          {t("ext.opt.version", { version: chrome.runtime.getManifest().version })}
        </span>
      </nav>
      <main style={{ padding: "28px 40px", maxWidth: 860 }}>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 600 }}>
          {t(SECTIONS.find((s) => s.id === section)?.label ?? "ext.opt.appearance")}
        </h2>
        <p className="dim" style={{ margin: "6px 0 22px", fontSize: 13 }}>
          {t(`ext.opt.${section}.intro` as MessageKey)}
        </p>
        {section === "appearance" && (
          <div className="group">
            <Setting title={t("ext.opt.theme")} desc={t("ext.opt.themeDesc")}>
              <Select
                className="pick"
                label={t("ext.opt.theme")}
                value={settings.theme}
                onChange={(theme) => change({ theme })}
                options={THEMES.map((id) => ({
                  value: id,
                  label: t(`theme.${id}.name` as MessageKey),
                }))}
              />
            </Setting>
            <Setting title={t("ext.opt.colorblind")} desc={t("ext.opt.colorblindDesc")}>
              <input
                type="checkbox"
                className="switch"
                checked={settings.colorblind}
                onChange={(e) => change({ colorblind: e.target.checked })}
              />
            </Setting>
          </div>
        )}
        {section === "data" && <DataSection settings={settings} change={change} />}
        {section === "cards" && <CardsSection settings={settings} change={change} />}
        {section === "shortcuts" && (
          <div className="group">
            <Setting title={t("ext.opt.keyPopup")}>
              <Keys command="_execute_action" />
            </Setting>
            <Setting title={t("ext.opt.keyPanel")}>
              <Keys command="open-side-panel" />
            </Setting>
            <Setting title={t("ext.opt.keyChange")} desc={t("ext.opt.keyChangeDesc")}>
              <button
                type="button"
                className="btn sm"
                onClick={() => void chrome.tabs.create({ url: "chrome://extensions/shortcuts" })}
              >
                {t("ext.opt.keyOpen")}
              </button>
            </Setting>
          </div>
        )}
        {section === "privacy" && <PrivacySection />}
      </main>
    </div>
  );
}

function DataSection({
  settings,
  change,
}: {
  settings: Settings;
  change: (p: Partial<Settings>) => void;
}) {
  const [pinned, setPinned] = useState(settings.pinned);
  const toggle = (venue: VenueId, on: boolean) => {
    const venues = on
      ? VENUES.filter((v) => v === venue || settings.venues.includes(v))
      : settings.venues.filter((v) => v !== venue);
    if (venues.length === 0) return;
    change({
      venues,
      mainVenue: venues.includes(settings.mainVenue) ? settings.mainVenue : (venues[0] as VenueId),
    });
  };
  return (
    <>
      <div className="group">
        <h4>{t("ext.opt.venues")}</h4>
        {VENUES.map((v) => (
          <Setting key={v} title={VENUE_NAMES[v]} desc={t(`ext.venueDesc.${v}`)}>
            <VenueLogo venue={v} />
            <input
              type="checkbox"
              className="switch"
              checked={settings.venues.includes(v)}
              onChange={(e) => toggle(v, e.target.checked)}
            />
          </Setting>
        ))}
      </div>
      <div className="group">
        <Setting title={t("ext.opt.mainVenue")} desc={t("ext.opt.mainVenueDesc")}>
          <VenueSelect
            venues={settings.venues}
            value={settings.mainVenue}
            onChange={(mainVenue) => change({ mainVenue })}
          />
        </Setting>
        <Setting title={t("ext.opt.badge")} desc={t("ext.opt.badgeDesc")}>
          <Seg<BadgeMode>
            label={t("ext.opt.badge")}
            value={settings.badge}
            onChange={(badge) => change({ badge })}
            options={[
              { id: "change", label: t("ext.badge.change") },
              { id: "price", label: t("ext.badge.price") },
              { id: "none", label: t("ext.badge.none") },
            ]}
          />
        </Setting>
        <Setting title={t("ext.opt.pinned")} desc={t("ext.opt.pinnedDesc")}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const coin = pinned.trim().toUpperCase();
              if (/^[A-Z0-9]{1,12}$/.test(coin)) change({ pinned: coin });
            }}
          >
            <label className="input" style={{ width: 150 }}>
              <input
                value={pinned}
                onChange={(e) => setPinned(e.target.value)}
                onBlur={(e) => {
                  const coin = e.target.value.trim().toUpperCase();
                  if (/^[A-Z0-9]{1,12}$/.test(coin)) change({ pinned: coin });
                }}
                maxLength={12}
                aria-label={t("ext.opt.pinned")}
              />
            </label>
          </form>
        </Setting>
        <Setting title={t("ext.opt.openInApp")} desc={t("ext.opt.openInAppDesc")}>
          <input
            type="checkbox"
            className="switch"
            checked={settings.openInApp}
            onChange={(e) => change({ openInApp: e.target.checked })}
          />
        </Setting>
      </div>
    </>
  );
}

function CardsSection({
  settings,
  change,
}: {
  settings: Settings;
  change: (p: Partial<Settings>) => void;
}) {
  const [site, setSite] = useState("");
  const [error, setError] = useState<string>();

  const add = async () => {
    const pattern = sitePattern(site);
    if (!pattern) {
      setError(t("ext.opt.siteInvalid"));
      return;
    }
    // Chrome asks the trader itself; nothing runs on a site they didn't grant.
    const granted = await chrome.permissions.request({ origins: [pattern] });
    if (!granted) {
      setError(t("ext.opt.siteDenied"));
      return;
    }
    setError(undefined);
    setSite("");
    if (!settings.sites.includes(pattern)) change({ sites: [...settings.sites, pattern] });
  };

  const remove = async (pattern: string) => {
    await chrome.permissions.remove({ origins: [pattern] }).catch(() => false);
    change({ sites: settings.sites.filter((s) => s !== pattern) });
  };

  return (
    <>
      <div className="group">
        <h4>
          {t("ext.opt.sites")}
          <span>{t("ext.opt.sitesCount", { count: settings.sites.length })}</span>
        </h4>
        {settings.sites.map((pattern) => (
          <Setting key={pattern} title={pattern.replace(/^https:\/\//, "").replace(/\/\*$/, "")}>
            <button type="button" className="btn sm ghost" onClick={() => void remove(pattern)}>
              {t("ext.opt.siteRemove")}
            </button>
          </Setting>
        ))}
        <form
          className="set"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <div className="d">
            <label className="input">
              <input
                value={site}
                onChange={(e) => setSite(e.target.value)}
                placeholder="x.com"
                aria-label={t("ext.opt.siteAdd")}
              />
            </label>
            {error ? <span className="err">{error}</span> : <span>{t("ext.opt.siteHint")}</span>}
          </div>
          <button type="submit" className="btn primary">
            {t("ext.opt.siteAdd")}
          </button>
        </form>
      </div>
      <div className="group">
        <Setting title={t("ext.opt.cardOpen")} desc={t("ext.opt.cardOpenDesc")}>
          <Seg
            label={t("ext.opt.cardOpen")}
            value={settings.cards.delay}
            onChange={(delay) => change({ cards: { ...settings.cards, delay } })}
            options={[
              { id: "instant", label: t("ext.card.instant") },
              { id: "hover", label: t("ext.card.hover") },
              { id: "click", label: t("ext.card.click") },
            ]}
          />
        </Setting>
        <Setting title={t("ext.opt.underline")} desc={t("ext.opt.underlineDesc")}>
          <input
            type="checkbox"
            className="switch"
            checked={settings.cards.underline}
            onChange={(e) => change({ cards: { ...settings.cards, underline: e.target.checked } })}
          />
        </Setting>
        <Setting title={t("ext.opt.compact")} desc={t("ext.opt.compactDesc")}>
          <input
            type="checkbox"
            className="switch"
            checked={settings.cards.compact}
            onChange={(e) => change({ cards: { ...settings.cards, compact: e.target.checked } })}
          />
        </Setting>
        <Setting title={t("ext.opt.lookup")} desc={t("ext.opt.lookupDesc")}>
          <input
            type="checkbox"
            className="switch"
            checked={settings.cards.lookup}
            onChange={(e) => change({ cards: { ...settings.cards, lookup: e.target.checked } })}
          />
        </Setting>
      </div>
      <div className="group">
        <h4>{t("ext.opt.hidden")}</h4>
        {settings.hiddenTags.length === 0 ? (
          <div className="set">
            <div className="d">
              <span>{t("ext.opt.hiddenNone")}</span>
            </div>
          </div>
        ) : (
          <div className="set">
            <div className="chips">
              {settings.hiddenTags.map((coin) => (
                <button
                  key={coin}
                  type="button"
                  className="chip"
                  aria-label={t("ext.opt.unhide", { tag: `$${coin}` })}
                  title={t("ext.opt.unhide", { tag: `$${coin}` })}
                  onClick={() =>
                    change({ hiddenTags: settings.hiddenTags.filter((c) => c !== coin) })
                  }
                >
                  ${coin} ×
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </>
  );
}

function PrivacySection() {
  const [confirm, setConfirm] = useState(false);
  return (
    <>
      <div className="group">
        <h4>{t("ext.opt.keeps")}</h4>
        <div className="set">
          <div className="d">
            <span>{t("ext.opt.keepsBody")}</span>
          </div>
        </div>
        <div className="set">
          <div className="d">
            <span>{t("ext.opt.neverBody")}</span>
          </div>
        </div>
      </div>
      <div className="group">
        <Setting title={t("ext.opt.erase")} desc={t("ext.opt.eraseDesc")}>
          {confirm ? (
            <span style={{ display: "flex", gap: 6 }}>
              <button type="button" className="btn sm" onClick={() => setConfirm(false)}>
                {t("ext.cancel")}
              </button>
              <button
                type="button"
                className="btn sm primary"
                onClick={async () => {
                  const { sites } = await load("settings");
                  if (sites.length > 0) {
                    await chrome.permissions.remove({ origins: sites }).catch(() => false);
                  }
                  await chrome.storage.local.clear();
                  await chrome.storage.session.clear();
                  await chrome.runtime.sendMessage({ type: "settings:changed" });
                  location.reload();
                }}
              >
                {t("ext.opt.eraseConfirm")}
              </button>
            </span>
          ) : (
            <button type="button" className="btn sm" onClick={() => setConfirm(true)}>
              {t("ext.opt.erase")}
            </button>
          )}
        </Setting>
      </div>
    </>
  );
}
