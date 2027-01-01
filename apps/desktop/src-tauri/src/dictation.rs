//! Dictation: hold the hotkey, speak, and let go; the words are typed where
//! the cursor is in the app (`hooks/useDictation.ts` decides where).
//!
//! macOS only: the microphone through `AVAudioEngine`, recognized by Apple's
//! Speech framework **on the device** (`requiresOnDeviceRecognition`), so
//! the audio never leaves the machine; a Mac or language that can't do it
//! on the device is refused rather than sent to Apple's servers. Nothing
//! recorded is kept: each buffer goes straight to the recognizer and is
//! dropped. With Whisper turned on (`whisper.rs`), the sound is held in memory
//! until the key is let go, heard on this machine, and dropped; no words show
//! until then. What comes back reaches the page only as bounded text, in
//! `dictation` events. It types nothing itself and reaches no command.

use serde::Serialize;

/// Why dictation can't start, as the page shows it.
#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DictationError {
    /// Not a Mac.
    #[cfg_attr(target_os = "macos", allow(dead_code))]
    Unsupported,
    /// Speech recognition is off for the app in System Settings.
    SpeechDenied,
    /// The microphone couldn't be opened (or is off for the app).
    Microphone { detail: String },
    /// No recognizer for this Mac's language, or it isn't ready.
    Unavailable,
    /// This Mac or language can't recognize speech on the device.
    NotOnDevice,
    /// Whisper is on, but its model isn't here.
    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    NoModel,
}

/// What the recognizer heard so far, or in the end.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Heard {
    /// Which `dictation_start` this belongs to, so a late answer is ignored.
    pub session: u64,
    pub text: String,
    /// The last of this session: type it in.
    pub done: bool,
    /// A recognizer failure in words, with `done`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    /// With `done`: the microphone sent nothing but exact zeros, which is
    /// what macOS gives an app it won't let hear (a real room always has
    /// some noise), so the page can say so instead of "no speech".
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub silent: bool,
}

/// The most a dictation brings back: anything past it is dropped.
const MAX_TEXT: usize = 5_000;

fn bounded(text: &str) -> String {
    text.chars().take(MAX_TEXT).collect()
}

/// What a trader says that the recognizer hears as something else ("hyper
/// liquid", "CBD" for CVD): it's told to expect these. Kept short, to names
/// and setups: measured on spoken test sentences, a list of 75 with everyday
/// trading words in it did worse, putting its phrases where nobody said them.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub(crate) const VOCABULARY: &[&str] = &[
    "Hyperliquid",
    "Aster",
    "Bybit",
    "Binance",
    "BloFin",
    "PewterDesk",
    "Solana",
    "BTC",
    "ETH",
    "SOL",
    "HYPE",
    "USDC",
    "USDT",
    "perps",
    "perp",
    "VWAP",
    "EMA",
    "RSI",
    "MACD",
    "CVD",
    "ATR",
    "FOMC",
    "CPI",
    "fair value gap",
    "liquidity sweep",
    "bearish divergence",
    "bullish divergence",
    "swept the lows",
    "swept the highs",
    "retest",
    "scalp",
    "invalidation",
];

/// The most of the trader's own markets added to it.
const MAX_WORDS: usize = 12;

/// The page's words that could be a coin's ticker; the rest are dropped.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn tickers(words: Vec<String>) -> Vec<String> {
    words
        .into_iter()
        .filter(|w| {
            (2..=15).contains(&w.len())
                && w.chars().all(|c| c.is_ascii_alphanumeric())
                && !VOCABULARY.contains(&w.as_str())
        })
        .take(MAX_WORDS)
        .collect()
}

/// Everything said while the key is held. On the device the recognizer ends
/// an utterance at a pause and starts its text again from nothing, so what
/// came before the pause is kept here.
#[derive(Default)]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
struct Spoken {
    /// The utterances that ended.
    before: String,
    /// The one being heard.
    now: String,
    /// `now` ended at a pause: the next text is a new one, or carries on with it.
    ended: bool,
}

/// A text's words, for telling whether two are the same speech.
fn words_of(text: &str) -> Vec<String> {
    text.split_whitespace()
        .map(|w| {
            w.chars()
                .filter(|c| c.is_alphanumeric())
                .flat_map(char::to_lowercase)
                .collect()
        })
        .collect()
}

/// Whether `text` begins as `said` does (its first three words, or all it has).
fn begins_like(text: &str, said: &str) -> bool {
    let (text, said) = (words_of(text), words_of(said));
    let n = said.len().min(3);
    n > 0 && text.len() >= said.len() && text[..n] == said[..n]
}

#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
impl Spoken {
    /// Takes what the recognizer says now; `ends`: this utterance is over.
    fn hear(&mut self, text: &str, ends: bool) {
        // The last answer can come with nothing in it: what was heard stands.
        if text.trim().is_empty() {
            self.ended |= ends;
            return;
        }
        if begins_like(text, &self.before) {
            // It has the whole of it again, not just the last utterance.
            self.before.clear();
        } else {
            // Started over, said or not: a text being heard is corrected, never halved.
            let had = words_of(&self.now).len();
            let halved = had >= 4 && words_of(text).len() * 2 <= had;
            if (self.ended || halved) && !begins_like(text, &self.now) {
                self.before = self.all();
            }
        }
        self.now = text.trim().to_string();
        self.ended = ends;
    }

    fn all(&self) -> String {
        match (self.before.as_str(), self.now.as_str()) {
            ("", now) => now.to_string(),
            (before, "") => before.to_string(),
            (before, now) => format!("{before} {now}"),
        }
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use super::{bounded, tickers, DictationError, Heard, Spoken, VOCABULARY};
    use crate::whisper;
    use block2::RcBlock;
    use objc2::rc::Retained;
    use objc2::AnyThread;
    use objc2_avf_audio::{AVAudioEngine, AVAudioPCMBuffer, AVAudioTime};
    use objc2_foundation::{NSArray, NSError, NSLocale, NSString};
    use objc2_speech::{
        SFSpeechAudioBufferRecognitionRequest, SFSpeechRecognitionResult, SFSpeechRecognitionTask,
        SFSpeechRecognitionTaskHint, SFSpeechRecognizer, SFSpeechRecognizerAuthorizationStatus,
    };
    use std::ptr::NonNull;
    use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
    use std::sync::{Arc, Mutex};
    use std::time::Duration;
    use tauri::{AppHandle, Emitter};
    use whisper_rs::{WhisperContext, WhisperError};

    /// One dictation in progress: the microphone, and who hears it.
    struct Session {
        id: u64,
        engine: Retained<AVAudioEngine>,
        ear: Ear,
    }

    enum Ear {
        /// Apple's recognizer: the request the microphone feeds, and its task.
        Apple {
            request: Retained<SFSpeechAudioBufferRecognitionRequest>,
            task: Retained<SFSpeechRecognitionTask>,
            _recognizer: Retained<SFSpeechRecognizer>,
        },
        Whisper(Recording),
    }

    /// What Whisper will hear once the key is let go.
    struct Recording {
        app: AppHandle,
        /// Mono, at `rate`. Only ever in memory.
        samples: Arc<Mutex<Vec<f32>>>,
        rate: usize,
        words: Vec<String>,
        sound: Arc<AtomicBool>,
        /// The model, loading while the trader speaks.
        model: std::thread::JoinHandle<Result<WhisperContext, WhisperError>>,
    }

    /// The longest recording kept, in seconds: what's said past it isn't heard.
    const MAX_SECONDS: usize = 600;

    // The objects are only touched under the lock, and AVAudioEngine and the
    // Speech framework may be driven from any thread.
    unsafe impl Send for Session {}

    /// How long it goes on listening once the key is let go: people let go on
    /// their last word, and the microphone is a moment behind them.
    const TAIL: Duration = Duration::from_millis(350);

    static SESSION: Mutex<Option<Session>> = Mutex::new(None);
    static NEXT: AtomicU64 = AtomicU64::new(1);

    /// Asks once for speech recognition (macOS shows its own dialog); the
    /// answer after that is remembered by macOS.
    async fn authorized() -> bool {
        match unsafe { SFSpeechRecognizer::authorizationStatus() } {
            SFSpeechRecognizerAuthorizationStatus::Authorized => return true,
            SFSpeechRecognizerAuthorizationStatus::NotDetermined => {}
            _ => return false,
        }
        let (tx, rx) = tokio::sync::oneshot::channel();
        {
            // The block is dropped before the wait: it isn't Send.
            let tx = Mutex::new(Some(tx));
            let handler = RcBlock::new(move |status: SFSpeechRecognizerAuthorizationStatus| {
                if let Some(tx) = tx.lock().ok().and_then(|mut t| t.take()) {
                    let _ = tx.send(status == SFSpeechRecognizerAuthorizationStatus::Authorized);
                }
            });
            unsafe { SFSpeechRecognizer::requestAuthorization(&handler) };
        }
        rx.await.unwrap_or(false)
    }

    /// Whether a buffer holds anything but exact zeros (first channel; a
    /// format without float samples counts as sound, to stay out of the way).
    unsafe fn has_sound(buffer: &AVAudioPCMBuffer) -> bool {
        let channels = buffer.floatChannelData();
        if channels.is_null() {
            return true;
        }
        let first = *channels;
        let frames = buffer.frameLength() as usize;
        let stride = buffer.stride().max(1);
        (0..frames).any(|i| *first.as_ptr().add(i * stride) != 0.0)
    }

    /// Adds a buffer to a recording, its channels as one.
    unsafe fn record(buffer: &AVAudioPCMBuffer, samples: &mut Vec<f32>, most: usize) {
        let channels = buffer.floatChannelData();
        let count = buffer.format().channelCount() as usize;
        if channels.is_null() || count == 0 {
            return;
        }
        let stride = buffer.stride().max(1);
        let frames = (buffer.frameLength() as usize).min(most.saturating_sub(samples.len()));
        samples.extend((0..frames).map(|i| {
            let all: f32 = (0..count)
                .map(|c| *(*channels.add(c)).as_ptr().add(i * stride))
                .sum();
            all / count as f32
        }));
    }

    /// Opens the microphone: every buffer goes to `hear`, and `sound` is set
    /// once any isn't exact zeros (see `Heard::silent`).
    fn listen(
        engine: &AVAudioEngine,
        sound: &Arc<AtomicBool>,
        hear: impl Fn(&AVAudioPCMBuffer) + 'static,
    ) -> Result<(), DictationError> {
        let input = unsafe { engine.inputNode() };
        let format = unsafe { input.outputFormatForBus(0) };
        let sound = sound.clone();
        let tap = RcBlock::new(
            move |buffer: NonNull<AVAudioPCMBuffer>, _: NonNull<AVAudioTime>| {
                let buffer = unsafe { buffer.as_ref() };
                if !sound.load(Ordering::Relaxed) && unsafe { has_sound(buffer) } {
                    sound.store(true, Ordering::Relaxed);
                }
                hear(buffer);
            },
        );
        unsafe {
            input.installTapOnBus_bufferSize_format_block(
                0,
                1024,
                Some(&format),
                RcBlock::as_ptr(&tap),
            );
            engine.prepare();
        }
        unsafe { engine.startAndReturnError() }.map_err(|e| {
            unsafe { input.removeTapOnBus(0) };
            DictationError::Microphone {
                detail: e.localizedDescription().to_string(),
            }
        })
    }

    /// Stops the microphone and lets the recognizer finish what it heard.
    fn end(session: &Session) {
        unsafe {
            session.engine.stop();
            session.engine.inputNode().removeTapOnBus(0);
            if let Ear::Apple { request, .. } = &session.ear {
                request.endAudio();
            }
        }
    }

    fn keep(session: Session) {
        if let Ok(mut s) = SESSION.lock() {
            *s = Some(session);
        }
    }

    pub async fn start(
        app: AppHandle,
        words: Vec<String>,
        whisper: bool,
    ) -> Result<u64, DictationError> {
        if whisper {
            return record_for_whisper(app, words);
        }
        if !authorized().await {
            return Err(DictationError::SpeechDenied);
        }
        // Whatever was still running goes first.
        cancel();
        let session_id = NEXT.fetch_add(1, Ordering::Relaxed);

        let recognizer = unsafe {
            SFSpeechRecognizer::initWithLocale(
                SFSpeechRecognizer::alloc(),
                &NSLocale::autoupdatingCurrentLocale(),
            )
        }
        .ok_or(DictationError::Unavailable)?;
        if !unsafe { recognizer.isAvailable() } {
            return Err(DictationError::Unavailable);
        }
        if !unsafe { recognizer.supportsOnDeviceRecognition() } {
            return Err(DictationError::NotOnDevice);
        }

        let request = unsafe { SFSpeechAudioBufferRecognitionRequest::new() };
        unsafe {
            request.setShouldReportPartialResults(true);
            request.setRequiresOnDeviceRecognition(true);
            request.setAddsPunctuation(true);
            request.setTaskHint(SFSpeechRecognitionTaskHint::Dictation);
            let expected: Vec<_> = VOCABULARY
                .iter()
                .map(|w| NSString::from_str(w))
                .chain(tickers(words).iter().map(|w| NSString::from_str(w)))
                .collect();
            request.setContextualStrings(&NSArray::from_retained_slice(&expected));
        }

        // The microphone: every buffer straight into the request.
        let engine = unsafe { AVAudioEngine::new() };
        let sound = Arc::new(AtomicBool::new(false));
        let feed = request.clone();
        listen(&engine, &sound, move |buffer| unsafe {
            feed.appendAudioPCMBuffer(buffer)
        })?;

        // What it hears, as it hears it; the last answer with `done`.
        let spoken = Mutex::new(Spoken::default());
        let handler = RcBlock::new(
            move |result: *mut SFSpeechRecognitionResult, error: *mut NSError| {
                let result = unsafe { result.as_ref() };
                let finished = result.is_some_and(|r| unsafe { r.isFinal() });
                let text = spoken
                    .lock()
                    .map(|mut spoken| {
                        if let Some(r) = result {
                            let text =
                                unsafe { r.bestTranscription().formattedString() }.to_string();
                            // Comes with the last text of an utterance only.
                            let ends = unsafe { r.speechRecognitionMetadata() }.is_some();
                            spoken.hear(&text, ends);
                        }
                        bounded(&spoken.all())
                    })
                    .unwrap_or_default();
                let failed =
                    unsafe { error.as_ref() }.map(|e| e.localizedDescription().to_string());
                let done = finished || failed.is_some();
                let _ = app.emit(
                    "dictation",
                    Heard {
                        session: session_id,
                        text,
                        done,
                        // An error with words already heard still types them in.
                        error: if finished { None } else { failed },
                        silent: done && !sound.load(Ordering::Relaxed),
                    },
                );
                if done {
                    // This session is over (the microphone was stopped by `stop`);
                    // a newer one in its place is left alone. Never waits on the lock.
                    if let Ok(mut s) = SESSION.try_lock() {
                        if s.as_ref().is_some_and(|s| s.id == session_id) {
                            if let Some(s) = s.take() {
                                end(&s);
                            }
                        }
                    }
                }
            },
        );
        let task =
            unsafe { recognizer.recognitionTaskWithRequest_resultHandler(&request, &handler) };

        keep(Session {
            id: session_id,
            engine,
            ear: Ear::Apple {
                request,
                task,
                _recognizer: recognizer,
            },
        });
        Ok(session_id)
    }

    /// Starts a recording for Whisper to hear at the end.
    fn record_for_whisper(app: AppHandle, words: Vec<String>) -> Result<u64, DictationError> {
        let path = whisper::model(&app).ok_or(DictationError::NoModel)?;
        cancel();
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let engine = unsafe { AVAudioEngine::new() };
        let rate = unsafe { engine.inputNode().outputFormatForBus(0).sampleRate() } as usize;
        let sound = Arc::new(AtomicBool::new(false));
        let samples = Arc::new(Mutex::new(Vec::new()));
        let into = samples.clone();
        listen(&engine, &sound, move |buffer| {
            if let Ok(mut samples) = into.lock() {
                unsafe { record(buffer, &mut samples, rate * MAX_SECONDS) };
            }
        })?;
        let words = VOCABULARY
            .iter()
            .map(|w| w.to_string())
            .chain(tickers(words))
            .collect();
        keep(Session {
            id,
            engine,
            ear: Ear::Whisper(Recording {
                app,
                samples,
                rate,
                words,
                sound,
                model: std::thread::spawn(move || whisper::load(&path)),
            }),
        });
        Ok(id)
    }

    /// Hears a recording and sends its words, off the async threads: it takes seconds.
    fn transcribe(id: u64, recording: Recording) {
        std::thread::spawn(move || {
            let samples = recording
                .samples
                .lock()
                .map(|mut s| std::mem::take(&mut *s))
                .unwrap_or_default();
            let heard = match recording.model.join() {
                Ok(Ok(model)) => {
                    whisper::transcribe(&model, &samples, recording.rate, &recording.words)
                        .map_err(|e| e.to_string())
                }
                Ok(Err(e)) => Err(e.to_string()),
                Err(_) => Err("the model didn't load".to_string()),
            };
            let (text, error) = match heard {
                Ok(text) => (bounded(&text), None),
                Err(e) => (String::new(), Some(e)),
            };
            let _ = recording.app.emit(
                "dictation",
                Heard {
                    session: id,
                    text,
                    done: true,
                    error,
                    silent: !recording.sound.load(Ordering::Relaxed),
                },
            );
        });
    }

    /// The key was let go: a moment for the last word, then stop listening; the
    /// final words follow as an event.
    pub async fn stop() {
        let running = || SESSION.lock().ok().and_then(|s| s.as_ref().map(|s| s.id));
        let Some(id) = running() else { return };
        tokio::time::sleep(TAIL).await;
        let Ok(mut running) = SESSION.lock() else {
            return;
        };
        // Not one started (or thrown away) since.
        let Some(session) = running.take_if(|s| s.id == id) else {
            return;
        };
        end(&session);
        match session.ear {
            Ear::Whisper(recording) => transcribe(id, recording),
            Ear::Apple { ref task, .. } => {
                unsafe { task.finish() };
                // Kept until its last words are in.
                *running = Some(session);
            }
        }
    }

    /// Stops and throws away what was heard.
    pub fn cancel() {
        if let Ok(mut s) = SESSION.lock() {
            if let Some(s) = s.take() {
                end(&s);
                if let Ear::Apple { task, .. } = &s.ear {
                    unsafe { task.cancel() };
                }
            }
        }
    }
}

/// Starts listening; returns the session's id, which its `dictation` events
/// carry. `words`: the tickers of the trader's markets, to be listened for;
/// `whisper`: heard by Whisper, not Apple's recognizer.
#[tauri::command]
pub async fn dictation_start(
    app: tauri::AppHandle,
    words: Vec<String>,
    whisper: bool,
) -> Result<u64, DictationError> {
    #[cfg(target_os = "macos")]
    {
        mac::start(app, words, whisper).await
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, words, whisper);
        Err(DictationError::Unsupported)
    }
}

/// Stops listening; the final text follows as a `dictation` event with `done`.
#[tauri::command]
pub async fn dictation_stop() {
    #[cfg(target_os = "macos")]
    mac::stop().await;
}

/// Stops listening and drops what was heard.
#[tauri::command]
pub fn dictation_cancel() {
    #[cfg(target_os = "macos")]
    mac::cancel();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bounds_what_comes_back() {
        let long = "word ".repeat(2_000);
        assert_eq!(bounded(&long).chars().count(), MAX_TEXT);
        assert_eq!(bounded("hi"), "hi");
    }

    fn said(heard: &[(&str, bool)]) -> String {
        let mut spoken = Spoken::default();
        for (text, ends) in heard {
            spoken.hear(text, *ends);
        }
        spoken.all()
    }

    #[test]
    fn keeps_what_came_before_a_pause() {
        let heard = [
            ("Funding is", false),
            ("Funding is negative.", true),
            ("So", false),
            ("So I am long.", true),
        ];
        assert_eq!(said(&heard), "Funding is negative. So I am long.");
        // The last answer, empty or only the last utterance again.
        assert_eq!(
            said(&[("One two three four", true), ("Five", false), ("", true)]),
            "One two three four Five"
        );
        assert_eq!(
            said(&[("Buy the dip", true), ("Now", false), ("Now wait.", true)]),
            "Buy the dip Now wait."
        );
    }

    #[test]
    fn keeps_it_when_the_pause_isnt_marked() {
        let heard = [("one two three four five six", false), ("seven", false)];
        assert_eq!(said(&heard), "one two three four five six seven");
    }

    #[test]
    fn doesnt_say_it_twice() {
        // Corrected as it's heard.
        assert_eq!(
            said(&[("Hikes swept the", false), ("HYPE swept the lows", false)]),
            "HYPE swept the lows"
        );
        // Carried on with after a pause, or the whole of it at the end.
        assert_eq!(
            said(&[("Buy the dip", true), ("Buy the dip and hold", true)]),
            "Buy the dip and hold"
        );
        let whole = "Funding is negative. So I am long.";
        assert_eq!(
            said(&[
                ("Funding is negative.", true),
                ("So I", false),
                (whole, true)
            ]),
            whole
        );
    }

    #[test]
    fn listens_for_tickers_only() {
        let words = ["DOGE", "BTC", "a b", "x", "<script>", "kPEPE"].map(String::from);
        assert_eq!(tickers(words.to_vec()), ["DOGE", "kPEPE"]);
        let many = (0..99).map(|i| format!("COIN{i}")).collect();
        assert_eq!(tickers(many).len(), MAX_WORDS);
        assert!(VOCABULARY.len() + MAX_WORDS <= 50);
    }

    #[test]
    fn says_why_in_a_shape_the_page_reads() {
        let e = serde_json::to_value(DictationError::Microphone {
            detail: "off".into(),
        })
        .unwrap();
        assert_eq!(e["kind"], "microphone");
        assert_eq!(e["detail"], "off");
        let e = serde_json::to_value(DictationError::NotOnDevice).unwrap();
        assert_eq!(e["kind"], "notOnDevice");
    }
}
