import { t } from "@pewterdesk/ui";
import { useEffect, useRef, useState } from "react";
import { LuTrash2 } from "react-icons/lu";

interface DeleteRulesProps {
  /** What the set is called, for the question. */
  name: string;
  /** Whether it's in force: deleting it then stops the checks at once. */
  on: boolean;
  /** Deletes the set; rejects with why not. */
  onDelete: () => Promise<void>;
}

/** The way to delete an account's rules: at once, on or off, so it's asked first. */
export function DeleteRules({ name, on, onDelete }: DeleteRulesProps) {
  const [step, setStep] = useState<"asking" | "busy">();
  const [failed, setFailed] = useState<string>();
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (step && !dialog.open) dialog.showModal();
    if (!step && dialog.open) dialog.close();
  }, [step]);
  const confirm = async () => {
    setStep("busy");
    setFailed(undefined);
    try {
      await onDelete();
      setStep(undefined);
    } catch (e) {
      // Stays open, saying why.
      setFailed(e instanceof Error ? e.message : String(e));
      setStep("asking");
    }
  };
  return (
    <>
      <button
        type="button"
        className="pd-icon-button rules-delete"
        aria-label={t("rules.remove")}
        title={t("rules.remove")}
        onClick={() => {
          setFailed(undefined);
          setStep("asking");
        }}
      >
        <LuTrash2 size={16} aria-hidden />
      </button>
      <dialog
        ref={dialogRef}
        className="pd-confirm rules-confirm"
        aria-labelledby="rules-delete-title"
        onClose={() => setStep(undefined)}
      >
        <div className="pd-confirm-head">
          <h3 id="rules-delete-title">{t("rules.deleteTitle")}</h3>
        </div>
        <div className="pd-confirm-body">
          <p className="rules-confirm-text">
            {t(on ? "rules.deleteBodyOn" : "rules.deleteBody", { name })}
          </p>
          {failed && (
            <p className="rules-confirm-failed" role="alert">
              {failed}
            </p>
          )}
          <div className="rules-confirm-actions">
            <button
              type="button"
              className="rules-button"
              disabled={step === "busy"}
              onClick={() => setStep(undefined)}
            >
              {t("protect.cancel")}
            </button>
            <button
              type="button"
              className="rules-button rules-danger"
              disabled={step === "busy"}
              onClick={() => void confirm()}
            >
              {t("rules.deleteNow")}
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
