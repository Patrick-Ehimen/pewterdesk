use tauri::Manager;

mod about;
mod ai_assistant;
mod ai_providers;
mod algos;
#[cfg(target_os = "android")]
mod android_tls;
mod backtest;
mod binance_key;
mod blofin_key;
mod bots;
#[cfg(desktop)]
mod browser_connect;
mod bybit_key;
// On a tablet too, for its market id check (`cloud.rs`); it opens no window there.
mod chart_window;
mod cloud;
mod coin_info;
mod coin_overview;
mod daemon;
mod deep_link;
mod dictation;
mod econ_calendar;
mod exchange_notices;
mod fear_greed;
#[cfg(desktop)]
mod float;
mod fx_rates;
mod keychain;
mod keychain_notice;
mod live_trading;
#[cfg(desktop)]
mod menubar;
mod news_feeds;
mod news_wire;
mod note_links;
#[cfg(desktop)]
mod notes_window;
mod notify;
mod okx_liquidations;
mod share;
mod splash;
mod trade_archive;
mod traders;
mod trading_rules;
#[cfg(desktop)]
mod tray;
#[cfg(desktop)]
mod updater;
mod venues;
mod wallet;
mod whisper;

/// Control+Option+Space shows or hides the floating window from any app, and
/// Control+Option+N the floating notes.
#[cfg(desktop)]
/// If another app already holds the shortcut, the window still opens from
/// the menu bar and the main window: registering is best-effort.
fn float_shortcut(app: &tauri::App) {
    use tauri_plugin_global_shortcut::{
        Builder, Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState,
    };

    let toggle = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::Space);
    let notes = Shortcut::new(Some(Modifiers::CONTROL | Modifiers::ALT), Code::KeyN);
    let plugin = Builder::new()
        .with_handler(move |app, shortcut, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            if shortcut == &toggle {
                float::toggle(app);
            } else if shortcut == &notes {
                notes_window::toggle(app);
            }
        })
        .build();
    if app.handle().plugin(plugin).is_ok() {
        let _ = app.global_shortcut().register(toggle);
        let _ = app.global_shortcut().register(notes);
    }
}

/// The engine's event log, in the app's data folder.
const EVENT_LOG: &str = "events.sqlite3";

/// The desktop's plugins: one copy running, and updates. Android has
/// neither (the system keeps one copy; updates come from the store).
#[cfg(desktop)]
fn desktop_plugins(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder
        // First, so a second launch hands over before anything else is set
        // up: two copies would each keep their own venue streams and
        // keychain prompts. Opening the app again just brings this one
        // forward. What the launch was given is ignored, never acted on, but
        // for a `pewterdesk://` link, which the plugin's `deep-link` feature
        // hands to the deep-link plugin and `deep_link.rs` checks.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            splash::bring_forward(app);
        }))
        .plugin(tauri_plugin_deep_link::init())
        // Used from Rust only (`updater.rs`): the page is granted none of
        // the plugin's own commands, and installs nothing itself.
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(browser_connect::BrowserConnect::default())
}

#[cfg(mobile)]
fn desktop_plugins(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Two rustls crypto backends are compiled in (aws-lc-rs through reqwest,
    // ring through tauri-plugin-updater), so rustls can't pick one itself and
    // the first TLS config built without one (a websocket's) would panic.
    // aws-lc-rs is the one every HTTP client here already uses. An error only
    // means one is already installed.
    let _ = rustls::crypto::aws_lc_rs::default_provider().install_default();

    #[cfg(target_os = "android")]
    android_tls::init();
    let venues = venues::Venues::new().expect("failed to set up venue adapters");

    let builder = desktop_plugins(tauri::Builder::default())
        // Used from Rust only (`notify::notify`): the page is granted none of
        // the plugin's own commands.
        .plugin(tauri_plugin_notification::init())
        .manage(venues)
        .manage(whisper::WhisperState::default())
        .manage(cloud::CloudState::new().expect("failed to set up the cloud client"))
        .manage(coin_info::CoinInfoState::new().expect("failed to set up the coin info client"))
        .manage(okx_liquidations::OkxState::new().expect("failed to set up the OKX client"))
        .manage(traders::TradersState::new().expect("failed to set up the top traders client"))
        .manage(news_feeds::NewsState::new().expect("failed to set up the news client"))
        .manage(
            econ_calendar::CalendarState::new(env!("CARGO_PKG_VERSION"))
                .expect("failed to set up the calendar client"),
        )
        .manage(fx_rates::FxState::new().expect("failed to set up the exchange rate client"))
        .manage(trade_archive::ArchiveState::new().expect("failed to set up the trade file client"))
        .manage(
            fear_greed::FearGreedState::new().expect("failed to set up the fear and greed client"),
        )
        .manage(
            exchange_notices::NoticesState::new()
                .expect("failed to set up the exchange notices client"),
        )
        .manage(news_wire::NewsWireState::new().expect("failed to set up the news wire client"))
        .manage(ai_assistant::AiState::new().expect("failed to set up the AI client"))
        .manage(wallet::Onboarding::default())
        .manage(daemon::DaemonLink::new())
        .manage(deep_link::DeepLinks::default())
        .setup(|app| {
            // The engine's router and its gate: which live accounts may
            // trade, and the trader's own rules, kept in the config folder;
            // and its event log, in the data folder. Without the log no
            // opening order is sent (the engine refuses it).
            let config = app.path().app_config_dir().ok();
            let data = app.path().app_data_dir().ok();
            let log = data
                .as_ref()
                .and_then(|dir| pewterdesk_engine::EventLog::open(&dir.join(EVENT_LOG)).ok());
            let mut engine = pewterdesk_engine::Engine::load(config.as_deref(), log);
            // One engine per account: an account the daemon (`pdd`) trades
            // is refused here, and the other way round.
            if let Some(dir) = &data {
                engine = engine.with_locks(dir.join(pewterdesk_engine::owner::LOCK_DIR));
            }
            app.manage(engine);
            // Closed candles kept for bots' backtests and paper runs.
            if let Some(recorder) = data.as_ref().and_then(|dir| {
                pewterdesk_engine::Recorder::open(&dir.join("candles.sqlite3")).ok()
            }) {
                app.manage(std::sync::Arc::new(recorder));
            }
            // Before anything at start reads the keychain, the page may have
            // a note to show about the password prompt macOS is about to give.
            app.manage(keychain_notice::KeychainNotice::new(config));
            // Algos run on the engine here; any the app closed on are dealt
            // with now.
            algos::install(app.handle());
            // With always on, the link to pdd: kept up while the app runs.
            daemon::install(app.handle());
            #[cfg(target_os = "macos")]
            {
                menubar::install(app)?;
                notify::install(app.handle());
            }
            // The menu bar item, the floating window and the update check
            // are the desktop's; a tablet has one window and its store.
            #[cfg(desktop)]
            {
                // Release builds look for a newer release now and then.
                updater::install(app.handle());
                tray::install(app)?;
                float::install(app)?;
                notes_window::install(app)?;
                float_shortcut(app);
                // `pewterdesk://` links: a market put on screen, nothing more.
                deep_link::install(app);
                splash::arm_fallback(app.handle());
            }
            Ok(())
        })
        // A page starting to load (a reload, a language switch) drops the old
        // page's streams, which it can no longer unsubscribe from.
        .on_page_load(|webview, payload| {
            if payload.event() == tauri::webview::PageLoadEvent::Started {
                webview
                    .state::<venues::Venues>()
                    .end_streams_for(webview.label());
            }
        })
        .on_window_event(on_window_event);
    #[cfg(desktop)]
    let builder = builder.on_menu_event(|app, event| menubar::on_menu(app, event.id().as_ref()));
    builder
        .invoke_handler(handlers())
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app, _event| {
            // The Dock icon brings a hidden window back.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = _event {
                tray::show_main(_app);
            }
        });
}

/// Closing the main window keeps the app in the menu bar (tray), where
/// prices and PnL stay live; Quit really quits. Linux trays aren't
/// dependable, so there closing still quits. The panel only ever hides. A
/// tablet's one window is the system's to close.
#[cfg(desktop)]
fn on_window_event(window: &tauri::Window, event: &tauri::WindowEvent) {
    match event {
        // Only the main window and the panel stay alive when closed; the
        // splash closes for good.
        tauri::WindowEvent::CloseRequested { api, .. } => {
            let keep = window.label() == tray::PANEL_LABEL
                || window.label() == float::FLOAT_LABEL
                || window.label() == notes_window::NOTES_LABEL
                || (window.label() == "main"
                    && cfg!(any(target_os = "macos", target_os = "windows")));
            if keep {
                api.prevent_close();
                #[cfg(target_os = "macos")]
                if window.label() == "main" && window.is_fullscreen().unwrap_or(false) {
                    fullscreen_close::leave_then_hide(window);
                    return;
                }
                let _ = window.hide();
            } else if window.label() == "main" {
                // Closing the main window quits here: its charts go too.
                chart_window::close_all(window.app_handle());
            }
        }
        // The panel closes when you click anywhere else.
        tauri::WindowEvent::Focused(false) if window.label() == tray::PANEL_LABEL => {
            tray::panel_blurred(window.app_handle());
        }
        _ => {}
    }
}

/// A fullscreen window on macOS is a Space of its own: hiding it there
/// leaves that Space behind, black. So closing it in fullscreen leaves
/// fullscreen first and hides it once AppKit says the way out has finished
/// (`NSWindowDidExitFullScreenNotification`, after the animation: the window
/// loses its fullscreen style mask before that, mid-way). The menu bar item
/// stays as it does after any close.
#[cfg(target_os = "macos")]
mod fullscreen_close {
    use std::cell::RefCell;
    use std::ptr::NonNull;
    use std::time::Duration;

    use block2::RcBlock;
    use objc2::rc::Retained;
    use objc2::runtime::{AnyObject, NSObjectProtocol, ProtocolObject};
    use objc2_app_kit::NSWindowDidExitFullScreenNotification;
    use objc2_foundation::{NSNotification, NSNotificationCenter};
    use tauri::Manager;

    /// If AppKit never says it's done, the hide goes ahead after this.
    const FALLBACK: Duration = Duration::from_secs(2);

    thread_local! {
        /// The observer of a close still waiting to hide; main thread only.
        static WAITING: RefCell<Option<Retained<ProtocolObject<dyn NSObjectProtocol>>>> =
            const { RefCell::new(None) };
    }

    /// Called on the main thread, from the window's close request.
    pub fn leave_then_hide(window: &tauri::Window) {
        if WAITING.with(|w| w.borrow().is_some()) {
            return; // a second close while the first is on its way out
        }
        let Ok(ptr) = window.ns_window() else {
            let _ = window.hide();
            return;
        };
        // SAFETY: tauri hands back the window's live NSWindow, which is
        // only used here, on the main thread, to name the sender to watch.
        let ns: &AnyObject = unsafe { &*(ptr as *const AnyObject) };
        let on_exit = {
            let window = window.clone();
            RcBlock::new(move |_: NonNull<NSNotification>| finish(&window))
        };
        // SAFETY: the sender is the window's NSWindow, no queue means the
        // block runs where AppKit posts (the main thread), and the observer
        // is removed in `finish` before it's dropped.
        let observer = unsafe {
            NSNotificationCenter::defaultCenter().addObserverForName_object_queue_usingBlock(
                Some(NSWindowDidExitFullScreenNotification),
                Some(ns),
                None,
                &on_exit,
            )
        };
        WAITING.with(|w| *w.borrow_mut() = Some(observer));

        if window.set_fullscreen(false).is_err() {
            finish(window);
            return;
        }
        let window = window.clone();
        std::thread::spawn(move || {
            std::thread::sleep(FALLBACK);
            let app = window.app_handle().clone();
            let _ = app.run_on_main_thread(move || finish(&window));
        });
    }

    /// Main thread only. Hides the window once, whichever comes first.
    fn finish(window: &tauri::Window) {
        let Some(observer) = WAITING.with(|w| w.borrow_mut().take()) else {
            return;
        };
        // SAFETY: the observer is the one `addObserverForName` returned.
        let observer: &AnyObject = (*observer).as_ref();
        unsafe { NSNotificationCenter::defaultCenter().removeObserver(observer) };
        let _ = window.hide();
    }
}

#[cfg(mobile)]
fn on_window_event(_window: &tauri::Window, _event: &tauri::WindowEvent) {}

/// The page's commands. The desktop's own (the menu bar item, the floating
/// and chart windows, updates, a browser extension wallet's page) aren't
/// there on a tablet.
fn handlers() -> impl Fn(tauri::ipc::Invoke) -> bool + Send + Sync + 'static {
    tauri::generate_handler![
        about::app_info,
        cloud::cloud_status,
        cloud::cloud_send_code,
        cloud::cloud_verify,
        cloud::cloud_sign_out,
        cloud::cloud_list,
        cloud::cloud_put,
        cloud::cloud_delete,
        cloud::cloud_upload,
        cloud::cloud_attachment,
        cloud::cloud_remove_attachment,
        cloud::cloud_share_chart,
        cloud::cloud_shares,
        cloud::cloud_delete_share,
        cloud::cloud_ai_chats,
        cloud::cloud_notifications,
        cloud::cloud_put_notifications,
        cloud::cloud_delete_notifications,
        cloud::cloud_ai_chat,
        cloud::cloud_put_ai_chat,
        cloud::cloud_delete_ai_chat,
        cloud::cloud_backtest_run,
        cloud::cloud_put_backtest_run,
        cloud::cloud_delete_backtest_run,
        about::open_about_link,
        #[cfg(desktop)]
        updater::update_status,
        #[cfg(desktop)]
        updater::check_for_update,
        #[cfg(desktop)]
        updater::install_update,
        splash::app_ready,
        deep_link::take_deep_link,
        keychain_notice::keychain_notice,
        keychain_notice::dismiss_keychain_notice,
        keychain_notice::keychain_notice_cleared,
        #[cfg(desktop)]
        tray::update_tray,
        #[cfg(desktop)]
        tray::tray_open_main,
        #[cfg(desktop)]
        tray::tray_quit,
        #[cfg(desktop)]
        tray::resize_tray_panel,
        notify::notify,
        #[cfg(desktop)]
        chart_window::open_chart_window,
        #[cfg(desktop)]
        float::toggle_float,
        #[cfg(desktop)]
        notes_window::toggle_notes_window,
        #[cfg(desktop)]
        notes_window::show_notes_window,
        #[cfg(desktop)]
        notes_window::hide_notes_window,
        #[cfg(desktop)]
        float::show_float,
        #[cfg(desktop)]
        float::show_float_notice,
        #[cfg(desktop)]
        float::hide_float,
        #[cfg(desktop)]
        float::resize_float,
        #[cfg(desktop)]
        float::snap_float,
        #[cfg(desktop)]
        float::place_float,
        #[cfg(desktop)]
        float::set_float_protected,
        keychain::store_secret,
        keychain::has_secret,
        keychain::delete_secret,
        venues::markets,
        venues::order_book,
        venues::account,
        venues::fills,
        venues::closed_trades,
        share::save_share_image,
        share::save_report_image,
        share::open_share,
        note_links::open_note_link,
        venues::funding_payments,
        venues::order_history,
        venues::subscribe_order_book,
        venues::subscribe_trades,
        venues::subscribe_market_stats,
        venues::subscribe_candles,
        venues::subscribe_market_summaries,
        venues::subscribe_market_history,
        venues::subscribe_liquidations,
        venues::open_interest_history,
        venues::long_short_ratio,
        venues::funding_history,
        venues::candles,
        venues::trades_between,
        venues::market_icon,
        venues::subscribe_account,
        venues::place_order,
        venues::cancel_order,
        venues::amend_order,
        venues::set_position_protection,
        venues::trade_settings,
        venues::announcements,
        venues::event_odds,
        venues::set_leverage,
        venues::set_margin_mode,
        venues::unsubscribe,
        wallet::connect_wallet,
        wallet::wallet_status,
        wallet::disconnect_wallet,
        wallet::begin_agent_approval,
        wallet::finish_agent_approval,
        wallet::cancel_agent_approval,
        #[cfg(desktop)]
        browser_connect::start_browser_connect,
        #[cfg(desktop)]
        browser_connect::reopen_browser_connect,
        #[cfg(desktop)]
        browser_connect::cancel_browser_connect,
        bybit_key::connect_bybit_key,
        bybit_key::bybit_key_status,
        bybit_key::disconnect_bybit_key,
        binance_key::connect_binance_key,
        binance_key::binance_key_status,
        binance_key::disconnect_binance_key,
        blofin_key::connect_blofin_key,
        blofin_key::blofin_key_status,
        blofin_key::disconnect_blofin_key,
        live_trading::live_trading_accounts,
        live_trading::set_live_trading,
        live_trading::set_wallet_trading,
        live_trading::set_binance_trading,
        venues::set_binance_demo_data,
        venues::set_blofin_demo_data,
        trading_rules::trading_rules,
        trading_rules::set_trading_rules,
        trading_rules::delete_trading_rules,
        trading_rules::trading_rules_status,
        trading_rules::check_trading_rules,
        algos::start_algo,
        algos::algos,
        algos::algo_history,
        algos::pause_algo,
        algos::resume_algo,
        algos::stop_algo,
        algos::halt_algos,
        bots::bots,
        bots::bot_create,
        bots::bot_backtest,
        bots::bot_asked,
        bots::bot_limits,
        bots::set_bot_limits,
        bots::bot_start,
        bots::bot_go_live,
        bots::bot_pause,
        bots::bot_resume,
        bots::bot_stop,
        bots::bot_delete,
        backtest::backtest_run,
        backtest::backtest_optimize,
        dictation::dictation_start,
        dictation::dictation_stop,
        dictation::dictation_cancel,
        whisper::dictation_model,
        whisper::dictation_model_download,
        whisper::dictation_model_delete,
        daemon::daemon_state,
        daemon::sync_daemon_alerts,
        daemon::set_always_on,
        daemon::daemon_pair,
        daemon::daemon_pair_status,
        coin_info::coin_info,
        coin_info::coin_logo,
        coin_info::coin_markets,
        coin_info::crypto_overview,
        coin_info::coin_market_caps,
        okx_liquidations::okx_liquidation_markets,
        okx_liquidations::okx_liquidations,
        traders::traders_leaderboard,
        traders::trader_detail,
        traders::trader_rows,
        traders::set_trader_watch,
        traders::trader_snapshots,
        traders::traders_sweep,
        news_feeds::news_feed,
        news_feeds::open_news_article,
        econ_calendar::economic_calendar,
        fx_rates::fx_latest,
        fx_rates::fx_history,
        trade_archive::trade_day,
        fear_greed::fear_greed,
        exchange_notices::exchange_notices,
        news_wire::subscribe_news_wire,
        news_wire::set_news_key,
        news_wire::news_keys,
        news_wire::clear_news_key,
        news_wire::open_wire_link,
        ai_assistant::ai_ask,
        ai_assistant::set_ai_key,
        ai_assistant::ai_key_status,
        ai_assistant::clear_ai_key,
        ai_assistant::ai_models,
        ai_assistant::ai_account_access,
        ai_assistant::set_ai_account_access,
        ai_assistant::ai_gemini_paid,
        ai_assistant::set_ai_gemini_paid,
        ai_assistant::load_ai_chats,
        ai_assistant::forget_ai_chats,
        ai_assistant::open_ai_source,
        ai_assistant::find_ai_source,
        coin_info::open_coin_link,
        coin_info::set_coingecko_key,
        coin_info::has_coingecko_key,
        coin_info::clear_coingecko_key,
    ]
}
