import {
  currentLocale,
  IconButton,
  languageName,
  OptionsMenu,
  StarButton,
  shortAddress,
  t,
} from "@pewterdesk/ui";
import { type ReactNode, useState } from "react";
import {
  LuChevronsLeft,
  LuGlobe,
  LuKeyRound,
  LuLayoutGrid,
  LuNotebookPen,
  LuPalette,
  LuPictureInPicture2,
  LuSearch,
  LuSettings,
  LuVolume2,
  LuVolumeX,
  LuWallet,
  LuZap,
} from "react-icons/lu";
import { appClient, oneWindow } from "../../api/appClient";
import type { Theme } from "../../hooks/useAppearance";
import type { VenueAccount } from "../../lib/account";
import { switchLanguage } from "../../lib/language";
import { languageOptions, themeOptions } from "../preferences";
import { AccountAvatar } from "../wallet/AccountAvatar";

/** Lucide icons (via react-icons) at the header's icon size. */
const ICON_SIZE = 17;

interface HeaderActionsProps {
  /** Symbol of the market on screen, for the watchlist star; unset while loading. */
  marketSymbol: string | undefined;
  starred: boolean;
  onToggleStar: () => void;
  quickTradeOpen: boolean;
  onToggleQuickTrade: () => void;
  /** Opens the command palette. */
  onPalette: () => void;
  editing: boolean;
  onToggleLayout: () => void;
  soundOn: boolean;
  onSound: (on: boolean) => void;
  /** The alerts bell and its popover. */
  alerts: ReactNode;
  /** The notification centre's inbox and its panel. */
  notifications: ReactNode;
  notesOpen: boolean;
  onToggleNotes: () => void;
  settingsOpen: boolean;
  onToggleSettings: () => void;
  theme: Theme;
  onTheme: (theme: Theme) => void;
  address: string | undefined;
  /** The active account's name, for the chip's tooltip. */
  accountName?: string;
  /** The active account, whose picture the chip shows. */
  account?: Pick<VenueAccount, "venue" | "id">;
  /** Marks a demo account (demo funds) on the chip. */
  demo?: boolean;
  /** How the venue on screen connects, which the button names. */
  connectAuth: "wallet" | "apiKey";
  onOpenWallet: () => void;
  /** The account's own page (Portfolio), from the connected account's picture. */
  onOpenAccount: () => void;
}

/**
 * The header's right end. Seven actions are always there (the watchlist
 * star, search, quick trade, the floating window, notes, alerts and
 * notifications); the
 * rest (layout, sound, language, theme, settings) roll out to their left on
 * hover. Then the wallet.
 */
export function HeaderActions({
  marketSymbol,
  starred,
  onToggleStar,
  quickTradeOpen,
  onToggleQuickTrade,
  onPalette,
  editing,
  onToggleLayout,
  soundOn,
  onSound,
  alerts,
  notifications,
  notesOpen,
  onToggleNotes,
  settingsOpen,
  onToggleSettings,
  theme,
  onTheme,
  address,
  accountName,
  account,
  demo,
  connectAuth,
  onOpenWallet,
  onOpenAccount,
}: HeaderActionsProps) {
  const locale = currentLocale();
  // Clicking the chevron keeps the rest of the actions out; hovering shows them anyway.
  const [moreOpen, setMoreOpen] = useState(false);

  return (
    <div className="app-actions">
      {/* The rest of the actions: rolled up, and out to the left when the
          pointer is over the bar, one of them has the focus or its menu is
          open, or the chevron has been clicked. */}
      <div className="app-actions-more" data-open={moreOpen || undefined}>
        <div className="app-actions-roll">
          <IconButton
            label={t(editing ? "action.doneLayout" : "action.editLayout")}
            pressed={editing}
            onClick={onToggleLayout}
          >
            <LuLayoutGrid size={ICON_SIZE} aria-hidden />
          </IconButton>
          <IconButton
            label={t(soundOn ? "action.mute" : "action.unmute")}
            onClick={() => onSound(!soundOn)}
          >
            {soundOn ? (
              <LuVolume2 size={ICON_SIZE} aria-hidden />
            ) : (
              <LuVolumeX size={ICON_SIZE} aria-hidden />
            )}
          </IconButton>
          <OptionsMenu
            label={t("action.language", { language: languageName(locale) })}
            heading={t("menu.language")}
            icon={<LuGlobe size={ICON_SIZE} aria-hidden />}
            className=""
            columns={4}
            options={languageOptions()}
            value={locale}
            onChange={(next) => next !== locale && switchLanguage(next)}
          />
          <OptionsMenu
            label={t("action.theme", { theme: t(`theme.${theme}.name`) })}
            heading={t("menu.theme")}
            icon={<LuPalette size={ICON_SIZE} aria-hidden />}
            className=""
            columns={3}
            menuClassName="theme-menu"
            options={themeOptions()}
            value={theme}
            onChange={(next) => next !== theme && onTheme(next)}
          />
          <IconButton
            label={t(settingsOpen ? "settings.back" : "action.settings")}
            pressed={settingsOpen}
            onClick={onToggleSettings}
          >
            <LuSettings size={ICON_SIZE} aria-hidden />
          </IconButton>
        </div>
      </div>
      <IconButton
        className="app-actions-toggle"
        label={t("action.more")}
        pressed={moreOpen}
        onClick={() => setMoreOpen((open) => !open)}
      >
        <LuChevronsLeft size={ICON_SIZE} aria-hidden />
      </IconButton>
      {/* The seven always in reach. */}
      {marketSymbol && (
        <StarButton
          starred={starred}
          name={marketSymbol}
          size={ICON_SIZE}
          onToggle={onToggleStar}
        />
      )}
      <IconButton label={t("cmd.open")} onClick={onPalette}>
        <LuSearch size={ICON_SIZE} aria-hidden />
      </IconButton>
      <IconButton
        label={t("action.quickTrade")}
        pressed={quickTradeOpen}
        onClick={onToggleQuickTrade}
      >
        <LuZap size={ICON_SIZE} aria-hidden />
      </IconButton>
      {/* A tablet or a browser tab has one window: no floating one to open. */}
      {!oneWindow() && (
        <IconButton label={t("float.open")} onClick={() => void appClient.toggleFloat()}>
          <LuPictureInPicture2 size={ICON_SIZE} aria-hidden />
        </IconButton>
      )}
      <IconButton label={t("notepad.open")} pressed={notesOpen} onClick={onToggleNotes}>
        <LuNotebookPen size={ICON_SIZE} aria-hidden />
      </IconButton>
      {alerts}
      {notifications}

      {address ? (
        <button
          type="button"
          className="app-wallet-chip"
          // Just the picture; the name and address are in the tooltip.
          title={t("wallet.connectedAddress", {
            address: accountName ? `${accountName} · ${address}` : address,
          })}
          aria-label={t("wallet.connectedAddress", {
            address: accountName ? `${accountName} · ${address}` : address,
          })}
          onClick={onOpenAccount}
        >
          {account ? (
            <AccountAvatar account={account} size={34} live />
          ) : (
            <>
              <span className="pd-live-dot" data-live aria-hidden />
              <span className="pd-num">{shortAddress(address)}</span>
            </>
          )}
          {demo && <span className="app-demo-tag">{t("accounts.demo")}</span>}
        </button>
      ) : (
        <button type="button" className="app-connect" onClick={onOpenWallet}>
          {connectAuth === "apiKey" ? (
            <LuKeyRound size={ICON_SIZE} aria-hidden />
          ) : (
            <LuWallet size={ICON_SIZE} aria-hidden />
          )}
          {t(connectAuth === "apiKey" ? "apiKey.connect" : "wallet.connect")}
        </button>
      )}
    </div>
  );
}
