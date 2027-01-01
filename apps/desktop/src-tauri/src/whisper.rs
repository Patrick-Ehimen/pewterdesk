//! Whisper, for dictation (`dictation.rs`) on a Mac: OpenAI's open speech
//! model run here by whisper.cpp, in place of Apple's recognizer when the
//! trader turns it on. It hears trading words far better, a couple of seconds
//! after the key is let go rather than as they're said. English only.
//!
//! The audio never leaves the machine and is never written down. The one
//! thing fetched is the model, once, when the trader asks: a read-only GET of
//! one fixed file (`MODEL_URL`, pinned to a commit of whisper.cpp's own
//! repository on Hugging Face), nothing sent with it, followed only to
//! Hugging Face's own file hosts, and kept only if its size and SHA-256 are
//! the ones written here.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::time::Duration;

use serde::Serialize;
use sha2::{Digest, Sha256};
use tauri::{AppHandle, Manager, State};

const MODEL_URL: &str = "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small.en-q5_1.bin";
const MODEL_FILE: &str = "ggml-small.en-q5_1.bin";
const MODEL_BYTES: u64 = 190_098_681;
const MODEL_SHA256: &str = "bfdff4894dcb76bbf647d56263ea2a96645423f1669176f4844a1bf8e478ad30";
/// Between two pieces of the download: a dead connection, not a slow one.
const READ_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_REDIRECTS: usize = 3;

/// Why the model isn't here, as the page words it.
#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum ModelError {
    Network,
    Disk,
    /// Not the file expected: thrown away.
    Mismatch,
    Cancelled,
    /// Already on its way.
    Busy,
}

#[derive(Default)]
pub struct WhisperState {
    downloading: AtomicBool,
    cancelled: AtomicBool,
    got: AtomicU64,
}

/// Where the model stands, for Settings.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelStatus {
    /// Whether this machine can use it at all (a Mac).
    available: bool,
    ready: bool,
    downloading: bool,
    got: u64,
    size: u64,
}

fn model_path(app: &AppHandle) -> Option<PathBuf> {
    Some(
        app.path()
            .app_data_dir()
            .ok()?
            .join("models")
            .join(MODEL_FILE),
    )
}

/// The model's file, if it's here and whole.
pub fn model(app: &AppHandle) -> Option<PathBuf> {
    let path = model_path(app)?;
    let whole = std::fs::metadata(&path).is_ok_and(|m| m.len() == MODEL_BYTES);
    whole.then_some(path)
}

/// Hugging Face serves its files from hosts of its own.
fn file_host(url: &reqwest::Url) -> bool {
    url.scheme() == "https"
        && url
            .host_str()
            .is_some_and(|h| h.ends_with(".hf.co") || h.ends_with(".huggingface.co"))
}

/// Writes the model to `part`, checked; the caller puts it in place.
async fn fetch(part: &Path, state: &WhisperState) -> Result<(), ModelError> {
    use std::io::Write;
    let http = reqwest::Client::builder()
        .connect_timeout(pewterdesk_net::CONNECT_TIMEOUT)
        .read_timeout(READ_TIMEOUT)
        .redirect(reqwest::redirect::Policy::custom(|to| {
            if to.previous().len() <= MAX_REDIRECTS && file_host(to.url()) {
                to.follow()
            } else {
                to.stop()
            }
        }))
        .build()
        .map_err(|_| ModelError::Network)?;
    let mut answer = http
        .get(MODEL_URL)
        .send()
        .await
        .map_err(|_| ModelError::Network)?;
    if answer.status() != reqwest::StatusCode::OK {
        return Err(ModelError::Network);
    }
    let mut file = std::fs::File::create(part).map_err(|_| ModelError::Disk)?;
    let mut hash = Sha256::new();
    let mut got = 0;
    while let Some(piece) = answer.chunk().await.map_err(|_| ModelError::Network)? {
        if state.cancelled.load(Ordering::Relaxed) {
            return Err(ModelError::Cancelled);
        }
        got += piece.len() as u64;
        if got > MODEL_BYTES {
            return Err(ModelError::Mismatch);
        }
        hash.update(&piece);
        file.write_all(&piece).map_err(|_| ModelError::Disk)?;
        state.got.store(got, Ordering::Relaxed);
    }
    if got != MODEL_BYTES || format!("{:x}", hash.finalize()) != MODEL_SHA256 {
        return Err(ModelError::Mismatch);
    }
    file.sync_all().map_err(|_| ModelError::Disk)
}

#[tauri::command]
pub fn dictation_model(app: AppHandle, state: State<'_, WhisperState>) -> ModelStatus {
    ModelStatus {
        available: cfg!(target_os = "macos"),
        ready: model(&app).is_some(),
        downloading: state.downloading.load(Ordering::Relaxed),
        got: state.got.load(Ordering::Relaxed),
        size: MODEL_BYTES,
    }
}

/// Fetches the model, answering once it's in place (`dictation_model` says how far it is).
#[tauri::command]
pub async fn dictation_model_download(
    app: AppHandle,
    state: State<'_, WhisperState>,
) -> Result<(), ModelError> {
    if model(&app).is_some() {
        return Ok(());
    }
    let path = model_path(&app).ok_or(ModelError::Disk)?;
    if state.downloading.swap(true, Ordering::SeqCst) {
        return Err(ModelError::Busy);
    }
    state.cancelled.store(false, Ordering::Relaxed);
    state.got.store(0, Ordering::Relaxed);
    let part = path.with_extension("part");
    let result = async {
        std::fs::create_dir_all(path.parent().unwrap_or(&path)).map_err(|_| ModelError::Disk)?;
        fetch(&part, &state).await?;
        std::fs::rename(&part, &path).map_err(|_| ModelError::Disk)
    }
    .await;
    if result.is_err() {
        let _ = std::fs::remove_file(&part);
    }
    state.downloading.store(false, Ordering::SeqCst);
    result
}

/// Stops a download, and deletes the model if it's here.
#[tauri::command]
pub fn dictation_model_delete(
    app: AppHandle,
    state: State<'_, WhisperState>,
) -> Result<(), ModelError> {
    state.cancelled.store(true, Ordering::Relaxed);
    match model_path(&app).map(std::fs::remove_file) {
        Some(Err(e)) if e.kind() != std::io::ErrorKind::NotFound => Err(ModelError::Disk),
        _ => Ok(()),
    }
}

#[cfg(target_os = "macos")]
pub use hear::{load, transcribe};

#[cfg(target_os = "macos")]
mod hear {
    use std::path::Path;
    use std::sync::Mutex;
    use whisper_rs::{
        FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters, WhisperError,
    };

    /// What Whisper takes: mono, 16,000 samples a second.
    const RATE: usize = 16_000;
    /// How the prompt opens, to know it if Whisper says it back.
    const PROMPT: &str = "Trading notes:";
    /// 30 ms of it: one reading of how loud it is.
    const FRAME: usize = RATE * 30 / 1_000;
    /// A room is never taken as quieter than this (RMS), so the faintest
    /// rustle in a silent one isn't a voice.
    const QUIET: f32 = 0.0013;

    fn gcd(a: usize, b: usize) -> usize {
        if b == 0 {
            a
        } else {
            gcd(b, a % b)
        }
    }

    /// `samples` at `rate`, brought to Whisper's (a windowed sinc, so nothing
    /// above its range folds back into the voice).
    pub(super) fn resample(samples: &[f32], rate: usize) -> Vec<f32> {
        if rate == RATE || rate == 0 {
            return samples.to_vec();
        }
        let g = gcd(rate, RATE);
        let (up, down) = (RATE / g, rate / g);
        let cut = (up as f32 / down as f32).min(1.0) * 0.95;
        let half = (16.0 / cut).ceil() as isize;
        let pi = std::f32::consts::PI;
        // One set of weights for each place an output can fall between two samples.
        let weights: Vec<Vec<f32>> = (0..up)
            .map(|phase| {
                let row: Vec<f32> = (1 - half..=half)
                    .map(|j| {
                        let x = j as f32 - phase as f32 / up as f32;
                        let sinc = if x == 0.0 {
                            1.0
                        } else {
                            (pi * x * cut).sin() / (pi * x * cut)
                        };
                        sinc * (0.5 + 0.5 * (pi * x / (half + 1) as f32).cos())
                    })
                    .collect();
                let sum: f32 = row.iter().sum();
                row.into_iter().map(|w| w / sum).collect()
            })
            .collect();
        (0..samples.len() * up / down)
            .map(|n| {
                let (at, phase) = (n * down / up, n * down % up);
                weights[phase]
                    .iter()
                    .enumerate()
                    .filter_map(|(k, w)| {
                        let i = (at + k).checked_add_signed(1 - half)?;
                        Some(samples.get(i)? * w)
                    })
                    .sum()
            })
            .collect()
    }

    /// Whether anyone spoke: some of it stands well above its own background
    /// for a tenth of a second. A fan, a hum or a key's click never does, and
    /// given only those Whisper makes a sentence up, sure of every word.
    pub(super) fn spoke(samples: &[f32]) -> bool {
        let levels: Vec<f32> = samples
            .as_chunks::<FRAME>()
            .0
            .iter()
            .map(|part| (part.iter().map(|s| s * s).sum::<f32>() / part.len() as f32).sqrt())
            .collect();
        let mut sorted = levels.clone();
        sorted.sort_by(f32::total_cmp);
        let Some(room) = sorted.get(sorted.len() / 10) else {
            return false;
        };
        let voice = room.max(QUIET) * 2.5;
        levels
            .windows(4)
            .any(|four| four.iter().all(|level| *level > voice))
    }

    /// The model, ready to hear with: a third of a second, done while the trader speaks.
    pub fn load(path: &Path) -> Result<WhisperContext, WhisperError> {
        // whisper.cpp's own notes go nowhere, not to the terminal.
        whisper_rs::install_logging_hooks();
        let mut with = WhisperContextParameters::default();
        with.use_gpu(false);
        WhisperContext::new_with_params(path, with)
    }

    /// What was said in `samples` (mono, at `rate`), `words` listened for;
    /// nothing if nobody spoke. One at a time, in the order asked.
    pub fn transcribe(
        model: &WhisperContext,
        samples: &[f32],
        rate: usize,
        words: &[String],
    ) -> Result<String, WhisperError> {
        static ONE: Mutex<()> = Mutex::new(());
        let _one = ONE.lock();
        let heard = resample(samples, rate);
        if !spoke(&heard) {
            return Ok(String::new());
        }
        let mut how = FullParams::new(SamplingStrategy::BeamSearch {
            beam_size: 5,
            patience: -1.0,
        });
        how.set_language(Some("en"));
        let cores = std::thread::available_parallelism().map_or(4, |n| n.get());
        how.set_n_threads((cores / 2).clamp(2, 8) as i32);
        how.set_print_progress(false);
        how.set_print_realtime(false);
        how.set_print_special(false);
        how.set_print_timestamps(false);
        how.set_no_timestamps(true);
        how.set_suppress_nst(true);
        how.set_initial_prompt(&format!("{PROMPT} {}.", words.join(", ")));
        // It looks at half a minute whatever it's given; only as much as was
        // said takes half the time. 1,500 steps are 30 seconds; given under
        // some ten, it mishears a word or two said alone, or repeats them.
        let steps = heard.len() * 1_500 / (30 * RATE) + 128;
        how.set_audio_ctx(steps.clamp(512, 1_500) as i32);
        let mut state = model.create_state()?;
        state.full(how, &heard)?;
        let mut text = String::new();
        for part in state.as_iter() {
            let said = part.to_str_lossy()?;
            // "[BLANK_AUDIO]", "(wind blowing)": what it says of a noise.
            let noise = said.trim().starts_with(['[', '(']) && said.trim().ends_with([']', ')']);
            if !noise {
                text.push_str(&said);
            }
        }
        let text = text.trim();
        Ok(if text.starts_with(PROMPT) { "" } else { text }.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn follows_only_to_its_file_hosts() {
        let ok = |u: &str| file_host(&reqwest::Url::parse(u).unwrap());
        assert!(ok("https://us.aws.cdn.hf.co/xet-bridge-us/a"));
        assert!(!ok("http://us.aws.cdn.hf.co/a"));
        assert!(!ok("https://evilhf.co/a"));
        assert!(!ok("https://hf.co.evil.com/a"));
    }

    /// The real file, all 190 MB of it, checked as the app checks it.
    #[tokio::test]
    #[ignore = "downloads the model"]
    async fn downloads_the_model() {
        let part = std::env::temp_dir().join("pewterdesk-whisper-test.part");
        let state = WhisperState::default();
        let got = fetch(&part, &state).await;
        let size = std::fs::metadata(&part).map(|m| m.len());
        let _ = std::fs::remove_file(&part);
        assert_eq!(got, Ok(()));
        assert_eq!(size.unwrap(), MODEL_BYTES);
        // Cancelled: stops at once, and says so.
        state.cancelled.store(true, Ordering::Relaxed);
        let got = fetch(&part, &state).await;
        let _ = std::fs::remove_file(&part);
        assert_eq!(got, Err(ModelError::Cancelled));
    }

    #[cfg(target_os = "macos")]
    mod mac {
        use super::super::hear::{load, resample, spoke, transcribe};

        fn tone(hz: f32, rate: usize) -> Vec<f32> {
            (0..rate)
                .map(|i| (i as f32 / rate as f32 * hz * std::f32::consts::TAU).sin() * 0.5)
                .collect()
        }

        #[test]
        fn resamples_a_voice_and_drops_what_is_above_it() {
            for rate in [44_100, 48_000] {
                let heard = resample(&tone(440.0, rate), rate);
                assert_eq!(heard.len(), 16_000);
                let want = tone(440.0, 16_000);
                let off = (200..15_800)
                    .map(|i| (heard[i] - want[i]).abs())
                    .fold(0.0, f32::max);
                assert!(off < 0.01, "{rate}: {off}");
                // 12 kHz would fold back to 4 kHz.
                let high = resample(&tone(12_000.0, rate), rate);
                assert!(high[200..15_800].iter().all(|s| s.abs() < 0.005), "{rate}");
            }
        }

        /// `seconds` of a hiss this loud, as a fan or a bad microphone makes.
        fn hiss(seconds: usize, rate: usize, loud: f32) -> Vec<f32> {
            let mut seed = 1_u32;
            (0..seconds * rate)
                .map(|_| {
                    seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                    (seed as f32 / u32::MAX as f32 - 0.5) * loud
                })
                .collect()
        }

        #[test]
        fn knows_a_voice_from_a_room() {
            assert!(!spoke(&[]));
            assert!(!spoke(&[0.0; 16_000]));
            for loud in [0.01, 0.05, 0.3] {
                let mut room = hiss(3, 16_000, loud);
                assert!(!spoke(&room), "hiss {loud}");
                for at in (0..room.len()).step_by(3_000) {
                    room[at..at + 150].iter_mut().for_each(|s| *s *= 20.0);
                }
                assert!(!spoke(&room), "clicks {loud}");
            }
            assert!(!spoke(&tone(120.0, 16_000)));
            // A fifth of a second of a voice over a fan.
            let mut said = hiss(1, 16_000, 0.03);
            for (s, voice) in said[8_000..11_200].iter_mut().zip(tone(200.0, 16_000)) {
                *s += voice * 0.2;
            }
            assert!(spoke(&said));
        }

        /// The whole way from a 48 kHz recording, with the real model:
        /// `WHISPER_MODEL=<file> cargo test whisper -- --ignored --nocapture`.
        #[test]
        #[ignore = "needs the model"]
        fn hears_a_recording() {
            let model = load(std::env::var("WHISPER_MODEL").unwrap().as_ref()).unwrap();
            let words: Vec<String> = crate::dictation::VOCABULARY
                .iter()
                .map(|w| w.to_string())
                .collect();
            let file = std::env::temp_dir().join("pewterdesk-whisper-test.wav");
            let made = std::process::Command::new("say")
                .args(["--data-format=LEF32@48000", "-o"])
                .arg(&file)
                .arg("The perps on Bybit are lagging and the CVD is falling.")
                .status()
                .unwrap();
            assert!(made.success());
            let bytes = std::fs::read(&file).unwrap();
            let _ = std::fs::remove_file(&file);
            let at = bytes.windows(4).position(|w| w == b"data").unwrap() + 8;
            let samples: Vec<f32> = bytes[at..]
                .as_chunks::<4>()
                .0
                .iter()
                .map(|b| f32::from_le_bytes(*b))
                .collect();
            let t = std::time::Instant::now();
            let text = transcribe(&model, &samples, 48_000, &words).unwrap();
            println!("{text} ({:?})", t.elapsed());
            assert!(
                text.contains("perps on Bybit") && text.contains("CVD"),
                "{text}"
            );

            // Nobody speaking: no words made up, in silence or a noisy room.
            for level in [0.0, 0.01, 0.05, 0.3] {
                let room = hiss(3, 48_000, level);
                let text = transcribe(&model, &room, 48_000, &words).unwrap();
                println!("room {level}: {text:?}");
                assert_eq!(text, "", "{level}");
            }
        }
    }
}
