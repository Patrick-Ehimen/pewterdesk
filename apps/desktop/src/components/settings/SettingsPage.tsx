import {
  currentLocale,
  type Locale,
  type MessageKey,
  type RowMode,
  Select,
  Switch,
  shortAddress,
  t,
} from "@pewterdesk/ui";
import { type FormEvent, Fragment, useEffect, useState, useSyncExternalStore } from "react";
import { LuArrowLeft, LuKeyRound, LuPlay } from "react-icons/lu";
import { type DaemonState, daemonClient, type PairTicket } from "../../api/daemonClient";
import { coinClient, type WireSource, wireClient } from "../../api/venueClient";
import type { MarketColors, Theme } from "../../hooks/useAppearance";
import { useStoredChoice } from "../../hooks/useStoredChoice";
import {
  HOTKEY_GROUPS,
  HOTKEYS,
  type HotkeyGroup,
  keyLabel,
  onMac,
  pageRows,
} from "../../lib/hotkeys";
import { switchLanguage } from "../../lib/language";
import {
  currentNoteSettings,
  NOTE_CHANNELS,
  NOTE_TYPES,
  setNoteSettings,
  subscribeNotes,
} from "../../lib/notifications";
import { playSound, SOUNDS, setSoundVolume, soundVolume } from "../../lib/sound";
import type { SavedLayout } from "../../lib/workspace";
import { LayoutGallery } from "../layout/LayoutGallery";
import {
  languageOptions,
  marketColorOptions,
  pageLabel,
  ROW_MODES,
  rowModeOptions,
  themeOptions,
  VIEW_KEYS,
} from "../preferences";
import { CurrencySetting } from "./CurrencySetting";
import {
  ChoiceCards,
  ConfirmButton,
  DoneButton,
  GroupLabel,
  SectionHead,
  SettingRow,
} from "./parts";
import { QuotesDialog } from "./QuotesDialog";
import { WhisperDictation } from "./WhisperDictation";

export type SettingsSection = SectionId;

type SectionId =
  | "general"
  | "wallets"
  | "trading"
  | "hotkeys"
  | "notifications"
  | "appearance"
  | "layout"
  | "network"
  | "advanced";

/** In the design's order. `soon` sections aren't built yet and only say what's coming. */
const SECTIONS: { id: SectionId; soon?: MessageKey }[] = [
  { id: "general" },
  { id: "wallets" },
  { id: "trading", soon: "settings.trading.desc" },
  { id: "hotkeys" },
  { id: "notifications" },
  { id: "appearance" },
  { id: "layout" },
  { id: "network", soon: "settings.network.desc" },
  { id: "advanced" },
];

const navLabel = (id: SectionId) => t(`settings.nav.${id}`);

const HOTKEY_GROUP_LABEL: Record<HotkeyGroup, MessageKey> = {
  general: "hotkeys.general",
  pages: "nav.menu",
  trade: "nav.trade",
  charts: "nav.charts",
  drawing: "hotkeys.drawing",
  maps: "nav.maps",
};
const HOTKEY_LABEL: Record<string, MessageKey> = {
  palette: "hotkeys.palette",
  settings: "hotkeys.settings",
  help: "hotkeys.help",
  float: "hotkeys.float",
  newTab: "hotkeys.newTab",
  nextTab: "hotkeys.nextTab",
  back: "hotkeys.back",
  forward: "hotkeys.forward",
  quickTrade: "hotkeys.quickTrade",
  maximise: "hotkeys.maximise",
  restore: "hotkeys.restore",
  rsiView: "hotkeys.rsiView",
  trendLine: "hotkeys.draw.trendLine",
  horizontalLine: "hotkeys.draw.horizontalLine",
  horizontalRay: "hotkeys.draw.horizontalRay",
  verticalLine: "hotkeys.draw.verticalLine",
  crossLine: "hotkeys.draw.crossLine",
  fibRetracement: "hotkeys.draw.fibRetracement",
  rectangle: "hotkeys.draw.rectangle",
  measure: "hotkeys.draw.measure",
  longPosition: "hotkeys.draw.longPosition",
  shortPosition: "hotkeys.draw.shortPosition",
  text: "hotkeys.draw.text",
  brush: "hotkeys.draw.brush",
  highlighter: "hotkeys.draw.highlighter",
  magnet: "hotkeys.draw.magnet",
  stay: "hotkeys.draw.stay",
  leaveTool: "hotkeys.draw.leaveTool",
  chartKeys: "hotkeys.draw.chartKeys",
};

/** The keys of one way to press a shortcut, as keycaps. */
function Keys({ keys, mac }: { keys: readonly string[]; mac: boolean }) {
  return (
    <span className="hotkey-keys">
      {keys.map((key) => (
        <kbd key={key}>{keyLabel(key, mac)}</kbd>
      ))}
    </span>
  );
}

/** Every keyboard shortcut, by where it works. They're fixed for now. */
function HotkeysSection() {
  const mac = onMac();
  return (
    <>
      <SectionHead title={navLabel("hotkeys")} description={t("settings.hotkeys.desc")} />
      {HOTKEY_GROUPS.map((group) => (
        <div key={group}>
          <GroupLabel>{t(HOTKEY_GROUP_LABEL[group])}</GroupLabel>
          {group === "pages" &&
            pageRows().map((row) => (
              <div key={row.page} className="settings-row hotkey-row">
                <span>{t("hotkeys.page", { page: pageLabel(row.page) })}</span>
                <Keys keys={row.keys} mac={mac} />
              </div>
            ))}
          {HOTKEYS[group].map((row) => (
            <div key={row.id} className="settings-row hotkey-row">
              <span>{t(HOTKEY_LABEL[row.id] ?? "hotkeys.general")}</span>
              <span className="hotkey-ways">
                {row.keys.map((keys, i) => (
                  <Fragment key={keys.join("+")}>
                    {/* Another way to press the same thing. */}
                    {i > 0 && <span className="hotkey-or">{t("hotkeys.or")}</span>}
                    <Keys keys={keys} mac={mac} />
                  </Fragment>
                ))}
              </span>
            </div>
          ))}
        </div>
      ))}
    </>
  );
}

export interface SettingsPageProps {
  onClose: () => void;
  /** The section to open on, and to move to when it changes. */
  section?: SettingsSection;
  soundOn: boolean;
  onSound: (on: boolean) => void;
  /** The ticket asks before sending an order. */
  /** Sends one now, so the system's permission prompt can be answered. */
  onTestNotification: () => void;
  confirmOrders: boolean;
  onConfirmOrders: (on: boolean) => void;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  marketColors: MarketColors;
  onMarketColors: (colors: MarketColors) => void;
  /** The connected trading account, once wallet connection exists. */
  address: string | undefined;
  onOpenWallet: () => void;
  onResetLayout: () => void;
  /** The layout on screen, by name, and the trader's own. */
  activeLayout: string;
  savedLayouts: readonly SavedLayout[];
  /** Puts a layout on screen (and goes back to it). */
  onApplyLayout: (layout: SavedLayout) => void;
  /** Opens the layout editor on the layout on screen. */
  onEditLayout: () => void;
  onClearWatchlist: () => void;
  /** Shows the first-run setup again. */
  onRunSetup: () => void;
  /** Starts the walkthrough again. */
  onTour: () => void;
}

/** Full-page settings, after the design's settings screen. */
export function SettingsPage(props: SettingsPageProps) {
  const [section, setSection] = useState<SectionId>(props.section ?? "general");
  // Asked for from outside (the "?" shortcut opens the hotkeys list).
  const asked = props.section;
  useEffect(() => {
    if (asked) setSection(asked);
  }, [asked]);
  const current = SECTIONS.find((s) => s.id === section);

  return (
    <div className="settings">
      <nav className="settings-nav" aria-label={t("settings.title")}>
        <button type="button" className="settings-back" onClick={props.onClose}>
          <LuArrowLeft size={15} aria-hidden />
          {t("settings.back")}
        </button>
        <h1>{t("settings.title")}</h1>
        <ul>
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                aria-current={s.id === section ? "page" : undefined}
                onClick={() => setSection(s.id)}
              >
                {navLabel(s.id)}
                {s.soon && <span className="settings-soon">{t("settings.soon")}</span>}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <main className="settings-main">
        {current?.soon ? (
          <>
            <SectionHead title={navLabel(section)} description={t(current.soon)} />
            <p className="settings-empty">{t("settings.comingSoon")}</p>
          </>
        ) : section === "general" ? (
          <GeneralSection {...props} />
        ) : section === "notifications" ? (
          <NotificationsSection {...props} />
        ) : section === "wallets" ? (
          <WalletsSection {...props} />
        ) : section === "hotkeys" ? (
          <HotkeysSection />
        ) : section === "appearance" ? (
          <AppearanceSection {...props} />
        ) : section === "layout" ? (
          <LayoutSection {...props} />
        ) : (
          <AdvancedSection {...props} />
        )}
      </main>
    </div>
  );
}

/** Every layout as a card to pick from, and the way into the editor. */
function LayoutSection({
  activeLayout,
  savedLayouts,
  onApplyLayout,
  onEditLayout,
}: SettingsPageProps) {
  return (
    <>
      <SectionHead title={navLabel("layout")} description={t("settings.layout.desc")} />
      <div className="settings-actions">
        <button type="button" className="settings-button" onClick={onEditLayout}>
          {t("layout.editCurrent")}
        </button>
      </div>
      <LayoutGallery active={activeLayout} saved={savedLayouts} onApply={onApplyLayout} />
    </>
  );
}

function GeneralSection({
  soundOn,
  onSound,
  confirmOrders,
  onConfirmOrders,
  onTour,
}: SettingsPageProps) {
  const locale = currentLocale();
  return (
    <>
      <SectionHead title={navLabel("general")} description={t("settings.general.desc")} />
      {/* The walkthrough's last step points here. */}
      <div className="settings-tour">
        <SettingRow title={t("settings.tour")} help={t("settings.tourHelp")}>
          <button type="button" className="settings-button" onClick={onTour}>
            {t("settings.tourButton")}
          </button>
        </SettingRow>
      </div>
      <GroupLabel>{t("menu.language")}</GroupLabel>
      <p className="settings-help">{t("settings.languageHelp")}</p>
      <ChoiceCards<Locale>
        legend={t("menu.language")}
        options={languageOptions()}
        value={locale}
        onChange={(next) => next !== locale && switchLanguage(next)}
        columns={4}
      />
      <CurrencySetting />
      <GroupLabel>{t("settings.sounds")}</GroupLabel>
      <SettingRow title={t("settings.sounds")} help={t("settings.soundsHelp")}>
        <Switch checked={soundOn} onChange={onSound} label={t("settings.sounds")} />
      </SettingRow>
      <GroupLabel>{t("settings.confirmOrders")}</GroupLabel>
      <SettingRow title={t("settings.confirmOrders")} help={t("settings.confirmOrdersHelp")}>
        <Switch
          checked={confirmOrders}
          onChange={onConfirmOrders}
          label={t("settings.confirmOrders")}
        />
      </SettingRow>
    </>
  );
}

/**
 * Where each kind of notification goes: a toast in the app, a desktop
 * notification when the app isn't in front, a sound. Read from and written
 * to the notification store directly, so it's the same in every window.
 */
function NotificationsSection({ onTestNotification }: SettingsPageProps) {
  const settings = useSyncExternalStore(subscribeNotes, currentNoteSettings);
  const [quotesOpen, setQuotesOpen] = useState(false);
  return (
    <>
      <SectionHead
        title={navLabel("notifications")}
        description={t("settings.notifications.desc")}
      />
      <GroupLabel>{t("settings.dnd")}</GroupLabel>
      <SettingRow title={t("settings.dnd")} help={t("settings.dndHelp")}>
        <Switch
          checked={settings.dnd}
          onChange={(dnd) => setNoteSettings({ ...settings, dnd })}
          label={t("settings.dnd")}
        />
      </SettingRow>
      <SettingRow title={t("settings.volume")} help={t("settings.volumeHelp")}>
        <VolumeSlider />
      </SettingRow>
      <GroupLabel>{t("settings.notifyTypes")}</GroupLabel>
      <p className="settings-help">{t("settings.notifyTypesHelp")}</p>
      <table className="settings-notify">
        <thead>
          <tr>
            <th scope="col" className="settings-notify-head">
              {t("settings.notifyType")}
            </th>
            {NOTE_CHANNELS.map((c) => (
              <th key={c} scope="col" className="settings-notify-head">
                {t(`settings.notifyChannel.${c}`)}
              </th>
            ))}
            <th scope="col" className="settings-notify-head">
              {t("settings.notifySound")}
            </th>
          </tr>
        </thead>
        <tbody>
          {NOTE_TYPES.map((type) => (
            <tr key={type}>
              <th scope="row" className="settings-notify-type">
                {t(`notes.type.${type}`)}
                <small className="settings-notify-desc">{t(`settings.notifyDesc.${type}`)}</small>
              </th>
              {NOTE_CHANNELS.map((c) => (
                <td key={c} className="settings-notify-cell">
                  <Switch
                    checked={settings.types[type][c]}
                    onChange={(on) =>
                      setNoteSettings({
                        ...settings,
                        types: { ...settings.types, [type]: { ...settings.types[type], [c]: on } },
                      })
                    }
                    label={`${t(`notes.type.${type}`)}: ${t(`settings.notifyChannel.${c}`)}`}
                  />
                </td>
              ))}
              <td className="settings-notify-cell settings-notify-sound">
                <Select
                  label={`${t(`notes.type.${type}`)}: ${t("settings.notifySound")}`}
                  value={settings.sounds[type]}
                  options={SOUNDS.map((id) => ({ value: id, label: t(`sound.${id}`) }))}
                  onChange={(sound) => {
                    setNoteSettings({ ...settings, sounds: { ...settings.sounds, [type]: sound } });
                    playSound(sound, true);
                  }}
                />
                <button
                  type="button"
                  className="pd-icon-button"
                  disabled={settings.sounds[type] === "none"}
                  aria-label={t("settings.soundPlay", {
                    sound: t(`sound.${settings.sounds[type]}`),
                  })}
                  title={t("settings.soundPlay", { sound: t(`sound.${settings.sounds[type]}`) })}
                  onClick={() => playSound(settings.sounds[type], true)}
                >
                  <LuPlay size={13} aria-hidden />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <SettingRow title={t("quotes.setting")} help={t("quotes.settingHelp")}>
        <button type="button" className="settings-button" onClick={() => setQuotesOpen(true)}>
          {t("quotes.seeAll")}
        </button>
      </SettingRow>
      {quotesOpen && <QuotesDialog onClose={() => setQuotesOpen(false)} />}
      <SettingRow
        title={t("settings.notificationsTest")}
        help={t("settings.notificationsTestHelp")}
      >
        <button type="button" className="settings-button" onClick={onTestNotification}>
          {t("settings.notificationsSend")}
        </button>
      </SettingRow>
    </>
  );
}

/** How loud every sound is, 0 to 100, with a sound to hear it by. */
function VolumeSlider() {
  const [volume, setVolume] = useState(soundVolume);
  return (
    <span className="settings-volume">
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={volume}
        aria-label={t("settings.volume")}
        onChange={(e) => {
          const next = Number(e.target.value);
          setVolume(next);
          setSoundVolume(next);
        }}
        // Heard once the slider is let go, not on every step.
        onPointerUp={() => playSound("chime", true)}
        onKeyUp={() => playSound("chime", true)}
      />
      <span className="pd-num settings-volume-value">{volume}%</span>
      <button
        type="button"
        className="pd-icon-button"
        aria-label={t("settings.volumeTest")}
        title={t("settings.volumeTest")}
        onClick={() => playSound("chime", true)}
      >
        <LuPlay size={13} aria-hidden />
      </button>
    </span>
  );
}

function WalletsSection({ address, onOpenWallet }: SettingsPageProps) {
  return (
    <>
      <SectionHead title={navLabel("wallets")} description={t("settings.wallets.desc")} />
      <div className="settings-cards-2">
        <section className="settings-panel" aria-labelledby="settings-connected">
          <GroupLabel>
            <span id="settings-connected">{t("settings.connected")}</span>
          </GroupLabel>
          {address ? (
            <div className="settings-identity">
              <span className="pd-live-dot" data-live aria-hidden />
              <div>
                <strong className="pd-num" title={address}>
                  {shortAddress(address)}
                </strong>
              </div>
            </div>
          ) : (
            <>
              <p className="settings-help">{t("settings.noConnected")}</p>
              <div className="settings-actions">
                <button
                  type="button"
                  className="settings-button"
                  data-primary
                  onClick={onOpenWallet}
                >
                  {t("wallet.connect")}
                </button>
              </div>
            </>
          )}
        </section>

        <section className="settings-panel" aria-labelledby="settings-keys">
          <GroupLabel>
            <span id="settings-keys">{t("settings.keys")}</span>
          </GroupLabel>
          <div className="settings-identity">
            <span className="settings-icon" aria-hidden>
              <LuKeyRound size={16} />
            </span>
            <div>
              <strong>{t("settings.keysNone")}</strong>
              <span>{t("settings.keysHelp")}</span>
            </div>
          </div>
        </section>
      </div>

      <GroupLabel>{t("settings.safeguards")}</GroupLabel>
      <p className="settings-help">{t("settings.safeguardsHelp")}</p>
    </>
  );
}

function AppearanceSection({ theme, onTheme, marketColors, onMarketColors }: SettingsPageProps) {
  const [bookMode, setBookMode] = useStoredChoice<RowMode>(VIEW_KEYS.book, ROW_MODES, "table");
  const [tradesMode, setTradesMode] = useStoredChoice<RowMode>(
    VIEW_KEYS.trades,
    ROW_MODES,
    "table",
  );
  return (
    <>
      <SectionHead title={navLabel("appearance")} description={t("settings.appearance.desc")} />
      <GroupLabel>{t("menu.theme")}</GroupLabel>
      <ChoiceCards<Theme>
        legend={t("menu.theme")}
        options={themeOptions()}
        value={theme}
        onChange={(next) => next !== theme && onTheme(next)}
        columns={3}
      />
      <GroupLabel>{t("settings.marketColors")}</GroupLabel>
      <ChoiceCards<MarketColors>
        legend={t("settings.marketColors")}
        options={marketColorOptions()}
        value={marketColors}
        onChange={onMarketColors}
        columns={2}
      />
      <GroupLabel>{t("settings.bookView")}</GroupLabel>
      <ChoiceCards<RowMode>
        legend={t("settings.bookView")}
        options={rowModeOptions()}
        value={bookMode}
        onChange={setBookMode}
        columns={2}
      />
      <GroupLabel>{t("settings.tradesView")}</GroupLabel>
      <ChoiceCards<RowMode>
        legend={t("settings.tradesView")}
        options={rowModeOptions()}
        value={tradesMode}
        onChange={setTradesMode}
        columns={2}
      />
    </>
  );
}

/** Clears every preference this app keeps in browser storage (all "pd." keys), then reloads. */
function resetAllPreferences() {
  try {
    const keys = Object.keys(localStorage).filter((k) => k.startsWith("pd."));
    for (const key of keys) localStorage.removeItem(key);
  } catch {
    // Storage unavailable: there's nothing stored to reset.
  }
  window.location.reload();
}

/**
 * The CoinGecko demo API key for the Overview tab's coin info: checked with
 * CoinGecko, then kept in the keychain. Without one, the overview works
 * keyless at a lower rate limit. The key never comes back from Rust.
 */
function CoinGeckoKey() {
  const [saved, setSaved] = useState<boolean>();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    coinClient.hasKey().then(setSaved, () => setSaved(false));
  }, []);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const pasted = key;
    setKey("");
    setBusy(true);
    setError(undefined);
    try {
      await coinClient.setKey(pasted);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("error.failed"));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setError(undefined);
    try {
      await coinClient.clearKey();
      setSaved(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("error.failed"));
    }
  };

  return (
    <SettingRow title={t("settings.coingecko")} help={t("settings.coingeckoHelp")}>
      {saved ? (
        <div className="settings-actions">
          <span className="settings-help">{t("settings.coingeckoSaved")}</span>
          <button type="button" className="settings-button" onClick={remove}>
            {t("settings.coingeckoRemove")}
          </button>
        </div>
      ) : (
        <form className="settings-key-form" onSubmit={save}>
          <input
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            placeholder="CG-…"
            aria-label={t("settings.coingecko")}
            autoComplete="off"
            spellCheck={false}
            required
          />
          <button type="submit" className="settings-button" data-primary disabled={busy}>
            {busy ? t("apiKey.checking", { venue: "CoinGecko" }) : t("settings.coingeckoSave")}
          </button>
        </form>
      )}
      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}
    </SettingRow>
  );
}

/**
 * A news aggregator's API key for the News feed panel, kept in the keychain.
 * Tree's feed works without one (a few seconds behind); Phoenix's needs one.
 * The key never comes back from Rust.
 */
function NewsKey({ source }: { source: WireSource }) {
  const [saved, setSaved] = useState<boolean>();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const name = t(`wire.source.${source}`);

  useEffect(() => {
    wireClient.keys().then(
      (keys) => setSaved(keys[source]),
      () => setSaved(false),
    );
  }, [source]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    const pasted = key;
    setKey("");
    setBusy(true);
    setError(undefined);
    try {
      await wireClient.setKey(source, pasted);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("error.failed"));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    setError(undefined);
    try {
      await wireClient.clearKey(source);
      setSaved(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("error.failed"));
    }
  };

  return (
    <SettingRow title={t("settings.newsKey", { name })} help={t(`settings.newsKeyHelp.${source}`)}>
      {saved ? (
        <div className="settings-actions">
          <span className="settings-help">{t("settings.newsKeySaved")}</span>
          <button type="button" className="settings-button" onClick={remove}>
            {t("settings.coingeckoRemove")}
          </button>
        </div>
      ) : (
        <form className="settings-key-form" onSubmit={save}>
          <input
            type="password"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            aria-label={t("settings.newsKey", { name })}
            autoComplete="off"
            spellCheck={false}
            required
          />
          <button type="submit" className="settings-button" data-primary disabled={busy}>
            {t("settings.coingeckoSave")}
          </button>
        </form>
      )}
      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}
    </SettingRow>
  );
}

/**
 * "Always on": runs the engine in pdd, so algos keep going with the app
 * quit. Turning it on installs pdd and pairs the app with it (the user
 * approves in pdd's dialog, which shows the same code); off halts pdd's
 * algos and removes it.
 */
function AlwaysOn() {
  const [state, setState] = useState<DaemonState>();
  const [ticket, setTicket] = useState<PairTicket>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    daemonClient.state().then(setState, () => setState(undefined));
  }, []);

  // While a pairing waits on the user, ask how it went once a second.
  useEffect(() => {
    if (!ticket) return;
    let live = true;
    const id = setInterval(async () => {
      try {
        const status = await daemonClient.pairStatus(ticket.requestId);
        if (!live || status === "pending") return;
        setTicket(undefined);
        if (status !== "approved") setError(t(`settings.alwaysOn.${status}`));
        setState(await daemonClient.state());
      } catch (err) {
        setTicket(undefined);
        setError(err instanceof Error ? err.message : t("error.failed"));
      }
    }, 1000);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [ticket]);

  const pair = async () => {
    setError(undefined);
    try {
      setTicket(await daemonClient.pair());
    } catch (err) {
      setError(err instanceof Error ? err.message : t("error.failed"));
    }
  };

  const toggle = async (on: boolean) => {
    setBusy(true);
    setError(undefined);
    try {
      const next = await daemonClient.setAlwaysOn(on);
      setState(next);
      if (on && next.connected && !next.paired) await pair();
    } catch (err) {
      setError(err instanceof Error ? err.message : t("error.failed"));
    } finally {
      setBusy(false);
    }
  };

  const status = !state?.alwaysOn
    ? undefined
    : ticket
      ? t("settings.alwaysOn.approve", { code: ticket.code })
      : !state.connected
        ? t("settings.alwaysOn.unreachable")
        : state.paired
          ? t("settings.alwaysOn.running")
          : t("settings.alwaysOn.unpaired");
  return (
    <SettingRow
      title={t("settings.alwaysOn.title")}
      help={
        state && !state.available ? t("settings.alwaysOn.unavailable") : t("settings.alwaysOn.help")
      }
    >
      <Switch
        checked={state?.alwaysOn ?? false}
        onChange={(on) => void toggle(on)}
        label={t("settings.alwaysOn.title")}
        disabled={busy || !state?.available}
      />
      {status && (
        <p
          className="settings-help"
          role="status"
          data-warn={(state?.alwaysOn && !state.connected) || undefined}
        >
          {status}
        </p>
      )}
      {state?.alwaysOn && state.connected && !state.paired && !ticket && (
        <button type="button" className="settings-button" onClick={() => void pair()}>
          {t("settings.alwaysOn.pair")}
        </button>
      )}
      {error && (
        <p className="settings-error" role="alert">
          {error}
        </p>
      )}
    </SettingRow>
  );
}

function AdvancedSection({ onResetLayout, onClearWatchlist, onRunSetup }: SettingsPageProps) {
  return (
    <>
      <SectionHead title={navLabel("advanced")} description={t("settings.advanced.desc")} />
      <AlwaysOn />
      <WhisperDictation />
      <CoinGeckoKey />
      <NewsKey source="tree" />
      <NewsKey source="phoenix" />
      <SettingRow title={t("settings.runSetup")} help={t("settings.runSetupDesc")}>
        <DoneButton onClick={onRunSetup}>{t("settings.runSetup")}</DoneButton>
      </SettingRow>
      <SettingRow title={t("settings.resetLayout")} help={t("settings.resetLayoutHelp")}>
        <DoneButton onClick={onResetLayout}>{t("settings.resetLayout")}</DoneButton>
      </SettingRow>
      <SettingRow title={t("settings.clearWatchlist")} help={t("settings.clearWatchlistHelp")}>
        <DoneButton onClick={onClearWatchlist}>{t("settings.clearWatchlist")}</DoneButton>
      </SettingRow>
      <div className="settings-danger">
        <SettingRow title={t("settings.resetAll")} help={t("settings.resetAllHelp")}>
          <ConfirmButton onConfirm={resetAllPreferences}>
            {t("settings.resetAllButton")}
          </ConfirmButton>
        </SettingRow>
      </div>
    </>
  );
}
