//! Limits across every bot (`AllBotsLimits`), kept in `bot-limits.json` in
//! the config folder, which the app's engine and the daemon's share (the
//! file read again whenever the other has changed it). Checked after every
//! bot's update, for the paper bots together and the live ones together:
//! past the day's loss every bot of that kind stops; past the exposure the
//! bot that went over stops. Each is stopped as by its own limit, closing
//! its position if it's set to.
//!
//! Security-relevant (docs/bots/safety.md): this only ever stops bots.

use std::path::PathBuf;
use std::sync::Mutex;

use pewterdesk_strategy::bot::AllBotsLimits;

use crate::kept::{Change, Kept};

pub const FILE: &str = "bot-limits.json";

pub struct Fleet {
    limits: Mutex<AllBotsLimits>,
    file: Kept,
}

fn parse(bytes: Option<&[u8]>) -> AllBotsLimits {
    bytes
        .and_then(|b| serde_json::from_slice::<AllBotsLimits>(b).ok())
        .and_then(|l| l.checked().ok())
        .unwrap_or_default()
}

impl Fleet {
    pub fn load(path: Option<PathBuf>) -> Self {
        let file = Kept::new(path);
        let limits = parse(file.read().as_deref());
        Self {
            limits: Mutex::new(limits),
            file,
        }
    }

    /// The limits as they are now: read again if the other engine changed them.
    pub fn current(&self) -> AllBotsLimits {
        let mut limits = self.limits.lock().unwrap();
        match self.file.changed() {
            Change::Same => {}
            Change::Written(bytes) => {
                *limits = parse(Some(&bytes));
                self.file.taken();
            }
            Change::Gone => {
                *limits = AllBotsLimits::default();
                self.file.taken();
            }
        }
        limits.clone()
    }

    /// Sets them, and keeps them. Refused unless each is above zero.
    pub fn set(&self, limits: AllBotsLimits) -> Result<AllBotsLimits, String> {
        let limits = limits.checked()?;
        let bytes = serde_json::to_vec_pretty(&limits).map_err(|e| e.to_string())?;
        if !self.file.write(&bytes) {
            return Err("couldn't keep the limits".into());
        }
        *self.limits.lock().unwrap() = limits.clone();
        Ok(limits)
    }
}

/// What the bots of one kind come to together: the day's P&L and the
/// notional they hold.
pub fn totals<'a>(
    views: impl Iterator<Item = &'a pewterdesk_strategy::bot::BotView>,
) -> (f64, f64) {
    views.fold((0.0, 0.0), |(pnl, held), v| {
        (pnl + v.pnl_today, held + v.position.abs() * v.entry)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limits_are_kept_and_read_back_and_bad_ones_refused() {
        let dir = std::env::temp_dir().join(format!("pd-fleet-{}", std::process::id()));
        let path = dir.join(FILE);
        let _ = std::fs::remove_file(&path);
        let fleet = Fleet::load(Some(path.clone()));
        assert_eq!(fleet.current(), AllBotsLimits::default());
        let set = AllBotsLimits {
            daily_loss: Some(500.0),
            exposure: None,
        };
        fleet.set(set.clone()).unwrap();
        assert_eq!(Fleet::load(Some(path.clone())).current(), set);
        assert!(fleet
            .set(AllBotsLimits {
                daily_loss: Some(-1.0),
                exposure: None
            })
            .is_err());
        assert!(fleet
            .set(AllBotsLimits {
                daily_loss: Some(f64::NAN),
                exposure: None
            })
            .is_err());
        let _ = std::fs::remove_dir_all(dir);
    }
}
