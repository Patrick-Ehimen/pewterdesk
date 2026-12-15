import { useEffect } from "react";
import { appClient } from "../../api/appClient";
import { applyStoredAppearance } from "../../hooks/useAppearance";
import { useCloudAuth } from "../../hooks/useJournal";
import { useNotes } from "../../hooks/useNotes";
import { NotesPanel } from "./NotesPanel";

/**
 * The floating notes window (`notes_window.rs`): the notes panel on its own,
 * over every app and Space, full-screen ones too. The same notes as the main
 * window's (kept in step through this machine's storage) and, signed in,
 * PewterDesk Cloud's. It writes notes and nothing else.
 */
export function NotesWindow() {
  // A theme picked in the main window is taken here too.
  useEffect(() => {
    const on = () => applyStoredAppearance();
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, []);
  const cloud = useCloudAuth(true);
  const notes = useNotes(cloud.auth.state === "signedIn", cloud.lost);
  // Signed in or out in the main window meanwhile: asked again when it comes forward.
  useEffect(() => {
    const again = () => cloud.read();
    window.addEventListener("focus", again);
    return () => window.removeEventListener("focus", again);
  }, [cloud.read]);
  return (
    <div className="notes-window">
      <NotesPanel
        mode="window"
        notes={notes.notes}
        sync={notes.sync}
        onSave={notes.save}
        onRemove={notes.remove}
        onClose={() => void appClient.hideNotesWindow()}
      />
    </div>
  );
}
