import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@pewterdesk/ui/src/styles/styles.css";
import "./styles/app.css";
import "./styles/layout.css";
import "./styles/pages.css";
import "./styles/rules.css";
import "./styles/ai.css";
import "./styles/paper.css";
import "./styles/watchlist.css";
import "./styles/plan.css";
import "./styles/planInsights.css";
import "./styles/planBuilder.css";
import "./styles/traders.css";
import "./styles/settings.css";
import "./styles/multiVenue.css";
import "./styles/orderFlow.css";
import "./styles/ideas.css";
import "./styles/notes.css";
import "./styles/dictation.css";
import "./styles/bots.css";
import "./styles/backtest.css";
import "./styles/tray.css";
import "./styles/float.css";
import "./styles/wallet.css";
import "./styles/onboarding.css";
import "./styles/tour.css";
import { installDateMenus, installSelectMenus, loadLocale } from "@pewterdesk/ui";
import { App } from "./App";
import { appClient } from "./api/appClient";
import { ChartWindow } from "./chart/ChartWindow";
import { KeychainNotice } from "./components/KeychainNotice";
import { NotesWindow } from "./components/notes/NotesWindow";
import { SPLASH_FADE_MS, Splash, SWITCH_SPLASH_MS } from "./components/Splash";
import { FloatWindow } from "./float/FloatWindow";
import { applyStoredAppearance } from "./hooks/useAppearance";
import { forgetWatchedAddress } from "./lib/account";
import { syncDemoData } from "./lib/demoData";
import { storedLanguage, takeLanguageSwitch } from "./lib/language";
import { installReloadShortcut, wasReloaded } from "./lib/reload";
import { trimStorage } from "./lib/storageRoom";
import { TrayPanel } from "./tray/TrayPanel";

// Room for what must be saved: the caches make way when storage is near full.
trimStorage();

// Any native dropdown or date field opens the app's own list, in every window.
installSelectMenus();
installDateMenus();

const el = document.getElementById("root");
if (!el) throw new Error("#root element missing from index.html");
const root = createRoot(el);

/** The menu-bar panel: the same frontend, loaded in its own window at #tray. */
async function startTrayPanel() {
  applyStoredAppearance();
  // The panel reads accounts: not before the main window's keychain note.
  await appClient.keychainNoticeCleared().catch(() => {});
  const locale = storedLanguage();
  await Promise.all([loadLocale(locale), syncDemoData()]);
  document.documentElement.lang = locale;
  root.render(
    <StrictMode>
      <TrayPanel />
    </StrictMode>,
  );
}

async function start() {
  installReloadShortcut();
  // Theme first, so the splash itself is drawn in the right one.
  applyStoredAppearance();
  forgetWatchedAddress();
  const locale = storedLanguage();
  // A reload holds the splash like a language switch, so it doesn't just flash.
  const holdSplash = takeLanguageSwitch() || wasReloaded();

  root.render(<Splash />);
  const [, , , notice] = await Promise.all([
    loadLocale(locale),
    syncDemoData(),
    holdSplash ? new Promise((resolve) => setTimeout(resolve, SWITCH_SPLASH_MS)) : null,
    appClient.keychainNotice().catch(() => false),
  ]);
  document.documentElement.lang = locale;

  // A build this Mac hasn't run: say macOS will ask for the password before
  // anything reads the keychain (the app mounting does), over the splash.
  if (notice) {
    await new Promise<void>((resolve) => {
      root.render(
        <StrictMode>
          <Splash />
          <KeychainNotice
            onContinue={() => void appClient.dismissKeychainNotice().finally(resolve)}
          />
        </StrictMode>,
      );
      void appClient.appReady().catch(() => {});
    });
  }

  // The app mounts underneath while the splash fades out on top of it, then
  // the splash goes. App keeps its position in the tree, so it isn't remounted.
  root.render(
    <StrictMode>
      <App />
      <Splash leaving />
    </StrictMode>,
  );
  setTimeout(
    () =>
      root.render(
        <StrictMode>
          <App />
        </StrictMode>,
      ),
    SPLASH_FADE_MS,
  );
}

/** The floating window: the same frontend again, in its own window at #float. */
async function startFloatWindow() {
  applyStoredAppearance();
  // The floating window reads accounts: not before the main window's keychain note.
  await appClient.keychainNoticeCleared().catch(() => {});
  const locale = storedLanguage();
  await Promise.all([loadLocale(locale), syncDemoData()]);
  document.documentElement.lang = locale;
  root.render(
    <StrictMode>
      <FloatWindow />
    </StrictMode>,
  );
}

/** The floating notes: the same frontend, in its own window at #notes. */
async function startNotesWindow() {
  applyStoredAppearance();
  const locale = storedLanguage();
  await loadLocale(locale);
  document.documentElement.lang = locale;
  root.render(
    <StrictMode>
      <NotesWindow />
    </StrictMode>,
  );
}

/** A popped-out chart: the same frontend once more, at #chart?… */
async function startChartWindow() {
  applyStoredAppearance();
  const locale = storedLanguage();
  await Promise.all([loadLocale(locale), syncDemoData()]);
  document.documentElement.lang = locale;
  root.render(
    <StrictMode>
      <ChartWindow />
    </StrictMode>,
  );
}

void (location.hash === "#tray"
  ? startTrayPanel()
  : location.hash === "#float"
    ? startFloatWindow()
    : location.hash === "#notes"
      ? startNotesWindow()
      : location.hash.startsWith("#chart?")
        ? startChartWindow()
        : start());
