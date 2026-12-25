import { currentLocale, IconButton, t } from "@pewterdesk/ui";
import { isTauri } from "@tauri-apps/api/core";
import { type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import {
  LuCheck,
  LuChevronLeft,
  LuChevronRight,
  LuCloud,
  LuCloudOff,
  LuImage,
  LuImageOff,
  LuImagePlus,
  LuList,
  LuLoaderCircle,
  LuNotebookPen,
  LuPictureInPicture2,
  LuPlus,
  LuSearch,
  LuSquarePlus,
  LuTrash2,
  LuX,
} from "react-icons/lu";
import { appClient, isTablet } from "../../api/appClient";
import {
  heldImage,
  holdImages,
  type NotesSync,
  releaseImages,
  takeImages,
} from "../../hooks/useNotes";
import { imageRefs, plainInline } from "../../lib/noteBlocks";
import {
  imagesIn,
  isEmptyNote,
  MAX_NOTE,
  MAX_NOTE_IMAGES,
  type Note,
  type NoteImage,
  newNote,
  notePreview,
  noteTitle,
  searchNotes,
} from "../../lib/notes";
import { NoteEditor, type NoteEditorHandle, useImageUrl } from "./NoteEditor";

const ICON = 16;

/** "3 min ago", "yesterday", in the app's language. */
function when(ms: number, now = Date.now()): string {
  const rtf = new Intl.RelativeTimeFormat(currentLocale(), { numeric: "auto" });
  const s = Math.round((ms - now) / 1000);
  const abs = Math.abs(s);
  if (abs < 45) return rtf.format(0, "second");
  if (abs < 3600) return rtf.format(Math.round(s / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(s / 3600), "hour");
  if (abs < 7 * 86_400) return rtf.format(Math.round(s / 86_400), "day");
  return new Date(ms).toLocaleDateString(currentLocale(), { month: "short", day: "numeric" });
}

/**
 * A note's picture over the whole window, as large as fits: the arrow keys (or
 * the buttons) step through the others, Escape or a click on it closes it.
 */
function Viewer({
  images,
  at,
  onMove,
  onClose,
}: {
  images: readonly NoteImage[];
  at: number;
  onMove: (at: number) => void;
  onClose: () => void;
}) {
  const img = images[at];
  const url = useImageUrl(img);
  const many = images.length > 1;
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  // Closed by the dialog itself, so the caret goes back to the note.
  const close = () => ref.current?.close();
  const step = (by: number) => onMove((at + by + images.length) % images.length);
  if (!img) return null;
  return (
    <dialog
      ref={ref}
      className="notes-viewer"
      aria-label={t("notepad.img.alt")}
      onClose={onClose}
      onKeyDown={(e) => {
        if (!many) return;
        if (e.key === "ArrowLeft") step(-1);
        else if (e.key === "ArrowRight") step(1);
      }}
    >
      <div className="notes-viewer-bar">
        <span>{t("notepad.img.of", { n: at + 1, total: images.length })}</span>
        <IconButton label={t("notepad.img.close")} onClick={close}>
          <LuX size={ICON} aria-hidden />
        </IconButton>
      </div>
      <div className="notes-viewer-pic">
        {url ? (
          // biome-ignore lint/a11y/useKeyWithClickEvents: Escape and the close button do the same
          <img src={url} alt={t("notepad.img.alt")} draggable={false} onClick={close} />
        ) : url === null ? (
          <LuImageOff size={28} aria-hidden />
        ) : (
          <LuLoaderCircle size={28} aria-hidden className="notes-spin" />
        )}
        {many && (
          <>
            <button
              type="button"
              className="notes-viewer-step prev"
              aria-label={t("notepad.img.prev")}
              onClick={() => step(-1)}
            >
              <LuChevronLeft size={18} aria-hidden />
            </button>
            <button
              type="button"
              className="notes-viewer-step next"
              aria-label={t("notepad.img.next")}
              onClick={() => step(1)}
            >
              <LuChevronRight size={18} aria-hidden />
            </button>
          </>
        )}
      </div>
    </dialog>
  );
}

function SyncState({ sync }: { sync: NotesSync }) {
  switch (sync.state) {
    case "local":
      return (
        <span className="notes-sync" title={t("notepad.sync.localHint")}>
          <LuCloudOff size={13} aria-hidden />
          {t("notepad.sync.local")}
        </span>
      );
    case "syncing":
      return (
        <span className="notes-sync">
          <LuLoaderCircle size={13} aria-hidden className="notes-spin" />
          {t("notepad.sync.syncing")}
        </span>
      );
    case "synced":
      return (
        <span className="notes-sync">
          <LuCloud size={13} aria-hidden />
          {t("notepad.sync.synced")}
        </span>
      );
    case "error":
      return (
        <span className="notes-sync warn" title={t("notepad.sync.error", { error: sync.error })}>
          <LuCloudOff size={13} aria-hidden />
          {t("notepad.sync.error", { error: sync.error })}
        </span>
      );
  }
}

/**
 * The notes panel, beside the workspace (not over it: the chart stays in
 * reach). One note at a time, titled by its first line, with lists and
 * checklists as typed, or every note to pick from and search. It only
 * writes notes: nothing in it reaches an order or an account.
 */
/** The panel's size, kept on this machine; unset for the default. */
const SIZE_KEY = "pd.notes.size";
const MIN_W = 300;
const MIN_H = 320;
/** The space the panel can take: right of a margin, below the header, above the status bar. */
const room = () => ({ w: window.innerWidth - 28, h: window.innerHeight - 130 });

interface Size {
  w: number;
  h: number;
}

function loadSize(): Size | undefined {
  try {
    const raw = JSON.parse(localStorage.getItem(SIZE_KEY) ?? "null") as Partial<Size> | null;
    if (raw && typeof raw.w === "number" && typeof raw.h === "number")
      return { w: raw.w, h: raw.h };
  } catch {
    // Unreadable: the default size.
  }
  return undefined;
}

const withinRoom = (s: Size): Size => {
  const r = room();
  return {
    w: Math.round(Math.max(MIN_W, Math.min(r.w, s.w))),
    h: Math.round(Math.max(MIN_H, Math.min(r.h, s.h))),
  };
};

/**
 * The panel's size, dragged from its left edge, its bottom edge or the
 * corner between them (it's pinned at the top right). Kept on this
 * machine; a double-click on a handle puts it back to the default.
 */
function useResize() {
  const [size, setSize] = useState<Size | undefined>(loadSize);
  const drag = useRef<{ x: number; y: number; from: Size; edges: string }>(undefined);
  const panelRef = useRef<HTMLElement>(null);
  // A window made smaller since keeps the panel inside it.
  useEffect(() => {
    const onResize = () => setSize((s) => (s ? withinRoom(s) : s));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  const keep = (s: Size | undefined) => {
    try {
      if (s) localStorage.setItem(SIZE_KEY, JSON.stringify(s));
      else localStorage.removeItem(SIZE_KEY);
    } catch {
      // Full or off: this session only.
    }
  };
  const handle = (edges: "w" | "s" | "sw") => ({
    onPointerDown: (e: PointerEvent<HTMLDivElement>) => {
      const box = panelRef.current?.getBoundingClientRect();
      if (!box) return;
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      drag.current = { x: e.clientX, y: e.clientY, from: { w: box.width, h: box.height }, edges };
    },
    onPointerMove: (e: PointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      if (!d) return;
      // The left edge grows the panel leftwards; the bottom, downwards.
      const w = d.edges.includes("w") ? d.from.w + (d.x - e.clientX) : d.from.w;
      const h = d.edges.includes("s") ? d.from.h + (e.clientY - d.y) : d.from.h;
      setSize(withinRoom({ w, h }));
    },
    onPointerUp: () => {
      if (!drag.current) return;
      drag.current = undefined;
      setSize((s) => {
        keep(s);
        return s;
      });
    },
    onDoubleClick: () => {
      setSize(undefined);
      keep(undefined);
    },
  });
  return { size, panelRef, handle };
}

export function NotesPanel({
  mode = "panel",
  notes,
  sync,
  onSave,
  onRemove,
  onClose,
}: {
  /** In the main window, or the floating notes window, which it fills. */
  mode?: "panel" | "window";
  notes: readonly Note[];
  sync: NotesSync;
  onSave: (note: Note) => void;
  onRemove: (id: string) => void;
  onClose: () => void;
}) {
  const [openId, setOpenId] = useState<string | undefined>(() => notes[0]?.id);
  const [listing, setListing] = useState(false);
  const [query, setQuery] = useState("");
  const [sure, setSure] = useState<string>();
  const { size, panelRef, handle } = useResize();
  const floating = mode === "window";
  // Popping out needs the desktop app's second window: not in a browser or on a tablet.
  const canFloat = !floating && isTauri() && !isTablet;
  const editorRef = useRef<NoteEditorHandle>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [viewing, setViewing] = useState<number>();
  const [notice, setNotice] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [dropping, setDropping] = useState(false);
  // Pictures just taken for the note on screen, before its text shows them.
  const added = useRef(new Map<string, NoteImage>());

  const open = notes.find((n) => n.id === openId);
  // The note on screen; a fresh one until the first character is typed.
  const [draft, setDraft] = useState<Note>(() => open ?? newNote());
  const note = open ?? draft;
  const noteRef = useRef(note);
  noteRef.current = note;

  // Pictures taken out a moment ago are let go once the panel closes.
  useEffect(() => () => releaseImages(), []);

  // A note left empty is dropped when the panel moves on from it.
  const leave = () => {
    if (open && isEmptyNote(open)) onRemove(open.id);
    setViewing(undefined);
    setNotice(undefined);
    added.current.clear();
    // After the note is saved as it stands: Undo is the note's own.
    setTimeout(releaseImages, 0);
  };
  const startNew = (text = "") => {
    leave();
    const n = { ...newNote(), text };
    setDraft(n);
    setOpenId(n.id);
    setListing(false);
    if (text) onSave(n);
  };
  const pick = (id: string) => {
    if (id !== openId) leave();
    setOpenId(id);
    setListing(false);
  };

  /** The note's text as edited: its pictures follow what the text shows. */
  const write = (text: string) => {
    const now = noteRef.current;
    const capped = text.slice(0, MAX_NOTE);
    const known = new Map<string, NoteImage>();
    for (const img of [...now.images, ...added.current.values()])
      known.set(img.id.toLowerCase(), img);
    for (const id of imageRefs(capped)) {
      const back = heldImage(id);
      if (back && !known.has(id)) known.set(id, back);
    }
    const images = imagesIn(capped, known);
    const shown = new Set(images.map((i) => i.id.toLowerCase()));
    holdImages(now.images.filter((i) => !shown.has(i.id.toLowerCase())));
    for (const id of shown) added.current.delete(id);
    const next = { ...now, text: capped, images, updatedAt: Date.now() };
    noteRef.current = next;
    if (!open) setDraft(next);
    // The first character puts a new note in the list.
    if (open || !isEmptyNote(next)) onSave(next);
    setOpenId(next.id);
  };

  /** Pictures from files, for the editor to put in the note. */
  const take = async (files: File[]): Promise<NoteImage[]> => {
    const shownNow = noteRef.current.images.length + added.current.size;
    const room = MAX_NOTE_IMAGES - shownNow;
    if (room <= 0) {
      setNotice(t("notepad.img.full", { n: MAX_NOTE_IMAGES }));
      return [];
    }
    setAdding(true);
    try {
      const { images, refused } = await takeImages(files, room);
      setNotice(refused ? t("notepad.img.refused", { n: refused }) : undefined);
      for (const img of images) added.current.set(img.id.toLowerCase(), img);
      return images;
    } finally {
      setAdding(false);
    }
  };

  const resolveImage = (id: string): NoteImage | undefined => {
    const key = id.toLowerCase();
    return (
      noteRef.current.images.find((i) => i.id.toLowerCase() === key) ??
      added.current.get(key) ??
      heldImage(key)
    );
  };

  const openLink = (url: string) => {
    appClient.openNoteLink(url).catch((e: unknown) => {
      // Not one Rust will open (a character a shell reads): copied instead.
      void navigator.clipboard?.writeText(url).catch(() => undefined);
      setNotice(t("notepad.link.cantOpen", { error: e instanceof Error ? e.message : String(e) }));
    });
  };

  const openNote = (title: string) => {
    const want = plainInline(title).trim().toLowerCase();
    const found = notes.find((n) => noteTitle(n.text).toLowerCase() === want);
    if (found) pick(found.id);
    else startNew(title.trim());
  };

  const imageFiles = (list: FileList | null | undefined) =>
    [...(list ?? [])].filter((f) => f.type.startsWith("image/"));

  const shown = useMemo(() => searchNotes(notes, query), [notes, query]);
  const words = useMemo(() => {
    const plain = plainInline(note.text.replace(/!\[[^\]]*\]\(img:[^)]*\)/g, ""));
    return plain.split(/\s+/).filter(Boolean).length;
  }, [note.text]);

  return (
    <aside
      ref={panelRef}
      className={`notes-panel${floating ? " floating" : ""}`}
      aria-label={t("notepad.title")}
      style={size && !floating ? { width: size.w, height: size.h } : undefined}
    >
      {!floating && (
        <>
          <div className="notes-grip w" title={t("notepad.resize")} {...handle("w")} />
          <div className="notes-grip s" title={t("notepad.resize")} {...handle("s")} />
          <div className="notes-grip sw" title={t("notepad.resize")} {...handle("sw")} />
        </>
      )}
      {/* The floating window is moved by its header. */}
      <header className="notes-head" data-tauri-drag-region={floating || undefined}>
        <LuNotebookPen
          size={ICON}
          aria-hidden
          className="notes-icon"
          data-tauri-drag-region={floating || undefined}
        />
        <h2 data-tauri-drag-region={floating || undefined}>
          {listing ? t("notepad.all") : noteTitle(note.text) || t("notepad.title")}
        </h2>
        <IconButton
          label={listing ? t("notepad.back") : t("notepad.all")}
          pressed={listing}
          onClick={() => setListing((l) => !l)}
        >
          <LuList size={ICON} aria-hidden />
        </IconButton>
        <IconButton label={t("notepad.new")} onClick={() => startNew()}>
          <LuPlus size={ICON} aria-hidden />
        </IconButton>
        {canFloat && (
          <IconButton
            label={t("notepad.popOut")}
            onClick={() => {
              leave();
              void appClient.showNotesWindow();
              onClose();
            }}
          >
            <LuPictureInPicture2 size={ICON} aria-hidden />
          </IconButton>
        )}
        <IconButton
          label={t("notepad.close")}
          onClick={() => {
            leave();
            onClose();
          }}
        >
          <LuX size={ICON} aria-hidden />
        </IconButton>
      </header>

      {listing ? (
        <div className="notes-list">
          <label className="notes-search">
            <LuSearch size={14} aria-hidden />
            <input
              // biome-ignore lint/a11y/noAutofocus: the list opens to be searched
              autoFocus
              value={query}
              placeholder={t("notepad.search")}
              aria-label={t("notepad.search")}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && shown[0]) pick(shown[0].id);
                if (e.key === "Escape") setListing(false);
              }}
            />
          </label>
          <ul>
            {shown.map((n) => (
              <li key={n.id} className={n.id === note.id ? "on" : undefined}>
                <button type="button" className="notes-item" onClick={() => pick(n.id)}>
                  <b>{noteTitle(n.text) || t("notepad.untitled")}</b>
                  <span>
                    {n.images.length > 0 && (
                      <span className="notes-item-pics">
                        <LuImage size={11} aria-hidden />
                        {n.images.length}
                      </span>
                    )}
                    {notePreview(n.text) || " "}
                  </span>
                  <small>{when(n.updatedAt)}</small>
                </button>
                <button
                  type="button"
                  className={`notes-del${sure === n.id ? " sure" : ""}`}
                  aria-label={t("notepad.delete")}
                  title={t("notepad.delete")}
                  onBlur={() => setSure(undefined)}
                  onClick={() => {
                    if (sure !== n.id) return setSure(n.id);
                    setSure(undefined);
                    onRemove(n.id);
                    if (n.id === openId) setOpenId(undefined);
                  }}
                >
                  {sure === n.id ? t("notepad.deleteSure") : <LuTrash2 size={13} aria-hidden />}
                </button>
              </li>
            ))}
          </ul>
          {shown.length === 0 && (
            <p className="notes-empty">{notes.length ? t("notepad.noMatch") : t("notepad.none")}</p>
          )}
        </div>
      ) : (
        <section
          className={`notes-body${dropping ? " dropping" : ""}`}
          aria-label={t("notepad.title")}
          onDragOver={(e) => {
            if (![...e.dataTransfer.items].some((i) => i.kind === "file")) return;
            e.preventDefault();
            setDropping(true);
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false);
          }}
          onDrop={(e) => {
            const files = imageFiles(e.dataTransfer.files);
            setDropping(false);
            if (files.length === 0) return;
            e.preventDefault();
            editorRef.current?.addImages(files, e.clientY);
          }}
        >
          <div className="notes-scroll">
            <NoteEditor
              key={note.id}
              ref={editorRef}
              text={note.text}
              onChange={write}
              takeImages={take}
              resolveImage={resolveImage}
              onOpenImage={(id) => {
                const at = note.images.findIndex((i) => i.id.toLowerCase() === id.toLowerCase());
                if (at !== -1) setViewing(at);
              }}
              onOpenLink={openLink}
              onOpenNote={openNote}
            />
          </div>
          {notice && (
            <p className="notes-img-note" role="status">
              {notice}
            </p>
          )}
          {dropping && (
            <div className="notes-drop" aria-hidden="true">
              <LuImagePlus size={22} />
              {t("notepad.img.drop")}
            </div>
          )}
          {viewing !== undefined && note.images.length > 0 && (
            <Viewer
              images={note.images}
              at={Math.min(viewing, note.images.length - 1)}
              onMove={setViewing}
              onClose={() => setViewing(undefined)}
            />
          )}
        </section>
      )}

      <footer className="notes-foot">
        {listing ? (
          <span>{t("notepad.count", { n: notes.length })}</span>
        ) : (
          <span>
            {words === 1
              ? t("notepad.word")
              : t("notepad.words", { n: words.toLocaleString("en-US") })}
          </span>
        )}
        <SyncState sync={sync} />
        {!listing && (
          <span className="notes-tools">
            <IconButton
              label={t("notepad.blocks")}
              onClick={() => editorRef.current?.insertBlock()}
            >
              <LuSquarePlus size={15} aria-hidden />
            </IconButton>
            <IconButton
              label={t("notepad.img.add")}
              disabled={adding || note.images.length >= MAX_NOTE_IMAGES}
              onClick={() => fileRef.current?.click()}
            >
              {adding ? (
                <LuLoaderCircle size={15} aria-hidden className="notes-spin" />
              ) : (
                <LuImagePlus size={15} aria-hidden />
              )}
            </IconButton>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg"
              multiple
              hidden
              onChange={(e) => {
                const files = [...(e.target.files ?? [])];
                e.target.value = "";
                editorRef.current?.addImages(files);
              }}
            />
            {open && (
              <IconButton
                label={sure === open.id ? t("notepad.deleteSure") : t("notepad.delete")}
                pressed={sure === open.id}
                onClick={() => {
                  if (sure !== open.id) return setSure(open.id);
                  setSure(undefined);
                  onRemove(open.id);
                  const next = notes.find((n) => n.id !== open.id);
                  setOpenId(next?.id);
                  if (!next) setDraft(newNote());
                }}
              >
                {sure === open.id ? (
                  <LuCheck size={15} aria-hidden />
                ) : (
                  <LuTrash2 size={15} aria-hidden />
                )}
              </IconButton>
            )}
          </span>
        )}
      </footer>
    </aside>
  );
}
