//! Opening a link the trader wrote in a note. The URL is the trader's own
//! text (their note, from this machine or their own cloud rows), so it is
//! checked here before anything is opened: http or https only, a plain host,
//! and no character a shell gives a meaning to (`coin_info::safe_url`, as
//! every other link the app opens). Nothing is fetched; the system browser
//! opens it.

use crate::about::open_url;
use crate::coin_info::safe_url;

/// Opens `url` from a note in the system browser, if it passes `safe_url`.
#[tauri::command]
pub fn open_note_link(url: String) -> Result<(), String> {
    let url = safe_url(&url).ok_or_else(|| "this link can't be opened from a note".to_owned())?;
    open_url(&url)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_anything_but_plain_web_links() {
        for bad in [
            "javascript:alert(1)",
            "file:///etc/passwd",
            "https://a.com/x&calc.exe",
            "https://a.com/\"x",
            "ftp://a.com",
            "https://",
            "https://localhost",
        ] {
            assert!(safe_url(bad).is_none(), "{bad}");
        }
        assert!(safe_url("https://www.youtube.com/@MUROCRYPTO/videos").is_some());
    }
}
