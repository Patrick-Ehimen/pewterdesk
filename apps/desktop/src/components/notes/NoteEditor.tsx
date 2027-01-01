import { type MessageKey, t } from "@pewterdesk/ui";
import {
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  type Ref,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { IconType } from "react-icons";
import {
  LuArrowDown,
  LuArrowUp,
  LuBaseline,
  LuBold,
  LuCheck,
  LuCodeXml,
  LuCopy,
  LuCornerDownLeft,
  LuExternalLink,
  LuGripVertical,
  LuHeading1,
  LuHeading2,
  LuHeading3,
  LuHighlighter,
  LuImage,
  LuImageOff,
  LuInfo,
  LuItalic,
  LuLightbulb,
  LuLink,
  LuList,
  LuListChecks,
  LuListOrdered,
  LuMinus,
  LuPilcrow,
  LuPlus,
  LuStar,
  LuStrikethrough,
  LuTextQuote,
  LuTrash2,
  LuTriangleAlert,
} from "react-icons/lu";
import { noteImageUrl } from "../../hooks/useNotes";
import {
  type Block,
  type BlockKind,
  block,
  CALLOUT_KINDS,
  type CalloutKind,
  hasText,
  type Inline,
  isList,
  isWebUrl,
  MAX_INDENT,
  numbering,
  parseBlocks,
  parseInline,
  serializeBlocks,
  setColor,
  shortcutAt,
  TEXT_COLORS,
  type TextColor,
  toggleMark,
} from "../../lib/noteBlocks";
import type { NoteImage } from "../../lib/notes";
import { caretCoords, offsetAtPoint, onFirstLine, onLastLine } from "./caret";

// --- The blocks on offer ------------------------------------------------------

interface BlockChoice {
  id: string;
  kind: BlockKind;
  callout?: CalloutKind;
  icon: IconType;
  /** Extra words the slash menu finds it by. */
  words: string;
  /** The Markdown that makes it, shown beside it. */
  hint?: string;
}

const CHOICES: readonly BlockChoice[] = [
  { id: "p", kind: "p", icon: LuPilcrow, words: "text paragraph plain" },
  { id: "h1", kind: "h1", icon: LuHeading1, words: "heading title big", hint: "#" },
  { id: "h2", kind: "h2", icon: LuHeading2, words: "heading subtitle", hint: "##" },
  { id: "h3", kind: "h3", icon: LuHeading3, words: "heading small", hint: "###" },
  { id: "bullet", kind: "bullet", icon: LuList, words: "bulleted list unordered", hint: "-" },
  { id: "number", kind: "number", icon: LuListOrdered, words: "numbered list ordered", hint: "1." },
  { id: "check", kind: "check", icon: LuListChecks, words: "todo to-do task checkbox", hint: "[]" },
  { id: "quote", kind: "quote", icon: LuTextQuote, words: "quote blockquote citation", hint: ">" },
  {
    id: "calloutNote",
    kind: "callout",
    callout: "note",
    icon: LuInfo,
    words: "callout note info box",
  },
  {
    id: "calloutTip",
    kind: "callout",
    callout: "tip",
    icon: LuLightbulb,
    words: "callout tip idea box",
  },
  {
    id: "calloutWarning",
    kind: "callout",
    callout: "warning",
    icon: LuTriangleAlert,
    words: "callout warning caution risk box",
  },
  {
    id: "calloutImportant",
    kind: "callout",
    callout: "important",
    icon: LuStar,
    words: "callout important key box",
  },
  { id: "code", kind: "code", icon: LuCodeXml, words: "code snippet monospace", hint: "```" },
  {
    id: "divider",
    kind: "divider",
    icon: LuMinus,
    words: "divider separator line rule",
    hint: "---",
  },
  { id: "image", kind: "image", icon: LuImage, words: "image picture photo screenshot chart" },
];

const CALLOUT_ICON: Record<CalloutKind, IconType> = {
  note: LuInfo,
  tip: LuLightbulb,
  warning: LuTriangleAlert,
  important: LuStar,
};

const choiceLabel = (c: BlockChoice) => t(`notepad.block.${c.id}` as MessageKey);

function matchChoices(query: string): BlockChoice[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...CHOICES];
  return CHOICES.filter((c) =>
    `${choiceLabel(c)} ${c.words} ${c.hint ?? ""}`.toLowerCase().includes(q),
  );
}

const PLACEHOLDER: Partial<Record<BlockKind, MessageKey>> = {
  h1: "notepad.block.h1",
  h2: "notepad.block.h2",
  h3: "notepad.block.h3",
  bullet: "notepad.ph.list",
  number: "notepad.ph.list",
  check: "notepad.ph.check",
  quote: "notepad.ph.quote",
  callout: "notepad.ph.callout",
  code: "notepad.ph.code",
};

const BULLETS = ["•", "◦", "▪"];

// --- Pictures -----------------------------------------------------------------

/** A picture's `data:` URL once read; `null` when neither this machine nor the cloud has it. */
export function useImageUrl(img: NoteImage | undefined): string | null | undefined {
  const [url, setUrl] = useState<string | null>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: a path arriving (uploaded elsewhere) reads again
  useEffect(() => {
    let live = true;
    setUrl(undefined);
    if (!img) {
      setUrl(null);
      return;
    }
    noteImageUrl(img).then((u) => live && setUrl(u ?? null));
    return () => {
      live = false;
    };
  }, [img?.id, img?.path]);
  return url;
}

// --- Inline text --------------------------------------------------------------

interface InlineActions {
  link: (url: string) => void;
  note: (title: string) => void;
}

function renderInline(nodes: Inline[], on: InlineActions): ReactNode[] {
  return nodes.map((n, i) => {
    const key = `${n.t}${i}`;
    switch (n.t) {
      case "text":
        return (
          <span key={key} data-at={n.at}>
            {n.s}
          </span>
        );
      case "code":
        return (
          <code key={key} data-at={n.at}>
            {n.s}
          </code>
        );
      case "b":
        return <strong key={key}>{renderInline(n.kids, on)}</strong>;
      case "i":
        return <em key={key}>{renderInline(n.kids, on)}</em>;
      case "s":
        return <s key={key}>{renderInline(n.kids, on)}</s>;
      case "color":
        return (
          <span key={key} className={`nb-${n.bg ? "bg" : "fg"}-${n.color}`}>
            {renderInline(n.kids, on)}
          </span>
        );
      case "mark":
        return <mark key={key}>{renderInline(n.kids, on)}</mark>;
      case "link":
      case "url": {
        const url = n.t === "link" ? n.url : n.s;
        return (
          <a
            key={key}
            href={url}
            className="nb-link"
            title={`${url}\n${t("notepad.link.open")}`}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              on.link(url);
            }}
          >
            {n.t === "link" ? renderInline(n.kids, on) : <span data-at={n.at}>{n.s}</span>}
          </a>
        );
      }
      case "wiki":
        return (
          <button
            key={key}
            type="button"
            className="nb-wiki"
            title={t("notepad.link.note")}
            onMouseDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              on.note(n.s);
            }}
          >
            <span data-at={n.at}>{n.s}</span>
          </button>
        );
    }
    return null;
  });
}

/** A textarea that grows with its text, so a block is exactly as tall as its words. */
function AutoText({
  areaRef,
  className,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  areaRef: (el: HTMLTextAreaElement | null) => void;
}) {
  const own = useRef<HTMLTextAreaElement | null>(null);
  const fitHeight = () => {
    const el = own.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: fits again whenever the words change
  useLayoutEffect(() => fitHeight(), [props.value]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: set up once; the width is read as it changes
  useEffect(() => {
    const el = own.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let width = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== width) {
        width = el.clientWidth;
        fitHeight();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <textarea
      {...props}
      ref={(el) => {
        own.current = el;
        areaRef(el);
      }}
      rows={1}
      spellCheck
      className={`nb-text nb-area ${className ?? ""}`}
    />
  );
}

// --- The editor -----------------------------------------------------------------

export interface NoteEditorHandle {
  /** Pictures from files, put in after the block with the caret, or nearest a drop's height. */
  addImages: (files: File[], clientY?: number) => void;
  /** An empty block after the caret's (or at the end), with the block menu open. */
  insertBlock: () => void;
}

interface Snapshot {
  blocks: Block[];
  focus?: { id: string; from: number; to: number };
}

interface Slash {
  id: string;
  /** Where the "/" is in the block's text. */
  from: number;
  query: string;
  index: number;
}

/**
 * A note as blocks, after Notion and Obsidian: the block with the caret is
 * edited as Markdown, every other one is drawn (bold, links, callouts,
 * pictures in place). "/" opens the block menu, Markdown marks typed at a
 * line's start make their block, and each block has a handle to drag it or
 * turn it into another kind. It edits the note's text and nothing else.
 */
export function NoteEditor({
  ref,
  text,
  onChange,
  takeImages,
  resolveImage,
  onOpenImage,
  onOpenLink,
  onOpenNote,
}: {
  ref?: Ref<NoteEditorHandle>;
  text: string;
  onChange: (text: string) => void;
  /** Takes picture files for this note: what was kept, to show. */
  takeImages: (files: File[]) => Promise<NoteImage[]>;
  resolveImage: (id: string) => NoteImage | undefined;
  onOpenImage: (id: string) => void;
  onOpenLink: (url: string) => void;
  onOpenNote: (title: string) => void;
}) {
  const [blocks, setBlocks] = useState<Block[]>(() => parseBlocks(text));
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const lastText = useRef(text);
  const [active, setActive] = useState<string | null>(null);
  const [slash, setSlash] = useState<Slash | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [sel, setSel] = useState<{ id: string; from: number; to: number } | null>(null);
  const [linkEdit, setLinkEdit] = useState<{
    id: string;
    from: number;
    to: number;
    url: string;
  } | null>(null);
  const [drag, setDrag] = useState<{ id: string; at: number } | null>(null);
  // The colour picker over a selection, for the selection it was opened on.
  const [colorFor, setColorFor] = useState<string>();
  const [, setPlaced] = useState(0);
  const caretReq = useRef<{ id: string; from: number; to: number }>(undefined);
  const areas = useRef(new Map<string, HTMLTextAreaElement>());
  const rootRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageTarget = useRef<string | undefined>(undefined);
  const past = useRef<Snapshot[]>([]);
  const future = useRef<Snapshot[]>([]);
  const lastRecord = useRef({ at: 0, kind: "" });
  const props = useRef({ onChange, takeImages, onOpenLink, onOpenNote });
  props.current = { onChange, takeImages, onOpenLink, onOpenNote };

  // The note changed from outside (another note, the cloud): drawn afresh.
  useEffect(() => {
    if (text === lastText.current) return;
    lastText.current = text;
    setBlocks(parseBlocks(text));
    past.current = [];
    future.current = [];
  }, [text]);

  const numbers = useMemo(() => numbering(blocks), [blocks]);
  const inline: InlineActions = useMemo(
    () => ({ link: (u) => props.current.onOpenLink(u), note: (n) => props.current.onOpenNote(n) }),
    [],
  );

  const focusNow = (): Snapshot["focus"] => {
    if (!active) return undefined;
    const area = areas.current.get(active);
    return { id: active, from: area?.selectionStart ?? 0, to: area?.selectionEnd ?? 0 };
  };

  /** Keeps the state before a change for Undo: typing in runs, everything else one step each. */
  const record = (kind: "type" | "struct") => {
    const now = Date.now();
    const last = lastRecord.current;
    if (kind === "struct" || last.kind !== kind || now - last.at > 1200) {
      past.current.push({ blocks: blocksRef.current, focus: focusNow() });
      if (past.current.length > 200) past.current.shift();
      future.current = [];
    }
    lastRecord.current = { at: now, kind };
  };

  const emit = (next: Block[]) => {
    blocksRef.current = next;
    setBlocks(next);
    const out = serializeBlocks(next);
    lastText.current = out;
    props.current.onChange(out);
  };

  const focusAt = (id: string, from: number, to = from) => {
    setActive(id);
    caretReq.current = { id, from, to };
  };

  const update = (
    next: Block[],
    kind: "type" | "struct",
    focus?: { id: string; from: number; to?: number },
  ) => {
    record(kind);
    emit(next);
    if (focus) focusAt(focus.id, focus.from, focus.to ?? focus.from);
  };

  const replace = (list: Block[], id: string, b: Block) => list.map((x) => (x.id === id ? b : x));

  const restore = (from: Snapshot[], to: Snapshot[]) => {
    const snap = from.pop();
    if (!snap) return;
    to.push({ blocks: blocksRef.current, focus: focusNow() });
    lastRecord.current = { at: 0, kind: "" };
    emit(snap.blocks);
    setSlash(null);
    setMenu(null);
    if (snap.focus && snap.blocks.some((b) => b.id === snap.focus?.id))
      focusAt(snap.focus.id, snap.focus.from, snap.focus.to);
  };

  // Puts the caret (or the focus, for a picture or divider) where the last change asked.
  useLayoutEffect(() => {
    const req = caretReq.current;
    if (!req) return;
    caretReq.current = undefined;
    const area = areas.current.get(req.id);
    if (area) {
      area.focus({ preventScroll: false });
      const len = area.value.length;
      area.setSelectionRange(Math.min(req.from, len), Math.min(req.to, len));
      // The "/" menu is placed by the textarea, which has only just mounted.
      if (slash?.id === req.id) setPlaced((n) => n + 1);
      return;
    }
    rootRef.current?.querySelector<HTMLElement>(`[data-block="${req.id}"] [data-focus]`)?.focus();
  });

  /** Moves to block `i`: its start or end, or (a picture, a divider) selects it. */
  const goTo = (i: number, where: "start" | "end") => {
    const b = blocksRef.current[i];
    if (!b) return false;
    focusAt(b.id, where === "end" && hasText(b) ? b.text.length : 0);
    return true;
  };

  // --- Pictures ---

  const addImages = async (files: File[], afterId?: string) => {
    if (files.length === 0) return;
    const imgs = await props.current.takeImages(files);
    if (imgs.length === 0) return;
    const list = blocksRef.current;
    let at = afterId ? list.findIndex((b) => b.id === afterId) : -1;
    if (at === -1) at = active ? list.findIndex((b) => b.id === active) : list.length - 1;
    if (at === -1) at = list.length - 1;
    const pics = imgs.map((img) => block("image", "", { image: { id: img.id.toLowerCase() } }));
    const target = list[at];
    // An empty line (not the title), or an empty list item, gives its place to
    // the pictures: left above them, a "2." would make the next one typed a 3.
    const takeOver =
      target && at > 0 && (target.kind === "p" || isList(target)) && target.text === "";
    const before = list.slice(0, takeOver ? at : at + 1);
    let after = list.slice(at + 1);
    const tail = after[0];
    if (!tail || !hasText(tail)) after = [block("p"), ...after];
    const next = [...before, ...pics, ...after];
    update(next, "struct", { id: after[0]?.id ?? pics[0]?.id ?? "", from: 0 });
  };

  useImperativeHandle(ref, () => ({
    addImages: (files, clientY) => {
      let afterId: string | undefined;
      if (clientY !== undefined && rootRef.current) {
        for (const row of rootRef.current.querySelectorAll<HTMLElement>("[data-block]")) {
          const r = row.getBoundingClientRect();
          if (r.top + r.height / 2 < clientY) afterId = row.dataset.block;
        }
        afterId ??= blocksRef.current[0]?.id;
      }
      void addImages(files, afterId);
    },
    insertBlock: () => {
      const list = blocksRef.current;
      const at = active ? list.findIndex((b) => b.id === active) : list.length - 1;
      const here = list[at];
      if (here && at > 0 && here.kind === "p" && here.text === "") {
        update(replace(list, here.id, { ...here, text: "/" }), "struct", { id: here.id, from: 1 });
        setSlash({ id: here.id, from: 0, query: "", index: 0 });
        return;
      }
      const fresh = block("p", "/");
      update([...list.slice(0, at + 1), fresh, ...list.slice(at + 1)], "struct", {
        id: fresh.id,
        from: 1,
      });
      setSlash({ id: fresh.id, from: 0, query: "", index: 0 });
    },
  }));

  // --- Choosing a block kind ---

  const applyChoice = (b: Block, choice: BlockChoice, textNow: string) => {
    const list = blocksRef.current;
    const i = list.findIndex((x) => x.id === b.id);
    if (i === -1) return;
    setSlash(null);
    setMenu(null);
    if (choice.kind === "image") {
      if (textNow !== b.text) update(replace(list, b.id, { ...b, text: textNow }), "struct");
      imageTarget.current = b.id;
      fileRef.current?.click();
      return;
    }
    if (choice.kind === "divider") {
      const line = block("divider");
      if (textNow === "" && i > 0) {
        const after = list[i + 1];
        const p = after && hasText(after) ? after : block("p");
        const next = [...list.slice(0, i), line, ...(p === after ? [] : [p]), ...list.slice(i + 1)];
        update(next, "struct", { id: p.id, from: 0 });
      } else {
        const p = block("p");
        const next = [...list.slice(0, i), { ...b, text: textNow }, line, p, ...list.slice(i + 1)];
        update(next, "struct", { id: p.id, from: 0 });
      }
      return;
    }
    const changed: Block = {
      ...b,
      kind: choice.kind,
      text: textNow,
      indent: isList({ kind: choice.kind }) ? b.indent : 0,
      checked: choice.kind === "check" ? (b.checked ?? false) : undefined,
      start: undefined,
      callout: choice.kind === "callout" ? choice.callout : undefined,
      lang: choice.kind === "code" ? b.lang : undefined,
    };
    update(replace(list, b.id, changed), "struct", {
      id: b.id,
      from: slash?.id === b.id ? slash.from : textNow.length,
    });
  };

  // --- Typing ---

  const onText = (b: Block, value: string, area: HTMLTextAreaElement) => {
    const caret = area.selectionStart;
    const list = blocksRef.current;
    if (b.kind === "p" || b.kind === "bullet") {
      const sc = shortcutAt(value);
      if (sc && caret === sc.length && (b.kind === "p" || sc.kind === "check")) {
        const rest = value.slice(sc.length);
        const i = list.findIndex((x) => x.id === b.id);
        if (sc.kind === "divider") {
          const p = block("p", rest);
          const next = [
            ...list.slice(0, i),
            { ...b, kind: "divider" as const, text: "" },
            p,
            ...list.slice(i + 1),
          ];
          update(next, "struct", { id: p.id, from: 0 });
        } else {
          update(
            replace(list, b.id, {
              ...b,
              kind: sc.kind,
              text: rest,
              checked: sc.kind === "check" ? (sc.checked ?? false) : undefined,
              start: sc.start,
            }),
            "struct",
            { id: b.id, from: 0 },
          );
        }
        setSlash(null);
        return;
      }
    }
    update(replace(list, b.id, { ...b, text: value }), "type");
    // "/" at a word's start opens the block menu; what follows it filters.
    const typedSlash =
      value.length === b.text.length + 1 &&
      value[caret - 1] === "/" &&
      (caret === 1 || /\s/.test(value[caret - 2] ?? ""));
    if (typedSlash && b.kind !== "code") {
      setSlash({ id: b.id, from: caret - 1, query: "", index: 0 });
    } else if (slash?.id === b.id) {
      const query = value.slice(slash.from + 1, caret);
      const gone =
        caret <= slash.from ||
        value[slash.from] !== "/" ||
        query.includes("\n") ||
        query.length > 24 ||
        (query.endsWith(" ") && matchChoices(query).length === 0);
      setSlash(gone ? null : { ...slash, query, index: 0 });
    }
  };

  const wrapSelection = (b: Block, area: HTMLTextAreaElement, mark: string) => {
    const r = toggleMark(area.value, area.selectionStart, area.selectionEnd, mark);
    update(replace(blocksRef.current, b.id, { ...b, text: r.text }), "struct", {
      id: b.id,
      from: r.from,
      to: r.to,
    });
  };

  /** Colours (or highlights) the words chosen in `b`, or takes the colour off. */
  const colorText = (
    b: Block,
    from: number,
    to: number,
    bg: boolean,
    color: TextColor | undefined,
    keepFocus = true,
  ) => {
    const r = setColor(b.text, from, to, bg, color);
    if (r.text === b.text) return;
    update(
      replace(blocksRef.current, b.id, { ...b, text: r.text }),
      "struct",
      keepFocus ? { id: b.id, from: r.from, to: r.to } : undefined,
    );
  };

  const openLinkEdit = (b: Block, area: HTMLTextAreaElement) => {
    const { selectionStart: from, selectionEnd: to, value } = area;
    const chosen = value.slice(from, to);
    setLinkEdit({ id: b.id, from, to, url: isWebUrl(chosen) ? chosen : "" });
  };

  const applyLink = (url: string) => {
    const edit = linkEdit;
    setLinkEdit(null);
    if (!edit) return;
    const b = blocksRef.current.find((x) => x.id === edit.id);
    if (!b) return;
    let href = url.trim();
    if (!href) return focusAt(b.id, edit.from, edit.to);
    if (!/^[a-z][a-z0-9+.-]*:/i.test(href)) href = `https://${href}`;
    const label = b.text.slice(edit.from, edit.to) || href;
    const piece = label === href && !edit.to ? href : `[${label}](${href})`;
    const text = b.text.slice(0, edit.from) + piece + b.text.slice(edit.to);
    update(replace(blocksRef.current, b.id, { ...b, text }), "struct", {
      id: b.id,
      from: edit.from + piece.length,
    });
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>, b: Block) => {
    const area = e.currentTarget;
    const { selectionStart: from, selectionEnd: to, value } = area;
    const list = blocksRef.current;
    const i = list.findIndex((x) => x.id === b.id);
    const mod = e.metaKey || e.ctrlKey;

    if (slash?.id === b.id) {
      const found = matchChoices(slash.query);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const n = found.length || 1;
        setSlash({ ...slash, index: (slash.index + (e.key === "ArrowDown" ? 1 : -1) + n) % n });
        return;
      }
      if ((e.key === "Enter" || e.key === "Tab") && found.length) {
        e.preventDefault();
        const choice = found[Math.min(slash.index, found.length - 1)];
        const textNow =
          value.slice(0, slash.from) + value.slice(slash.from + 1 + slash.query.length);
        if (choice) applyChoice(b, choice, textNow);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setSlash(null);
        return;
      }
    }

    if (mod && !e.altKey) {
      const k = e.key.toLowerCase();
      const mark =
        !e.shiftKey && k === "b"
          ? "**"
          : !e.shiftKey && k === "i"
            ? "*"
            : !e.shiftKey && k === "e"
              ? "`"
              : e.shiftKey && (k === "x" || k === "s")
                ? "~~"
                : e.shiftKey && k === "h"
                  ? "=="
                  : undefined;
      if (mark && b.kind !== "code") {
        e.preventDefault();
        e.stopPropagation();
        wrapSelection(b, area, mark);
        return;
      }
      if (k === "k" && !e.shiftKey && b.kind !== "code") {
        // The note's link, not the command palette.
        e.preventDefault();
        e.stopPropagation();
        openLinkEdit(b, area);
        return;
      }
    }

    if (e.key === "Enter" && !e.altKey) {
      const multi = b.kind === "code" || b.kind === "callout";
      if (multi && !mod) {
        // Enter on an empty last line (or Cmd+Enter) leaves the block.
        const atEnd = from === value.length && to === from;
        if (!(atEnd && (value === "" || value.endsWith("\n")))) return;
        e.preventDefault();
        if (value === "" && b.kind === "callout") {
          update(replace(list, b.id, { ...b, kind: "p", callout: undefined }), "struct", {
            id: b.id,
            from: 0,
          });
          return;
        }
        const p = block("p");
        const trimmed = { ...b, text: value.replace(/\n$/, "") };
        update([...list.slice(0, i), trimmed, p, ...list.slice(i + 1)], "struct", {
          id: p.id,
          from: 0,
        });
        return;
      }
      e.preventDefault();
      if (multi) {
        const p = block("p");
        update([...list.slice(0, i + 1), p, ...list.slice(i + 1)], "struct", { id: p.id, from: 0 });
        return;
      }
      // An empty list item or quote ends it: a step out, then plain text.
      if (value === "" && b.kind !== "p" && i > 0) {
        const changed: Block =
          isList(b) && b.indent > 0
            ? { ...b, indent: b.indent - 1 }
            : { ...b, kind: "p", indent: 0, checked: undefined };
        update(replace(list, b.id, changed), "struct", { id: b.id, from: 0 });
        return;
      }
      // At the very start of a line with words, a new line goes above it.
      if (from === 0 && to === 0 && value !== "") {
        const p = block(isList(b) ? b.kind : "p", "", { indent: isList(b) ? b.indent : 0 });
        update([...list.slice(0, i), p, ...list.slice(i)], "struct", { id: b.id, from: 0 });
        return;
      }
      const keepKind = isList(b);
      const fresh = block(keepKind ? b.kind : "p", value.slice(to), {
        indent: keepKind ? b.indent : 0,
        ...(b.kind === "check" ? { checked: false } : {}),
      });
      const cut = { ...b, text: value.slice(0, from) };
      update([...list.slice(0, i), cut, fresh, ...list.slice(i + 1)], "struct", {
        id: fresh.id,
        from: 0,
      });
      return;
    }

    if (e.key === "Backspace" && from === 0 && to === 0 && !mod && !e.altKey) {
      if (b.kind !== "p") {
        e.preventDefault();
        const changed: Block =
          isList(b) && b.indent > 0
            ? { ...b, indent: b.indent - 1 }
            : {
                ...b,
                kind: "p",
                indent: 0,
                checked: undefined,
                callout: undefined,
                lang: undefined,
              };
        update(replace(list, b.id, changed), "struct", { id: b.id, from: 0 });
        return;
      }
      const prev = list[i - 1];
      if (!prev) return;
      e.preventDefault();
      if (!hasText(prev)) {
        if (value === "") {
          update(
            list.filter((x) => x.id !== b.id),
            "struct",
            { id: prev.id, from: 0 },
          );
        } else focusAt(prev.id, 0);
        return;
      }
      const merged = { ...prev, text: prev.text + value };
      update(
        list.filter((x) => x.id !== b.id).map((x) => (x.id === prev.id ? merged : x)),
        "struct",
        { id: prev.id, from: prev.text.length },
      );
      return;
    }

    if (e.key === "Delete" && from === value.length && to === from && !mod) {
      const next = list[i + 1];
      if (!next) return;
      e.preventDefault();
      if (!hasText(next)) {
        if (next.kind === "divider")
          update(
            list.filter((x) => x.id !== next.id),
            "struct",
            { id: b.id, from },
          );
        else focusAt(next.id, 0);
        return;
      }
      const merged = { ...b, text: value + next.text };
      update(
        list.filter((x) => x.id !== next.id).map((x) => (x.id === b.id ? merged : x)),
        "struct",
        { id: b.id, from },
      );
      return;
    }

    if (e.key === "Tab" && !mod && !e.altKey) {
      e.preventDefault();
      if (b.kind === "code") {
        const text = `${value.slice(0, from)}  ${value.slice(to)}`;
        update(replace(list, b.id, { ...b, text }), "type", { id: b.id, from: from + 2 });
        return;
      }
      if (!isList(b)) return;
      const prev = list[i - 1];
      const most = prev && isList(prev) ? Math.min(MAX_INDENT, prev.indent + 1) : 0;
      const indent = e.shiftKey ? Math.max(0, b.indent - 1) : Math.min(most, b.indent + 1);
      if (indent !== b.indent)
        update(replace(list, b.id, { ...b, indent }), "struct", { id: b.id, from, to });
      return;
    }

    if (e.shiftKey || mod || e.altKey) return;
    if (e.key === "ArrowUp" && onFirstLine(area) && goTo(i - 1, "end")) e.preventDefault();
    else if (e.key === "ArrowDown" && onLastLine(area) && goTo(i + 1, "start")) e.preventDefault();
    else if (e.key === "ArrowLeft" && from === 0 && to === 0 && goTo(i - 1, "end"))
      e.preventDefault();
    else if (e.key === "ArrowRight" && from === value.length && to === from && goTo(i + 1, "start"))
      e.preventDefault();
    else if (e.key === "Escape") {
      e.preventDefault();
      area.blur();
      setActive(null);
    }
  };

  const onPaste = (e: ClipboardEvent<HTMLTextAreaElement>, b: Block) => {
    const files = [...e.clipboardData.files].filter((f) => f.type.startsWith("image/"));
    if (files.length) {
      e.preventDefault();
      void addImages(files, b.id);
      return;
    }
    const pasted = e.clipboardData.getData("text/plain");
    if (!pasted) return;
    const area = e.currentTarget;
    const { selectionStart: from, selectionEnd: to, value } = area;
    // A link pasted over words links them.
    if (from !== to && isWebUrl(pasted) && b.kind !== "code") {
      e.preventDefault();
      const piece = `[${value.slice(from, to)}](${pasted.trim()})`;
      update(
        replace(blocksRef.current, b.id, {
          ...b,
          text: value.slice(0, from) + piece + value.slice(to),
        }),
        "struct",
        { id: b.id, from: from + piece.length },
      );
      return;
    }
    if (!pasted.includes("\n") || b.kind === "code" || b.kind === "callout") return;
    // Several lines become blocks of their own.
    e.preventDefault();
    const list = blocksRef.current;
    const i = list.findIndex((x) => x.id === b.id);
    const incoming = parseBlocks(pasted.replace(/\r\n?/g, "\n"));
    const before = value.slice(0, from);
    const after = value.slice(to);
    const first = incoming[0];
    let head: Block[];
    let rest: Block[];
    if (first && first.kind === "p") {
      head = [{ ...b, text: before + first.text }];
      rest = incoming.slice(1);
    } else {
      head = before || b.kind !== "p" || i === 0 ? [{ ...b, text: before }] : [];
      rest = incoming;
    }
    let last = rest[rest.length - 1] ?? head[0];
    if (last && !hasText(last)) {
      last = block("p");
      rest = [...rest, last];
    }
    if (!last) return;
    const caret = last.text.length;
    const tailBlock = { ...last, text: last.text + after };
    const merged = [...head, ...rest].map((x) => (x.id === last?.id ? tailBlock : x));
    update([...list.slice(0, i), ...merged, ...list.slice(i + 1)], "struct", {
      id: tailBlock.id,
      from: caret,
    });
  };

  // --- Pictures and dividers: selected, not typed in ---

  const onBlockKey = (e: KeyboardEvent<HTMLElement>, b: Block) => {
    const list = blocksRef.current;
    const i = list.findIndex((x) => x.id === b.id);
    if (e.key === "Backspace" || e.key === "Delete") {
      e.preventDefault();
      const rest = list.filter((x) => x.id !== b.id);
      const near = rest[Math.max(0, i - 1)];
      if (!near) {
        const p = block("p");
        update([p], "struct", { id: p.id, from: 0 });
      } else update(rest, "struct", { id: near.id, from: hasText(near) ? near.text.length : 0 });
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (b.kind === "image" && (e.metaKey || e.ctrlKey)) return onOpenImage(b.image?.id ?? "");
      const p = block("p");
      update([...list.slice(0, i + 1), p, ...list.slice(i + 1)], "struct", { id: p.id, from: 0 });
      return;
    }
    if ((e.key === "ArrowUp" || e.key === "ArrowLeft") && goTo(i - 1, "end")) e.preventDefault();
    if ((e.key === "ArrowDown" || e.key === "ArrowRight") && goTo(i + 1, "start"))
      e.preventDefault();
    if (e.key === "Escape") {
      e.currentTarget.blur();
      setActive(null);
    }
  };

  // --- The handle: drag to move, click for the block's menu ---

  const startHandle = (e: ReactPointerEvent<HTMLButtonElement>, b: Block) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moving = false;
    let at = -1;
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      if (!moving && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 4) return;
      moving = true;
      const rows = [...(rootRef.current?.querySelectorAll<HTMLElement>("[data-block]") ?? [])];
      at = rows.length;
      for (let k = 0; k < rows.length; k++) {
        const r = rows[k]?.getBoundingClientRect();
        if (r && ev.clientY < r.top + r.height / 2) {
          at = k;
          break;
        }
      }
      setDrag({ id: b.id, at });
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      setDrag(null);
      if (!moving) {
        setMenu((m) => (m === b.id ? null : b.id));
        return;
      }
      const list = blocksRef.current;
      const from = list.findIndex((x) => x.id === b.id);
      if (from === -1 || at === -1 || at === from || at === from + 1) return;
      const without = list.filter((x) => x.id !== b.id);
      const to = at > from ? at - 1 : at;
      update([...without.slice(0, to), b, ...without.slice(to)], "struct");
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };

  const blockAction = (b: Block, action: "duplicate" | "up" | "down" | "delete") => {
    setMenu(null);
    const list = blocksRef.current;
    const i = list.findIndex((x) => x.id === b.id);
    if (action === "duplicate") {
      const copy = { ...b, id: block("p").id };
      update([...list.slice(0, i + 1), copy, ...list.slice(i + 1)], "struct", {
        id: copy.id,
        from: hasText(copy) ? copy.text.length : 0,
      });
    } else if (action === "delete") {
      const rest = list.filter((x) => x.id !== b.id);
      update(rest.length ? rest : [block("p")], "struct");
    } else {
      const j = action === "up" ? i - 1 : i + 1;
      const other = list[j];
      if (!other) return;
      const next = [...list];
      next[i] = other;
      next[j] = b;
      update(next, "struct");
    }
  };

  // The block menu closes on a click anywhere else.
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (!(e.target as Element | null)?.closest?.(".nb-menu, .nb-grip")) setMenu(null);
    };
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [menu]);

  // --- Where the floating bits go ---

  const floatAt = (id: string, at: number): { top: number; left: number; lineH: number } | null => {
    const area = areas.current.get(id);
    const root = rootRef.current;
    if (!area || !root) return null;
    const c = caretCoords(area, at);
    const a = area.getBoundingClientRect();
    const r = root.getBoundingClientRect();
    return {
      top: a.top - r.top + c.top,
      left: Math.max(0, Math.min(a.left - r.left + c.left, r.width - 220)),
      lineH: c.height,
    };
  };

  const slashPos = slash && active === slash.id ? floatAt(slash.id, slash.from) : null;
  const showBar = !!sel && sel.from !== sel.to && active === sel.id && !slash && !linkEdit;
  const barPos = showBar && sel ? floatAt(sel.id, sel.from) : null;
  const linkPos = linkEdit ? floatAt(linkEdit.id, linkEdit.from) : null;
  const activeBlock = blocks.find((b) => b.id === active);

  // --- Drawing ---

  const placeholder = (b: Block, i: number) =>
    i === 0 && b.kind === "p"
      ? t("notepad.untitled")
      : b.kind === "p"
        ? t("notepad.placeholder")
        : t(PLACEHOLDER[b.kind] ?? "notepad.placeholder");

  const renderBody = (b: Block, i: number): ReactNode => {
    if (b.kind === "divider") {
      return (
        <button
          type="button"
          className="nb-hr"
          data-focus
          aria-label={t("notepad.block.divider")}
          onKeyDown={(e) => onBlockKey(e, b)}
          onFocus={() => setActive(b.id)}
        >
          <span className="nb-hr-line" />
        </button>
      );
    }
    if (b.kind === "image") {
      return (
        <ImageBlock
          b={b}
          img={resolveImage(b.image?.id ?? "")}
          selected={active === b.id}
          onSelect={() => setActive(b.id)}
          onKey={(e) => onBlockKey(e, b)}
          onOpen={() => onOpenImage(b.image?.id ?? "")}
          onCaption={(text) => update(replace(blocksRef.current, b.id, { ...b, text }), "type")}
          onCaptionEnter={() => {
            const list = blocksRef.current;
            const at = list.findIndex((x) => x.id === b.id);
            const p = block("p");
            update([...list.slice(0, at + 1), p, ...list.slice(at + 1)], "struct", {
              id: p.id,
              from: 0,
            });
          }}
          onWidth={(width) =>
            update(
              replace(blocksRef.current, b.id, {
                ...b,
                image: { id: b.image?.id ?? "", ...(width ? { width } : {}) },
              }),
              "struct",
            )
          }
        />
      );
    }
    const editing = active === b.id;
    const titleRow = i === 0 && b.kind === "p";
    const text = editing ? (
      <AutoText
        areaRef={(el) => {
          if (el) areas.current.set(b.id, el);
          else areas.current.delete(b.id);
        }}
        className={titleRow ? "nb-title" : undefined}
        value={b.text}
        placeholder={placeholder(b, i)}
        aria-label={t("notepad.title")}
        onChange={(e) => onText(b, e.target.value, e.currentTarget)}
        onKeyDown={(e) => onKey(e, b)}
        onPaste={(e) => onPaste(e, b)}
        onSelect={(e) =>
          setSel({
            id: b.id,
            from: e.currentTarget.selectionStart,
            to: e.currentTarget.selectionEnd,
          })
        }
        onFocus={() => setActive(b.id)}
        onBlur={(e) => {
          const to = e.relatedTarget as Node | null;
          if (to && rootRef.current?.contains(to)) return;
          // Leaving the editor: the block is drawn again, unless a floating bit took the focus.
          requestAnimationFrame(() => {
            if (rootRef.current?.contains(document.activeElement)) return;
            setActive((a) => (a === b.id ? null : a));
            setSlash(null);
            setSel(null);
          });
        }}
      />
    ) : (
      // biome-ignore lint/a11y/noStaticElementInteractions: a click puts the caret where it landed
      <div
        className={`nb-text nb-view${titleRow ? " nb-title" : ""}${b.text === "" ? " empty" : ""}`}
        data-ph={titleRow ? t("notepad.untitled") : undefined}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          const at = offsetAtPoint(e.clientX, e.clientY, e.currentTarget);
          focusAt(b.id, at ?? b.text.length);
        }}
      >
        {b.kind === "code" ? (
          <code data-at={0}>{b.text || "​"}</code>
        ) : b.text === "" ? (
          "​"
        ) : (
          renderInline(parseInline(b.text), inline)
        )}
      </div>
    );
    if (b.kind === "callout") {
      const kind = b.callout ?? "note";
      const Icon = CALLOUT_ICON[kind];
      return (
        <div className={`nb-callout ${kind}`}>
          <button
            type="button"
            className="nb-callout-icon"
            title={t("notepad.callout.change")}
            aria-label={t("notepad.callout.change")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const next = CALLOUT_KINDS[(CALLOUT_KINDS.indexOf(kind) + 1) % CALLOUT_KINDS.length];
              update(replace(blocksRef.current, b.id, { ...b, callout: next }), "struct");
            }}
          >
            <Icon size={16} aria-hidden />
          </button>
          {text}
        </div>
      );
    }
    if (b.kind === "code") {
      return (
        <div className="nb-code">
          {b.lang && <span className="nb-lang">{b.lang}</span>}
          {text}
        </div>
      );
    }
    if (isList(b)) {
      const mark =
        b.kind === "bullet" ? (
          <span className="nb-mark bullet" aria-hidden>
            {BULLETS[b.indent % BULLETS.length]}
          </span>
        ) : b.kind === "number" ? (
          <span className="nb-mark number" aria-hidden>
            {numbers.get(b.id) ?? 1}.
          </span>
        ) : (
          <span className="nb-mark">
            <span className="nb-check">
              <input
                type="checkbox"
                checked={!!b.checked}
                aria-label={t("notepad.ph.check")}
                className="nb-box"
                onMouseDown={(e) => e.preventDefault()}
                onChange={() =>
                  update(replace(blocksRef.current, b.id, { ...b, checked: !b.checked }), "struct")
                }
              />
              {b.checked && <LuCheck size={11} aria-hidden strokeWidth={3} />}
            </span>
          </span>
        );
      return (
        <div className={`nb-item${b.checked ? " done" : ""}`}>
          {mark}
          {text}
        </div>
      );
    }
    return text;
  };

  const dropLine = (k: number) =>
    drag && drag.at === k ? <div className="nb-drop" aria-hidden key={`drop${k}`} /> : null;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: Undo and Redo for the whole note
    <div
      ref={rootRef}
      className={`note-editor${drag ? " dragging" : ""}`}
      onKeyDown={(e) => {
        const mod = e.metaKey || e.ctrlKey;
        if (!mod || e.altKey) return;
        const k = e.key.toLowerCase();
        if (k === "z" || k === "y") {
          // Typing goes into the history as it happens, so Undo is the note's own.
          e.preventDefault();
          e.stopPropagation();
          if (k === "y" || e.shiftKey) restore(future.current, past.current);
          else restore(past.current, future.current);
        }
      }}
    >
      {blocks.map((b, i) => (
        <div key={b.id} style={{ display: "contents" }}>
          {dropLine(i)}
          <div
            data-block={b.id}
            className={`nb nb-k-${b.kind}${active === b.id ? " active" : ""}${drag?.id === b.id ? " lifted" : ""}${menu === b.id ? " menu-open" : ""}`}
            style={{ ["--indent" as string]: b.indent }}
          >
            <div className="nb-gutter">
              <button
                type="button"
                className="nb-add"
                title={t("notepad.addBelow")}
                aria-label={t("notepad.addBelow")}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  const list = blocksRef.current;
                  const at = list.findIndex((x) => x.id === b.id);
                  const fresh = block("p", "/");
                  update([...list.slice(0, at + 1), fresh, ...list.slice(at + 1)], "struct", {
                    id: fresh.id,
                    from: 1,
                  });
                  setSlash({ id: fresh.id, from: 0, query: "", index: 0 });
                }}
              >
                <LuPlus size={15} aria-hidden />
              </button>
              <button
                type="button"
                className="nb-grip"
                title={t("notepad.handle")}
                aria-label={t("notepad.handle")}
                aria-haspopup="menu"
                aria-expanded={menu === b.id}
                onPointerDown={(e) => startHandle(e, b)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    setMenu((m) => (m === b.id ? null : b.id));
                  }
                }}
              >
                <LuGripVertical size={15} aria-hidden />
              </button>
            </div>
            {renderBody(b, i)}
            {menu === b.id && (
              <BlockMenu
                b={b}
                first={i === 0}
                last={i === blocks.length - 1}
                onTurn={(c) => applyChoice(b, c, b.text)}
                onAction={(a) => blockAction(b, a)}
                onColor={(bg, color) => {
                  setMenu(null);
                  colorText(b, 0, b.text.length, bg, color, false);
                }}
                onClose={() => setMenu(null)}
              />
            )}
          </div>
        </div>
      ))}
      {dropLine(blocks.length)}
      {/* Space below the last block: a click there writes on. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a click below the note writes on at its end */}
      <div
        className="nb-tail"
        onMouseDown={(e) => {
          e.preventDefault();
          const list = blocksRef.current;
          const last = list[list.length - 1];
          if (last && last.kind === "p" && last.text === "" && list.length > 1)
            return focusAt(last.id, 0);
          if (last && hasText(last) && last.kind === "p" && list.length === 1)
            return focusAt(last.id, last.text.length);
          const p = block("p");
          update([...list, p], "struct", { id: p.id, from: 0 });
        }}
      />

      {slash && slashPos && activeBlock && (
        <SlashMenu
          top={slashPos.top + slashPos.lineH + 4}
          left={slashPos.left}
          query={slash.query}
          index={slash.index}
          onHover={(index) => setSlash({ ...slash, index })}
          onPick={(c) => {
            const v = activeBlock.text;
            applyChoice(
              activeBlock,
              c,
              v.slice(0, slash.from) + v.slice(slash.from + 1 + slash.query.length),
            );
          }}
        />
      )}

      {showBar && barPos && sel && activeBlock && activeBlock.kind !== "code" && (
        <div
          className="nb-bar"
          role="toolbar"
          aria-label={t("notepad.format")}
          style={{ top: Math.max(0, barPos.top - 40), left: barPos.left }}
        >
          {(
            [
              ["**", LuBold, "bold", "⌘B"],
              ["*", LuItalic, "italic", "⌘I"],
              ["~~", LuStrikethrough, "strike", "⇧⌘X"],
              ["`", LuCodeXml, "code", "⌘E"],
              ["==", LuHighlighter, "mark", "⇧⌘H"],
            ] as const
          ).map(([mark, Icon, name, keys]) => (
            <button
              key={name}
              type="button"
              title={`${t(`notepad.fmt.${name}`)}  ${keys}`}
              aria-label={t(`notepad.fmt.${name}`)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const area = areas.current.get(activeBlock.id);
                if (area) wrapSelection(activeBlock, area, mark);
              }}
            >
              <Icon size={14} aria-hidden />
            </button>
          ))}
          <button
            type="button"
            title={t("notepad.color.title")}
            aria-label={t("notepad.color.title")}
            aria-expanded={colorFor === `${sel.id}:${sel.from}:${sel.to}`}
            className={colorFor === `${sel.id}:${sel.from}:${sel.to}` ? "on" : undefined}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const key = `${sel.id}:${sel.from}:${sel.to}`;
              setColorFor((k) => (k === key ? undefined : key));
            }}
          >
            <LuBaseline size={14} aria-hidden />
          </button>
          <span className="nb-bar-sep" />
          <button
            type="button"
            title={`${t("notepad.fmt.link")}  ⌘K`}
            aria-label={t("notepad.fmt.link")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              const area = areas.current.get(activeBlock.id);
              if (area) openLinkEdit(activeBlock, area);
            }}
          >
            <LuLink size={14} aria-hidden />
          </button>
          {colorFor === `${sel.id}:${sel.from}:${sel.to}` && (
            <div className="nb-pop nb-colors-pop">
              <ColorPicker
                onPick={(bg, color) => {
                  setColorFor(undefined);
                  colorText(activeBlock, sel.from, sel.to, bg, color);
                }}
              />
            </div>
          )}
        </div>
      )}

      {linkEdit && linkPos && (
        <LinkBox
          top={linkPos.top + linkPos.lineH + 4}
          left={linkPos.left}
          initial={linkEdit.url}
          onApply={applyLink}
          onCancel={() => {
            const edit = linkEdit;
            setLinkEdit(null);
            focusAt(edit.id, edit.from, edit.to);
          }}
        />
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          const target = imageTarget.current;
          imageTarget.current = undefined;
          void addImages(files, target);
        }}
      />
    </div>
  );
}

// --- The floating pieces ----------------------------------------------------------

function SlashMenu({
  top,
  left,
  query,
  index,
  onHover,
  onPick,
}: {
  top: number;
  left: number;
  query: string;
  index: number;
  onHover: (i: number) => void;
  onPick: (c: BlockChoice) => void;
}) {
  const found = matchChoices(query);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-i="${index}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [index]);
  return (
    <div
      ref={listRef}
      className="nb-pop nb-slash"
      role="listbox"
      aria-label={t("notepad.slash.title")}
      style={{ top, left }}
      onMouseDown={(e) => e.preventDefault()}
    >
      <div className="nb-pop-head">{t("notepad.slash.title")}</div>
      {found.length === 0 && <div className="nb-pop-empty">{t("notepad.slash.empty")}</div>}
      {found.map((c, i) => (
        <button
          key={c.id}
          type="button"
          role="option"
          aria-selected={i === index}
          data-i={i}
          className={i === index ? "on" : undefined}
          onMouseEnter={() => onHover(i)}
          onClick={() => onPick(c)}
        >
          <span className={`nb-pop-icon ${c.callout ?? ""}`}>
            <c.icon size={16} aria-hidden />
          </span>
          <span className="nb-pop-label">{choiceLabel(c)}</span>
          {c.hint && <kbd>{c.hint}</kbd>}
        </button>
      ))}
    </div>
  );
}

/**
 * Swatches for the words' colour and for a highlight behind them, each row
 * led by "none", which takes that kind of colour off.
 */
function ColorPicker({ onPick }: { onPick: (bg: boolean, color: TextColor | undefined) => void }) {
  return (
    <div className="nb-colors">
      {([false, true] as const).map((bg) => (
        <div key={String(bg)} className="nb-colors-row">
          <div className="nb-pop-head">
            {bg ? t("notepad.color.highlight") : t("notepad.color.text")}
          </div>
          <div className="nb-swatches">
            {[undefined, ...TEXT_COLORS].map((c) => {
              const name = c ? t(`notepad.color.${c}` as MessageKey) : t("notepad.color.none");
              return (
                <button
                  key={c ?? "none"}
                  type="button"
                  className={`nb-swatch${bg ? " bg" : ""}${c ? ` nb-${bg ? "bg" : "fg"}-${c}` : " none"}`}
                  title={name}
                  aria-label={`${bg ? t("notepad.color.highlight") : t("notepad.color.text")}: ${name}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onPick(bg, c)}
                >
                  A
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function BlockMenu({
  b,
  first,
  last,
  onTurn,
  onAction,
  onColor,
  onClose,
}: {
  b: Block;
  first: boolean;
  last: boolean;
  onTurn: (c: BlockChoice) => void;
  onAction: (a: "duplicate" | "up" | "down" | "delete") => void;
  onColor: (bg: boolean, color: TextColor | undefined) => void;
  onClose: () => void;
}) {
  const turnable = hasText(b);
  const current = (c: BlockChoice) =>
    c.kind === b.kind && (c.kind !== "callout" || c.callout === b.callout);
  return (
    <div
      className="nb-pop nb-menu"
      role="menu"
      aria-label={t("notepad.menu.title")}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      {turnable && (
        <>
          <div className="nb-pop-head">{t("notepad.menu.turnInto")}</div>
          {CHOICES.filter((c) => c.kind !== "image" && c.kind !== "divider").map((c) => (
            <button
              key={c.id}
              type="button"
              role="menuitem"
              className={current(c) ? "on" : undefined}
              onClick={() => onTurn(c)}
            >
              <span className={`nb-pop-icon ${c.callout ?? ""}`}>
                <c.icon size={16} aria-hidden />
              </span>
              <span className="nb-pop-label">{choiceLabel(c)}</span>
              {current(c) && <LuCheck size={14} aria-hidden />}
            </button>
          ))}
          {b.text.trim() !== "" && b.kind !== "code" && (
            <>
              <div className="nb-pop-sep" />
              <ColorPicker onPick={onColor} />
            </>
          )}
          <div className="nb-pop-sep" />
        </>
      )}
      <button type="button" role="menuitem" onClick={() => onAction("duplicate")}>
        <span className="nb-pop-icon">
          <LuCopy size={15} aria-hidden />
        </span>
        <span className="nb-pop-label">{t("notepad.menu.duplicate")}</span>
      </button>
      <button type="button" role="menuitem" disabled={first} onClick={() => onAction("up")}>
        <span className="nb-pop-icon">
          <LuArrowUp size={15} aria-hidden />
        </span>
        <span className="nb-pop-label">{t("notepad.menu.up")}</span>
      </button>
      <button type="button" role="menuitem" disabled={last} onClick={() => onAction("down")}>
        <span className="nb-pop-icon">
          <LuArrowDown size={15} aria-hidden />
        </span>
        <span className="nb-pop-label">{t("notepad.menu.down")}</span>
      </button>
      <button type="button" role="menuitem" className="danger" onClick={() => onAction("delete")}>
        <span className="nb-pop-icon">
          <LuTrash2 size={15} aria-hidden />
        </span>
        <span className="nb-pop-label">{t("notepad.menu.delete")}</span>
      </button>
    </div>
  );
}

function LinkBox({
  top,
  left,
  initial,
  onApply,
  onCancel,
}: {
  top: number;
  left: number;
  initial: string;
  onApply: (url: string) => void;
  onCancel: () => void;
}) {
  const [url, setUrl] = useState(initial);
  return (
    <div className="nb-pop nb-linkbox" style={{ top, left }}>
      <LuLink size={14} aria-hidden />
      <input
        // biome-ignore lint/a11y/noAutofocus: opened to type a link into
        autoFocus
        value={url}
        placeholder={t("notepad.link.placeholder")}
        aria-label={t("notepad.fmt.link")}
        onChange={(e) => setUrl(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            e.preventDefault();
            onApply(url);
          }
          if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
        onBlur={(e) => {
          if (!e.currentTarget.parentElement?.contains(e.relatedTarget as Node | null)) onCancel();
        }}
      />
      <button
        type="button"
        title={t("notepad.link.apply")}
        aria-label={t("notepad.link.apply")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onApply(url)}
      >
        <LuCornerDownLeft size={14} aria-hidden />
      </button>
    </div>
  );
}

function ImageBlock({
  b,
  img,
  selected,
  onSelect,
  onKey,
  onOpen,
  onCaption,
  onCaptionEnter,
  onWidth,
}: {
  b: Block;
  img: NoteImage | undefined;
  selected: boolean;
  onSelect: () => void;
  onKey: (e: KeyboardEvent<HTMLElement>) => void;
  onOpen: () => void;
  onCaption: (text: string) => void;
  onCaptionEnter: () => void;
  onWidth: (width: number | undefined) => void;
}) {
  const url = useImageUrl(img);
  const [dragW, setDragW] = useState<number>();
  const picRef = useRef<HTMLDivElement>(null);
  const width = dragW ?? b.image?.width;

  const startResize = (e: ReactPointerEvent<HTMLDivElement>, side: 1 | -1) => {
    const pic = picRef.current;
    const room = pic?.parentElement?.clientWidth;
    if (!pic || !room) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const x0 = e.clientX;
    const w0 = pic.getBoundingClientRect().width;
    let w = w0;
    const target = e.currentTarget;
    const move = (ev: PointerEvent) => {
      w = Math.round(Math.max(80, Math.min(room, w0 + (ev.clientX - x0) * side)));
      setDragW(w);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      setDragW(undefined);
      onWidth(w >= room - 4 ? undefined : w);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
  };

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a picture is selected like a block, deleted with Backspace
    <div
      className={`nb-figure${selected ? " on" : ""}`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: focusable, so the keys reach it
      tabIndex={0}
      data-focus
      onKeyDown={onKey}
      onFocus={onSelect}
    >
      <div ref={picRef} className="nb-pic" style={width ? { width } : undefined}>
        {url ? (
          // biome-ignore lint/a11y/useKeyWithClickEvents: ⌘Enter and the button below do the same
          <img
            src={url}
            alt={b.text || t("notepad.img.alt")}
            title={t("notepad.img.open")}
            draggable={false}
            onClick={onOpen}
          />
        ) : url === null ? (
          <div className="nb-pic-gone">
            <LuImageOff size={20} aria-hidden />
            <span>{t("notepad.img.missing")}</span>
          </div>
        ) : (
          <span
            className="pd-skel nb-pic-wait"
            role="status"
            aria-label={t("notepad.img.loading")}
          />
        )}
        {url && (
          <>
            {/* biome-ignore lint/a11y/noStaticElementInteractions: a drag handle; the picture's width */}
            <div
              className="nb-resize l"
              title={t("notepad.img.resize")}
              onPointerDown={(e) => startResize(e, -1)}
              onDoubleClick={() => onWidth(undefined)}
            />
            {/* biome-ignore lint/a11y/noStaticElementInteractions: a drag handle; the picture's width */}
            <div
              className="nb-resize r"
              title={t("notepad.img.resize")}
              onPointerDown={(e) => startResize(e, 1)}
              onDoubleClick={() => onWidth(undefined)}
            />
            <div className="nb-pic-tools">
              <button
                type="button"
                title={t("notepad.img.open")}
                aria-label={t("notepad.img.open")}
                onClick={onOpen}
              >
                <LuExternalLink size={13} aria-hidden />
              </button>
            </div>
          </>
        )}
      </div>
      <input
        className={`nb-caption${b.text ? " has" : ""}`}
        value={b.text}
        placeholder={t("notepad.img.caption")}
        aria-label={t("notepad.img.caption")}
        maxLength={200}
        onChange={(e) => onCaption(e.target.value)}
        onFocus={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter") {
            e.preventDefault();
            onCaptionEnter();
          }
        }}
      />
    </div>
  );
}
