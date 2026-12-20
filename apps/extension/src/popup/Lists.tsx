import { type MessageKey, t } from "@pewterdesk/ui/src/i18n";
import { useEffect, useRef, useState } from "react";
import {
  addList,
  MAX_LISTS,
  MAX_NAME,
  moveList,
  nameProblem,
  removeList,
  renameList,
  type WatchList,
} from "../lib/lists";
import { Icon } from "../ui/parts";

// The watchlist's sheet for its lists (design/extension 01d): a new list by
// name (optionally starting from the coins on screen), and every list to
// rename, reorder or delete. Coins go into a list from its own page, through
// the search's Add.

export type SheetMode = "new" | "edit";

export function ListsSheet({
  mode,
  lists,
  onLists,
  onCreated,
  showing,
  onClose,
}: {
  mode: SheetMode;
  lists: WatchList[];
  onLists: (lists: WatchList[]) => void;
  /** A list was made: show it. */
  onCreated: (id: string) => void;
  /** The coins on screen, which a new list can start with. */
  showing: string[];
  onClose: () => void;
}) {
  const [view, setView] = useState<SheetMode>(mode);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="sheet-back" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="sheet"
        role="dialog"
        aria-modal
        aria-label={t(`ext.lists.${view}` as MessageKey)}
      >
        <div className="sheet-h">
          {view === "new" && mode === "edit" ? (
            <button
              type="button"
              className="ib"
              aria-label={t("ext.lists.back")}
              onClick={() => setView("edit")}
            >
              <Icon name="back" />
            </button>
          ) : null}
          <b>{t(`ext.lists.${view}` as MessageKey)}</b>
          <span className="sp" />
          <button type="button" className="ib" aria-label={t("ext.close")} onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        {view === "new" ? (
          <NewList lists={lists} showing={showing} onLists={onLists} onCreated={onCreated} />
        ) : (
          <EditLists lists={lists} onLists={onLists} onNew={() => setView("new")} />
        )}
      </div>
    </div>
  );
}

function problemText(problem: ReturnType<typeof nameProblem>) {
  return problem === "long"
    ? t("ext.lists.tooLong", { count: MAX_NAME })
    : problem === "taken"
      ? t("ext.lists.taken")
      : "";
}

function NewList({
  lists,
  showing,
  onLists,
  onCreated,
}: {
  lists: WatchList[];
  showing: string[];
  onLists: (lists: WatchList[]) => void;
  onCreated: (id: string) => void;
}) {
  const [name, setName] = useState("");
  const [copy, setCopy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const problem = nameProblem(name, lists);
  const full = lists.length >= MAX_LISTS;
  const create = () => {
    const made = addList(lists, name, copy ? showing : []);
    if (!made.id) return;
    onLists(made.lists);
    onCreated(made.id);
  };
  return (
    <form
      className="sheet-b"
      onSubmit={(e) => {
        e.preventDefault();
        create();
      }}
    >
      <label className="field">
        <span>{t("ext.lists.name")}</span>
        <span className="input">
          <input
            ref={input}
            value={name}
            maxLength={MAX_NAME + 8}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("ext.lists.namePlaceholder")}
            aria-invalid={problem === "long" || problem === "taken"}
          />
        </span>
        {name && problemText(problem) ? (
          <em className="field-err">{problemText(problem)}</em>
        ) : null}
      </label>
      <div className="name-ideas">
        {["Majors", "Memes", "TradFi", "AI", "L2s", "Swing"]
          .filter((n) => !nameProblem(n, lists))
          .slice(0, 4)
          .map((n) => (
            <button key={n} type="button" className="chip" onClick={() => setName(n)}>
              {n}
            </button>
          ))}
      </div>
      {showing.length > 0 ? (
        <label className="check">
          <input type="checkbox" checked={copy} onChange={(e) => setCopy(e.target.checked)} />
          {t("ext.lists.copy", { count: showing.length })}
        </label>
      ) : null}
      <p className="dim sheet-note">
        {full ? t("ext.lists.full", { count: MAX_LISTS }) : t("ext.lists.howToAdd")}
      </p>
      <button type="submit" className="btn primary block" disabled={problem !== undefined || full}>
        {t("ext.lists.create")}
      </button>
    </form>
  );
}

function EditLists({
  lists,
  onLists,
  onNew,
}: {
  lists: WatchList[];
  onLists: (lists: WatchList[]) => void;
  onNew: () => void;
}) {
  // The list whose delete was pressed once: a second press deletes it.
  const [deleting, setDeleting] = useState<string>();
  return (
    <div className="sheet-b">
      {lists.length === 0 ? <p className="dim sheet-note">{t("ext.lists.none")}</p> : null}
      <div className="list-rows">
        {lists.map((l, i) => (
          <ListRow
            key={l.id}
            list={l}
            lists={lists}
            first={i === 0}
            last={i === lists.length - 1}
            deleting={deleting === l.id}
            onRename={(name) => onLists(renameList(lists, l.id, name))}
            onMove={(by) => onLists(moveList(lists, l.id, by))}
            onDelete={() => {
              if (deleting === l.id) {
                onLists(removeList(lists, l.id));
                setDeleting(undefined);
              } else setDeleting(l.id);
            }}
          />
        ))}
      </div>
      <button
        type="button"
        className="btn block"
        onClick={onNew}
        disabled={lists.length >= MAX_LISTS}
      >
        <Icon name="plus" />
        {t("ext.lists.new")}
      </button>
    </div>
  );
}

function ListRow({
  list,
  lists,
  first,
  last,
  deleting,
  onRename,
  onMove,
  onDelete,
}: {
  list: WatchList;
  lists: WatchList[];
  first: boolean;
  last: boolean;
  deleting: boolean;
  onRename: (name: string) => void;
  onMove: (by: -1 | 1) => void;
  onDelete: () => void;
}) {
  const [name, setName] = useState(list.name);
  useEffect(() => setName(list.name), [list.name]);
  const problem = name === list.name ? undefined : nameProblem(name, lists, list.id);
  const commit = () => {
    if (problem) setName(list.name);
    else if (name.trim() !== list.name) onRename(name);
  };
  return (
    <div className="list-row">
      <span className="input">
        <input
          value={name}
          maxLength={MAX_NAME + 8}
          aria-label={t("ext.lists.rename", { name: list.name })}
          aria-invalid={problem !== undefined && problem !== "empty"}
          onChange={(e) => setName(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
            if (e.key === "Escape") {
              e.stopPropagation();
              setName(list.name);
            }
          }}
        />
      </span>
      <span className="dim mono list-count">{list.coins.length}</span>
      <button
        type="button"
        className="ib"
        disabled={first}
        aria-label={t("ext.lists.up", { name: list.name })}
        onClick={() => onMove(-1)}
      >
        <svg viewBox="0 0 16 16" aria-hidden>
          <path d="M4 10l4-4 4 4" />
        </svg>
      </button>
      <button
        type="button"
        className="ib"
        disabled={last}
        aria-label={t("ext.lists.down", { name: list.name })}
        onClick={() => onMove(1)}
      >
        <svg viewBox="0 0 16 16" aria-hidden>
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>
      <button
        type="button"
        className={deleting ? "btn sm danger" : "ib"}
        aria-label={t("ext.lists.delete", { name: list.name })}
        onClick={onDelete}
      >
        {deleting ? t("ext.lists.confirmDelete") : <Icon name="trash" />}
      </button>
    </div>
  );
}
