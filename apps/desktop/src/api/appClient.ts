import type { CandleInterval, VenueId } from "@pewterdesk/core";
import type { ShareTarget } from "@pewterdesk/ui";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { isWeb } from "./shell";

/**
 * The Android build (a tablet): one window, no menu bar item, no floating or
 * chart windows, no browser extension wallet and no updater of its own -
 * the Rust shell has none of those commands there.
 */
export const isTablet = /\bAndroid\b/.test(navigator.userAgent);

/** One window only, on a tablet and in the web terminal: nothing floats or pops out. */
export const oneWindow = () => isTablet || isWeb();

/** In the desktop app: the shell has the desktop's own commands. */
const isDesktop = () => isTauri() && !isTablet;

/** About this build, from the Rust shell (see src-tauri/src/about.rs). */
export interface AppInfo {
  version: string;
  /** "macos", "windows", "linux", ... */
  os: string;
  /** "aarch64", "x86_64", ... */
  arch: string;
  /** A development build rather than a release. */
  debug: boolean;
}

/** A run of the menu-bar (tray) title in one colour: green for up, red for down. */
export interface TitlePart {
  text: string;
  tone: "plain" | "up" | "down";
}

/** What the menu-bar item shows beside its icon; see src-tauri/src/tray.rs. */
export interface TrayUpdate {
  /** In coloured runs; empty for the icon alone. */
  title: TitlePart[];
}

/** A market picked in the tray panel; ids only mean something within a venue. */
export interface TrayPick {
  venue: VenueId;
  marketId: string;
  /** Also bring up the Trade page with the market's chart (the floating window asks for it). */
  chart?: boolean;
}

/** A market a `pewterdesk://` link named (src-tauri/src/deep_link.rs), checked by Rust. */
export interface DeepLink {
  venue: VenueId;
  marketId: string;
}

/** Keep in sync with EVENT in src-tauri/src/deep_link.rs. */
const DEEP_LINK_EVENT = "deep-link";

/** Events between the tray panel and the main window. */
const TRAY_MODE_EVENT = "tray-mode";
const TRAY_SELECT_EVENT = "tray-select-market";

/** Calls `handler` with each payload of app event `name`; returns the unsubscribe. */
function onEvent<T>(name: string, handler: (payload: T) => void): () => void {
  if (!isTauri()) return () => {};
  const unlisten = listen<T>(name, (e) => handler(e.payload));
  return () => {
    void unlisten.then((stop) => stop());
  };
}

/** The About box's links; the URLs themselves live in the Rust shell. */
export type AboutLink = "repository" | "issues" | "license" | "releases";

/** Where updates stand (src-tauri/src/updater.rs). Release builds only. */
export type UpdateState =
  | { state: "idle" | "checking" | "upToDate" }
  | { state: "downloading"; version: string; notes: string; total?: number; received: number }
  | { state: "ready"; version: string; notes: string; size: number }
  | { state: "failed"; message: string };

export type UpdateStatus = UpdateState & {
  /** The last finished check, in ms since the epoch. */
  lastChecked?: number;
  /** False for a development build, which never checks. */
  enabled: boolean;
};

/** Keep in sync with UPDATE_EVENT in src-tauri/src/updater.rs. */
const UPDATE_EVENT = "update-status";

export const appClient = {
  /** Undefined outside the desktop app (e.g. `make dev-ui`). */
  info: async (): Promise<AppInfo | undefined> =>
    isTauri() ? invoke<AppInfo>("app_info") : undefined,

  /**
   * Calls `handler` when the menu bar's "About" item is chosen (macOS).
   * Returns the unsubscribe; a no-op outside the desktop app.
   */
  onOpenAbout: (handler: () => void): (() => void) => {
    if (!isTauri()) return () => {};
    // Keep in sync with OPEN_ABOUT_EVENT in src-tauri/src/about.rs.
    const unlisten = listen("open-about", handler);
    return () => {
      void unlisten.then((stop) => stop());
    };
  },

  /** Redraws the menu-bar (tray) item; a no-op outside the desktop app. */
  updateTray: async (update: TrayUpdate): Promise<void> => {
    if (isDesktop()) await invoke("update_tray", { update });
  },

  /** Main window: calls `handler` with the display mode picked in the tray panel. */
  onTrayMode: (handler: (mode: string) => void) => onEvent(TRAY_MODE_EVENT, handler),

  /** Tray panel: tells the main window which display mode was picked. */
  setTrayMode: (mode: string) => (isTauri() ? emit(TRAY_MODE_EVENT, mode) : Promise.resolve()),

  /** Main window: calls `handler` with a market picked from the tray panel (any venue). */
  onTraySelectMarket: (handler: (pick: TrayPick) => void) => onEvent(TRAY_SELECT_EVENT, handler),

  /**
   * Main window: calls `handler` with each `pewterdesk://` link's market - one
   * waiting from before the page was up, then each as it comes. Rust keeps
   * one at a time and hands it over once. Returns the unsubscribe.
   */
  onDeepLink: (handler: (link: DeepLink) => void): (() => void) => {
    if (!isDesktop()) return () => {};
    const take = () =>
      void invoke<DeepLink | null>("take_deep_link").then((link) => link && handler(link));
    const off = onEvent(DEEP_LINK_EVENT, take);
    take();
    return off;
  },

  /** Tray panel and floating window: puts a market on screen in the main window, and opens it. */
  selectMarketFromTray: async (pick: TrayPick) => {
    if (!isDesktop()) return;
    await emit(TRAY_SELECT_EVENT, pick);
    await invoke("tray_open_main");
  },

  /** Tray panel: opens the main window. */
  openMainFromTray: async () => {
    if (isDesktop()) await invoke("tray_open_main");
  },

  /** Tray panel: quits the app. */
  quitFromTray: async () => {
    if (isDesktop()) await invoke("tray_quit");
  },

  /** Tray panel: fits its window to its content. */
  resizeTrayPanel: async (height: number) => {
    if (isDesktop()) await invoke("resize_tray_panel", { height });
  },

  /** Opens one chart in a window of its own. */
  openChartWindow: async (venue: VenueId, market: string, interval: CandleInterval) => {
    if (isDesktop()) await invoke("open_chart_window", { venue, market, interval });
  },

  /** Shows the floating window, or hides it if it's showing. */
  toggleFloat: async () => {
    if (isDesktop()) await invoke("toggle_float");
  },

  /** Floating window: brings itself up (a risk alert). */
  showFloat: async () => {
    if (isDesktop()) await invoke("show_float");
  },

  /**
   * Floating window: shows itself as a notification, top right, if it isn't
   * on screen. Resolves to whether that brought it up.
   */
  showFloatNotice: async (): Promise<boolean> =>
    isDesktop() ? await invoke<boolean>("show_float_notice") : false,

  /** Floating window: hides itself. */
  /** The floating notes window: shown over everything, or hidden. Desktop only. */
  showNotesWindow: async () => {
    if (isDesktop()) await invoke("show_notes_window");
  },
  hideNotesWindow: async () => {
    if (isDesktop()) await invoke("hide_notes_window");
  },
  toggleNotesWindow: async () => {
    if (isDesktop()) await invoke("toggle_notes_window");
  },

  hideFloat: async () => {
    if (isDesktop()) await invoke("hide_float");
  },

  /** Floating window: fits its window to its content, in points. */
  resizeFloat: async (width: number, height: number) => {
    if (isDesktop()) await invoke("resize_float", { width, height });
  },

  /** Floating window: snaps to a nearby edge; resolves to where it settled. */
  snapFloat: async (): Promise<[number, number] | undefined> =>
    isDesktop() ? ((await invoke<[number, number] | null>("snap_float")) ?? undefined) : undefined,

  /** Floating window: goes back to where it was last left. */
  placeFloat: async (x: number, y: number) => {
    if (isDesktop()) await invoke("place_float", { x, y });
  },

  /** Floating window: whether screen shares and recordings can't see it. */
  setFloatProtected: async (hidden: boolean) => {
    if (isDesktop()) await invoke("set_float_protected", { protected: hidden });
  },

  /** Main window: it's loaded, so the launch splash can give way to it. */
  appReady: async () => {
    if (isTauri()) await invoke("app_ready");
  },

  /**
   * Whether to show the keychain note before anything reads the keychain:
   * a build this Mac hasn't run before (macOS only; see keychain_notice.rs).
   */
  keychainNotice: async (): Promise<boolean> =>
    isTauri() ? invoke<boolean>("keychain_notice") : false,

  /** The keychain note was read: remember this build and let startup go on. */
  dismissKeychainNotice: async () => {
    if (isTauri()) await invoke("dismiss_keychain_notice");
  },

  /** Resolves once the keychain note is out of the way, for the windows beside the main one. */
  keychainNoticeCleared: async () => {
    if (isTauri()) await invoke("keychain_notice_cleared");
  },

  /**
   * Saves a P&L share card (a PNG) to the Downloads folder, under a name
   * Rust picks; resolves to where it went. Sent as raw bytes.
   */
  saveShareImage: async (png: Blob): Promise<string> => {
    if (!isTauri()) throw new Error("not in the desktop app");
    try {
      return await invoke<string>("save_share_image", new Uint8Array(await png.arrayBuffer()));
    } catch (err) {
      throw new Error(typeof err === "string" ? err : "couldn't save the image");
    }
  },

  /** Saves a backtest's report card (a PNG) to Downloads; resolves to where it went. */
  saveReportImage: async (png: Blob): Promise<string> => {
    if (!isTauri()) throw new Error("not in the desktop app");
    try {
      return await invoke<string>("save_report_image", new Uint8Array(await png.arrayBuffer()));
    } catch (err) {
      throw new Error(typeof err === "string" ? err : "couldn't save the image");
    }
  },

  /**
   * Opens a site's post page in the system browser, with `text` as the
   * caption where it takes one. Rust builds the URL from the site's name.
   */
  openShare: async (target: ShareTarget, text: string): Promise<void> => {
    if (!isTauri()) throw new Error("not in the desktop app");
    try {
      await invoke("open_share", { target, text });
    } catch (err) {
      throw new Error(typeof err === "string" ? err : "couldn't open the browser");
    }
  },

  /**
   * Opens a link the trader wrote in a note, in the system browser. Rust
   * checks it (http or https, nothing a shell reads specially) and refuses
   * anything else.
   */
  openNoteLink: async (url: string): Promise<void> => {
    if (!isTauri()) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    try {
      await invoke("open_note_link", { url });
    } catch (err) {
      throw new Error(typeof err === "string" ? err : "couldn't open the browser");
    }
  },

  /** Where updates stand; undefined outside the desktop app. */
  updateStatus: async (): Promise<UpdateStatus | undefined> =>
    isDesktop() ? invoke<UpdateStatus>("update_status") : undefined,

  /** Calls `handler` each time where updates stand changes. */
  onUpdateStatus: (handler: (status: UpdateStatus) => void) => onEvent(UPDATE_EVENT, handler),

  /** Looks for a newer release now (and downloads it, if there is one). */
  checkForUpdate: async () => {
    if (isDesktop()) await invoke("check_for_update");
  },

  /** Installs the downloaded update and restarts into it. */
  installUpdate: async () => {
    if (isDesktop()) await invoke("install_update");
  },

  /** Opens one of the fixed links in the system browser. */
  openLink: async (link: AboutLink): Promise<void> => {
    if (!isTauri()) throw new Error("not in the desktop app");
    await invoke("open_about_link", { link });
  },
};
