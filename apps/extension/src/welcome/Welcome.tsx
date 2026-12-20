import type { VenueId } from "@pewterdesk/core";
import { t } from "@pewterdesk/ui/src/i18n";
import { VENUE_NAMES, VENUES } from "../lib/settings";
import { useStored } from "../ui/hooks";
import { Brand, Keys, VenueLogo } from "../ui/parts";

// The first-run page (design/extension 11): what the extension is, the
// venues to read, and where everything else lives. It takes no key and asks
// for no site; hover cards are turned on per site from the options page.

export function Welcome() {
  const [settings, setSettings, ready] = useStored("settings");
  if (!ready) return null;

  const toggle = (venue: VenueId) => {
    const on = settings.venues.includes(venue);
    const venues = on
      ? settings.venues.filter((v) => v !== venue)
      : VENUES.filter((v) => v === venue || settings.venues.includes(v));
    if (venues.length === 0) return;
    void setSettings({
      ...settings,
      venues,
      mainVenue: venues.includes(settings.mainVenue) ? settings.mainVenue : (venues[0] as VenueId),
    });
  };

  return (
    <div
      className="surface"
      style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 32 }}
    >
      <div
        style={{ width: 640, maxWidth: "100%", display: "flex", flexDirection: "column", gap: 18 }}
      >
        <div className="p-head" style={{ border: 0, padding: 0 }}>
          <Brand />
        </div>
        <h1 style={{ margin: 0, fontSize: 26, fontWeight: 600 }}>{t("ext.welcome.title")}</h1>
        <p className="dim" style={{ margin: 0, fontSize: 14, lineHeight: 1.6 }}>
          {t("ext.welcome.body")}
        </p>

        <section className="group">
          <h4>
            {t("ext.welcome.step1")}
            <span>{t("ext.welcome.step1Hint")}</span>
          </h4>
          <div className="chips" style={{ padding: "12px 16px" }}>
            {VENUES.map((v) => (
              <button
                key={v}
                type="button"
                className={settings.venues.includes(v) ? "chip on" : "chip"}
                aria-pressed={settings.venues.includes(v)}
                onClick={() => toggle(v)}
              >
                <VenueLogo venue={v} />
                {VENUE_NAMES[v]}
              </button>
            ))}
          </div>
        </section>

        <section className="group">
          <h4>{t("ext.welcome.step2")}</h4>
          <div className="set">
            <div className="d">
              <span>{t("ext.welcome.step2Body")}</span>
            </div>
            <Keys command="_execute_action" />
          </div>
        </section>

        <section className="group">
          <h4>{t("ext.welcome.step3")}</h4>
          <div className="set">
            <div className="d">
              <span>{t("ext.welcome.step3Body")}</span>
            </div>
            <button
              type="button"
              className="btn sm"
              onClick={() => chrome.runtime.openOptionsPage()}
            >
              {t("ext.options")}
            </button>
          </div>
        </section>

        <div className="banner info" style={{ margin: 0 }}>
          {t("ext.welcome.readOnly")}
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button
            type="button"
            className="btn primary"
            onClick={() =>
              void setSettings({ ...settings, onboarded: true }).then(() => window.close())
            }
          >
            {t("ext.welcome.done")}
          </button>
        </div>
      </div>
    </div>
  );
}
