import "./theme.css";
import { isLocale, loadLocale } from "@pewterdesk/ui/src/i18n";
import { type ReactNode, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { load, type Settings, withDefaults } from "../lib/settings";

/** The trader's theme and market colours on the page, as the app sets them. */
export function applyAppearance(settings: Pick<Settings, "theme" | "colorblind">) {
  const root = document.documentElement;
  root.dataset.theme = settings.theme;
  if (settings.colorblind) root.dataset.market = "colorblind";
  else delete root.dataset.market;
}

/**
 * Starts a page: the browser's language (English where we have no catalogue),
 * the trader's theme, then the page itself. `app` is called only once the
 * locale is loaded, since `t` must never run before that.
 */
export async function boot(app: () => ReactNode) {
  const lang = chrome.i18n.getUILanguage().slice(0, 2);
  await loadLocale(isLocale(lang) ? lang : "en");
  applyAppearance(await load("settings"));
  // From the change itself, not a second read, so the page turns at once.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) {
      applyAppearance(withDefaults(changes.settings.newValue as Partial<Settings> | undefined));
    }
  });
  const root = document.getElementById("root");
  if (!root) throw new Error("#root missing");
  createRoot(root).render(<StrictMode>{app()}</StrictMode>);
}
