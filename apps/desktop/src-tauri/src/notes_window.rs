//! The floating notes window: the notes panel in a window of its own (the
//! same frontend, at `#notes`) that stays over other apps, on every Space,
//! over full-screen apps too, so notes can be read and written wherever the
//! trader is. It can be moved and resized, and takes the keyboard when shown.
//!
//! It reaches no trading command and holds no key: the page there renders
//! the notes panel only, and its commands here only show and hide it. Its
//! notes are this machine's and (signed in) PewterDesk Cloud's, as in the
//! main window.

use tauri::{
    AppHandle, Manager, PhysicalPosition, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

/// The window's label; the frontend renders the notes when loaded at `#notes`.
pub const NOTES_LABEL: &str = "notes";
const START_WIDTH: f64 = 440.0;
const START_HEIGHT: f64 = 600.0;
const MIN_WIDTH: f64 = 300.0;
const MIN_HEIGHT: f64 = 320.0;
/// Room kept between the window and the screen's edge when it first opens.
const EDGE_GAP: f64 = 16.0;

fn notes<R: Runtime>(app: &AppHandle<R>) -> Option<WebviewWindow<R>> {
    app.get_webview_window(NOTES_LABEL)
}

pub fn install(app: &tauri::App) -> tauri::Result<()> {
    let name = app.handle().package_info().name.clone();
    let window =
        WebviewWindowBuilder::new(app, NOTES_LABEL, WebviewUrl::App("index.html#notes".into()))
            .title(format!("{name} notes"))
            .inner_size(START_WIDTH, START_HEIGHT)
            .min_inner_size(MIN_WIDTH, MIN_HEIGHT)
            .resizable(true)
            .decorations(false)
            // See-through, so the page's rounded card shapes the window.
            .transparent(true)
            .shadow(true)
            .always_on_top(true)
            .skip_taskbar(true)
            .visible(false)
            .focused(false)
            .visible_on_all_workspaces(true)
            // The first click on it acts, rather than only bringing it forward.
            .accept_first_mouse(true)
            .build()?;
    #[cfg(target_os = "macos")]
    crate::tray::float_over_everything(&window);
    #[cfg(not(target_os = "macos"))]
    let _ = window;
    Ok(())
}

/// Puts it on screen where the user is (on macOS over a full-screen app too,
/// without bringing the app forward) and gives it the keyboard, to type in.
fn show<R: Runtime>(app: &AppHandle<R>) {
    let Some(window) = notes(app) else {
        return;
    };
    // Never shown yet (it starts at the origin): the top-right corner.
    if window.outer_position().is_ok_and(|p| p.x == 0 && p.y == 0) {
        if let (Ok(Some(monitor)), Ok(size)) = (window.current_monitor(), window.outer_size()) {
            let work = monitor.work_area();
            let gap = (EDGE_GAP * monitor.scale_factor()).round() as i32;
            let x = work.position.x + work.size.width as i32 - size.width as i32 - gap;
            let _ = window.set_position(PhysicalPosition::new(x, work.position.y + gap));
        }
    }
    #[cfg(target_os = "macos")]
    if crate::tray::show_in_place(&window, true) {
        return;
    }
    let _ = window.show();
    let _ = window.set_focus();
}

/// Shows the notes window, or hides it if it's showing: from the global
/// shortcut, the Window menu and the main window's notes panel.
pub fn toggle<R: Runtime>(app: &AppHandle<R>) {
    match notes(app) {
        Some(window) if window.is_visible().unwrap_or(false) => {
            let _ = window.hide();
        }
        Some(_) => show(app),
        None => {}
    }
}

#[tauri::command]
pub fn toggle_notes_window(app: AppHandle) {
    toggle(&app);
}

#[tauri::command]
pub fn show_notes_window(app: AppHandle) {
    show(&app);
}

#[tauri::command]
pub fn hide_notes_window(app: AppHandle) {
    if let Some(window) = notes(&app) {
        let _ = window.hide();
    }
}
