// Dictation: hold the right Option key, speak, let go. Kept apart from
// en.ts; spread into every locale's catalogue, so the other languages show
// it in English until it's translated.
export const dictationEn = {
  "hotkeys.dictate": "Dictate: hold, speak, and let go to type it where the cursor is",
  "dictation.listening": "Listening…",
  "dictation.finishing": "Finishing…",
  "dictation.release": "Let go to type",
  "dictation.typing": "Typing",
  "dictation.noTarget": "Click into a text box first, then hold the key and speak.",
  "dictation.nothing": "Didn't catch anything.",
  "dictation.err.unsupported": "Dictation works on macOS only.",
  "dictation.err.speechDenied":
    "Speech recognition is off for PewterDesk: turn it on in System Settings › Privacy & Security › Speech Recognition.",
  "dictation.err.microphone":
    "The microphone didn't open ({detail}). Check System Settings › Privacy & Security › Microphone.",
  "dictation.err.unavailable":
    "Speech recognition isn't available for this Mac's language right now.",
  "dictation.err.notOnDevice":
    "This Mac can't recognize speech on the device in its language, and dictation never sends audio off it.",
  "dictation.err.noModel":
    "Whisper is on, but its model isn't on this Mac. Download it in Settings › Advanced, or turn Whisper off there.",
  "dictation.whisper.title": "Dictate with Whisper (test)",
  "dictation.whisper.help":
    "Hears trading words far better than macOS does, and runs on this Mac: your voice never leaves it. English only. The words come a few seconds after you let go. Needs one {size} MB download, from Hugging Face.",
  "dictation.whisper.getting": "Downloading… {percent}%",
  "dictation.whisper.cancel": "Cancel",
  "dictation.whisper.delete": "Delete the model",
  "dictation.whisper.err.network":
    "The download didn't finish. Check your connection and try again.",
  "dictation.whisper.err.disk": "The model couldn't be saved or deleted on this Mac.",
  "dictation.whisper.err.mismatch":
    "What was downloaded isn't the model expected, so it was thrown away. Try again.",
  "dictation.whisper.err.busy": "It's already downloading.",
  "dictation.err.heard": "Dictation stopped: {error}",
  "dictation.err.silent":
    "The microphone sent only silence. Allow PewterDesk in System Settings › Privacy & Security › Microphone, or pick another input in Sound settings.",
  "dictation.err.unknown": "Dictation didn't start.",
};
