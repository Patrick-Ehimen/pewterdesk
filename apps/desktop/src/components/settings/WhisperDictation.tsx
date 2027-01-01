import { isNewFeature, NewTag, Switch, t } from "@pewterdesk/ui";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { useCallback, useEffect, useState } from "react";
import { useStoredChoice } from "../../hooks/useStoredChoice";
import { WHISPER_KEY } from "../../lib/dictation";
import { SettingRow } from "./parts";

/** Where the model stands (`whisper.rs`); sizes in bytes. */
interface ModelStatus {
  available: boolean;
  ready: boolean;
  downloading: boolean;
  got: number;
  size: number;
}

const ERRORS = {
  network: "dictation.whisper.err.network",
  disk: "dictation.whisper.err.disk",
  mismatch: "dictation.whisper.err.mismatch",
  busy: "dictation.whisper.err.busy",
} as const;

/**
 * Dictation heard by Whisper instead of macOS. Turning it on downloads the
 * model the first time; off goes back to macOS's, the model kept until it's
 * deleted here. Not shown where it can't run (anywhere but a Mac).
 */
export function WhisperDictation() {
  const [choice, setChoice] = useStoredChoice(WHISPER_KEY, ["on", "off"], "off");
  const [model, setModel] = useState<ModelStatus>();
  const [error, setError] = useState<string>();

  const read = useCallback(async () => {
    if (!isTauri()) return;
    try {
      setModel(await invoke<ModelStatus>("dictation_model"));
    } catch {
      setModel(undefined);
    }
  }, []);
  useEffect(() => void read(), [read]);

  // How far the download is, once a second, also one begun before this page was opened.
  const downloading = model?.downloading ?? false;
  useEffect(() => {
    if (!downloading) return;
    const id = setInterval(() => void read(), 1000);
    return () => clearInterval(id);
  }, [downloading, read]);

  if (!model?.available) return null;

  const run = async (command: string) => {
    setError(undefined);
    try {
      await invoke(command);
    } catch (e) {
      const key = ERRORS[e as keyof typeof ERRORS];
      if (key) setError(t(key));
    }
    await read();
  };
  const toggle = (on: boolean) => {
    setChoice(on ? "on" : "off");
    if (!on || model.ready) return;
    setModel({ ...model, downloading: true, got: 0 });
    void run("dictation_model_download");
  };
  const remove = () => {
    setChoice("off");
    void run("dictation_model_delete");
  };

  const title = t("dictation.whisper.title");
  return (
    <SettingRow
      title={
        <>
          {title} {isNewFeature("dictation.whisper") && <NewTag />}
        </>
      }
      help={t("dictation.whisper.help", { size: Math.round(model.size / 1e6) })}
    >
      <div className="settings-model">
        {downloading && (
          <p className="settings-help" role="status">
            {t("dictation.whisper.getting", {
              percent: Math.floor((model.got / model.size) * 100),
            })}
          </p>
        )}
        {(downloading || model.ready) && (
          <button type="button" className="settings-button" onClick={remove}>
            {t(downloading ? "dictation.whisper.cancel" : "dictation.whisper.delete")}
          </button>
        )}
        {error && (
          <p className="settings-error" role="alert">
            {error}
          </p>
        )}
        <Switch
          checked={choice === "on" && (model.ready || downloading)}
          onChange={toggle}
          label={title}
          disabled={downloading}
        />
      </div>
    </SettingRow>
  );
}
