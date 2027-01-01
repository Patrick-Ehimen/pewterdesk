/**
 * A note as blocks, the way the notes editor shows it (after Notion and
 * Obsidian): paragraphs, headings, lists, to-dos, quotes, callouts, code,
 * dividers and pictures, each its own block. The note is still kept as
 * Markdown text (`Note.text`), one line a block (code and callouts take
 * more), so search, titles, the cloud's copy and the trading quotes read it
 * as they always did. Plain logic, no React.
 */

export type BlockKind =
  | "p"
  | "h1"
  | "h2"
  | "h3"
  | "bullet"
  | "number"
  | "check"
  | "quote"
  | "callout"
  | "code"
  | "divider"
  | "image";

export type CalloutKind = "note" | "tip" | "warning" | "important";
export const CALLOUT_KINDS: readonly CalloutKind[] = ["note", "tip", "warning", "important"];

export interface Block {
  /** For the editor only (focus, React keys); never written to the text. */
  id: string;
  kind: BlockKind;
  /** The block's words, inline marks and all; code and callouts may hold line breaks. */
  text: string;
  /** Nesting, for lists and to-dos: 0 to `MAX_INDENT`. */
  indent: number;
  checked?: boolean;
  /** The number a numbered list starts at, when typed as other than 1; only its first block's counts. */
  start?: number;
  callout?: CalloutKind;
  /** A code block's language, as typed after the fence. */
  lang?: string;
  /** A picture: its id in the note's `images`, and a width the trader dragged it to. */
  image?: { id: string; width?: number };
}

export const MAX_INDENT = 4;

let seq = 0;
export const blockId = (): string => `b${Date.now().toString(36)}${(seq++).toString(36)}`;

export const block = (kind: BlockKind, text = "", extra: Partial<Block> = {}): Block => ({
  id: blockId(),
  kind,
  text,
  indent: 0,
  ...extra,
});

/** Blocks the trader types words into (not a divider or a picture). */
export const hasText = (b: Pick<Block, "kind">): boolean =>
  b.kind !== "divider" && b.kind !== "image";
export const isList = (b: Pick<Block, "kind">): boolean =>
  b.kind === "bullet" || b.kind === "number" || b.kind === "check";

/** What can sit between two items of a numbered list without ending it: what an item shows. */
const sitsInList = (b: Pick<Block, "kind">): boolean =>
  b.kind === "image" || b.kind === "code" || b.kind === "callout";

/** A typed list number as a `start`; 1 is what a list has anyway. */
const startOf = (digits: string): { start?: number } => {
  const n = Number(digits);
  return n > 1 && n <= 9999 ? { start: n } : {};
};

const IMAGE = /^!\[([^\]|]*)(?:\|(\d{2,4}))?\]\(img:([0-9a-f-]{36})\)\s*$/i;
const CALLOUT = /^>\s?\[!(note|tip|warning|important|info|caution|danger)\]\s?(.*)$/i;

const calloutOf = (word: string): CalloutKind => {
  const w = word.toLowerCase();
  if (w === "info") return "note";
  if (w === "caution" || w === "danger") return "warning";
  return CALLOUT_KINDS.includes(w as CalloutKind) ? (w as CalloutKind) : "note";
};

/** `text` as blocks. Anything not recognised is a paragraph. */
export function parseBlocks(text: string): Block[] {
  const lines = text.split("\n");
  const out: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    // A fenced code block, to its closing fence (or the end).
    const fence = /^```\s*([\w+#.-]{0,24})\s*$/.exec(line);
    if (fence) {
      const body: string[] = [];
      let j = i + 1;
      while (j < lines.length && !/^```\s*$/.test(lines[j] ?? "")) body.push(lines[j++] ?? "");
      out.push(block("code", body.join("\n"), fence[1] ? { lang: fence[1] } : {}));
      i = j;
      continue;
    }
    const callout = CALLOUT.exec(line);
    if (callout) {
      const body = [callout[2] ?? ""];
      while (i + 1 < lines.length && /^>(\s|$)/.test(lines[i + 1] ?? "")) {
        i++;
        body.push((lines[i] ?? "").replace(/^>\s?/, ""));
      }
      out.push(block("callout", body.join("\n"), { callout: calloutOf(callout[1] ?? "") }));
      continue;
    }
    const img = IMAGE.exec(line);
    if (img?.[3]) {
      const width = img[2] ? Number(img[2]) : undefined;
      out.push(
        block("image", img[1] ?? "", {
          image: { id: img[3].toLowerCase(), ...(width ? { width } : {}) },
        }),
      );
      continue;
    }
    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) {
      out.push(block("divider"));
      continue;
    }
    let m = /^(#{1,3})\s(.*)$/.exec(line);
    if (m) {
      out.push(block(`h${(m[1] ?? "#").length}` as BlockKind, m[2] ?? ""));
      continue;
    }
    const indentOf = (s: string) =>
      Math.min(MAX_INDENT, Math.floor(s.replace(/\t/g, "  ").length / 2));
    m = /^(\s*)[-*]\s\[([ xX])\]\s?(.*)$/.exec(line);
    if (m) {
      out.push(block("check", m[3] ?? "", { indent: indentOf(m[1] ?? ""), checked: m[2] !== " " }));
      continue;
    }
    m = /^(\s*)[-*]\s(.*)$/.exec(line);
    if (m) {
      out.push(block("bullet", m[2] ?? "", { indent: indentOf(m[1] ?? "") }));
      continue;
    }
    m = /^(\s*)(\d+)[.)]\s(.*)$/.exec(line);
    if (m) {
      out.push(
        block("number", m[3] ?? "", { indent: indentOf(m[1] ?? ""), ...startOf(m[2] ?? "") }),
      );
      continue;
    }
    m = /^\s*>\s(.*)$/.exec(line);
    if (m) {
      out.push(block("quote", m[1] ?? ""));
      continue;
    }
    out.push(block("p", line));
  }
  // A number further down its list counts on by itself: kept as a start, it
  // would stick once the items above it are deleted.
  walkNumbers(out, (b, _, first) => {
    if (!first) delete b.start;
  });
  return out.length ? out : [block("p")];
}

/** Goes through the numbered blocks with each one's number, and whether it starts its list. */
function walkNumbers(
  blocks: readonly Block[],
  visit: (b: Block, n: number, first: boolean) => void,
) {
  // The count so far at each depth; anything shallower or not a list resets deeper ones.
  const counts: number[] = [];
  for (const b of blocks) {
    if (sitsInList(b)) continue;
    if (!isList(b)) {
      counts.length = 0;
      continue;
    }
    counts.length = b.indent + 1;
    if (b.kind === "number") {
      const before = counts[b.indent];
      const n = before ? before + 1 : (b.start ?? 1);
      counts[b.indent] = n;
      visit(b, n, !before);
    } else {
      counts[b.indent] = 0;
    }
  }
}

/**
 * Each numbered block's number: 1 (or the number typed) at the start of a
 * run, counting up through the numbered blocks at the same depth. Deeper ones
 * between don't break it, nor do the pictures, code and callouts under an item.
 */
export function numbering(blocks: readonly Block[]): Map<string, number> {
  const out = new Map<string, number>();
  walkNumbers(blocks, (b, n) => out.set(b.id, n));
  return out;
}

const oneLine = (s: string) => s.replace(/\n/g, " ");

/** The blocks as the note's Markdown text again. */
export function serializeBlocks(blocks: readonly Block[]): string {
  const numbers = numbering(blocks);
  return blocks
    .map((b) => {
      const pad = "  ".repeat(b.indent);
      switch (b.kind) {
        case "p":
          return oneLine(b.text);
        case "h1":
          return `# ${oneLine(b.text)}`;
        case "h2":
          return `## ${oneLine(b.text)}`;
        case "h3":
          return `### ${oneLine(b.text)}`;
        case "bullet":
          return `${pad}- ${oneLine(b.text)}`;
        case "number":
          return `${pad}${numbers.get(b.id) ?? 1}. ${oneLine(b.text)}`;
        case "check":
          return `${pad}- [${b.checked ? "x" : " "}] ${oneLine(b.text)}`;
        case "quote":
          return `> ${oneLine(b.text)}`;
        case "callout": {
          const [first = "", ...rest] = b.text.split("\n");
          return [`> [!${b.callout ?? "note"}] ${first}`, ...rest.map((l) => `> ${l}`)].join("\n");
        }
        case "code":
          // A fence inside the code would end it early.
          return `\`\`\`${b.lang ?? ""}\n${b.text.replace(/^```/gm, "ʼʼʼ")}\n\`\`\``;
        case "divider":
          return "---";
        case "image": {
          const caption = oneLine(b.text).replace(/[\]|]/g, "");
          const width = b.image?.width ? `|${b.image.width}` : "";
          return `![${caption}${width}](img:${b.image?.id ?? ""})`;
        }
      }
      return "";
    })
    .join("\n");
}

/** The ids of the pictures `text` shows, in order. */
export function imageRefs(text: string): string[] {
  const out: string[] = [];
  for (const line of text.split("\n")) {
    const m = IMAGE.exec(line);
    if (m?.[3] && !out.includes(m[3].toLowerCase())) out.push(m[3].toLowerCase());
  }
  return out;
}

/** The line that shows picture `id`, for a note that has it but doesn't show it yet. */
export const imageLine = (id: string): string => `![](img:${id})`;

// --- What a typed line start turns a paragraph into ------------------------

export interface Shortcut {
  kind: BlockKind;
  /** How many characters of the text the mark took. */
  length: number;
  checked?: boolean;
  /** The number typed, when a list is to start at other than 1. */
  start?: number;
}

/**
 * A Markdown mark typed at the start of a paragraph ("- ", "1. ", "[] ",
 * "## ", "> ", "```"), as the block it makes; nothing when there isn't one.
 */
export function shortcutAt(text: string): Shortcut | undefined {
  const marks: [RegExp, BlockKind, boolean?][] = [
    [/^#\s/, "h1"],
    [/^##\s/, "h2"],
    [/^###\s/, "h3"],
    [/^[-*]\s\[([ xX])\]\s/, "check"],
    [/^\[([ xX]?)\]\s/, "check"],
    [/^[-*+]\s/, "bullet"],
    [/^(\d+)[.)]\s/, "number"],
    [/^>\s/, "quote"],
    [/^```$/, "code"],
    [/^(---|\*\*\*)$/, "divider"],
  ];
  for (const [re, kind] of marks) {
    const m = re.exec(text);
    if (m) {
      const checked = kind === "check" ? /[xX]/.test(m[1] ?? "") : undefined;
      return {
        kind,
        length: m[0].length,
        ...(checked ? { checked } : {}),
        ...(kind === "number" ? startOf(m[1] ?? "") : {}),
      };
    }
  }
  return undefined;
}

// --- Inline marks ------------------------------------------------------------

export type Inline =
  /** Text as typed; `at` is where it starts in the block's text. */
  | { t: "text"; s: string; at: number }
  | { t: "code"; s: string; at: number }
  | { t: "b" | "i" | "s" | "mark"; kids: Inline[] }
  | { t: "link"; kids: Inline[]; url: string }
  /** A bare web address, linked as it stands. */
  | { t: "url"; s: string; at: number }
  /** `[[Another note]]`. */
  | { t: "wiki"; s: string; at: number }
  /** `[words]{.blue}` (the words' colour) or `[words]{.bg-blue}` (a highlight behind them). */
  | { t: "color"; color: TextColor; bg: boolean; kids: Inline[] };

/**
 * The colours words can take: pewter, brass and the tag palette's hues
 * (never green or red, which mean market data).
 */
export const TEXT_COLORS = ["gray", "brass", "yellow", "teal", "blue", "purple", "pink"] as const;
export type TextColor = (typeof TEXT_COLORS)[number];
const COLOR_ATTR = new RegExp(`^\\{\\.(bg-)?(${TEXT_COLORS.join("|")})\\}`);

/** Where the "]" that closes the "[" at `open` is, brackets inside counted; -1 if none on the line. */
function closingBracket(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === "\n") return -1;
    if (c === "[") depth++;
    else if (c === "]" && --depth === 0) return i;
  }
  return -1;
}

const PAIRS: [string, "b" | "s" | "mark"][] = [
  ["**", "b"],
  ["~~", "s"],
  ["==", "mark"],
];
const BARE_URL = /^https?:\/\/[^\s<>"'`]+/;

/** A web address without what usually follows one in a sentence. */
function trimUrl(url: string): string {
  let u = url.replace(/[.,;:!?]+$/, "");
  // A closing bracket only when the address opened one.
  while (u.endsWith(")") && (u.match(/\(/g) ?? []).length < (u.match(/\)/g) ?? []).length)
    u = u.slice(0, -1);
  return u;
}

/** The block's text as inline pieces: bold, italic, struck, highlighted, code, links. */
export function parseInline(text: string, base = 0): Inline[] {
  const out: Inline[] = [];
  let buf = "";
  let bufAt = base;
  const flush = () => {
    if (buf) out.push({ t: "text", s: buf, at: bufAt });
    buf = "";
  };
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    const at = base + i;
    const wordBefore = i > 0 && /[\p{L}\p{N}]/u.test(text[i - 1] ?? "");
    let took = 0;
    let node: Inline | undefined;
    if (rest.startsWith("`")) {
      const end = rest.indexOf("`", 1);
      if (end > 1) {
        node = { t: "code", s: rest.slice(1, end), at: at + 1 };
        took = end + 1;
      }
    }
    if (!node) {
      for (const [mark, t] of PAIRS) {
        if (!rest.startsWith(mark) || /\s/.test(rest[mark.length] ?? " ")) continue;
        const end = rest.indexOf(mark, mark.length + 1);
        if (end > mark.length && !/\s/.test(rest[end - 1] ?? "")) {
          node = { t, kids: parseInline(rest.slice(mark.length, end), at + mark.length) };
          took = end + mark.length;
          break;
        }
      }
    }
    if (!node && (rest[0] === "*" || (rest[0] === "_" && !wordBefore)) && rest[1] !== rest[0]) {
      const ch = rest[0];
      if (!/\s/.test(rest[1] ?? " ")) {
        let end = rest.indexOf(ch, 1);
        while (end > 0 && rest[end + 1] === ch) end = rest.indexOf(ch, end + 2);
        const after = rest[end + 1] ?? "";
        if (
          end > 1 &&
          !/\s/.test(rest[end - 1] ?? "") &&
          (ch === "*" || !/[\p{L}\p{N}]/u.test(after))
        ) {
          node = { t: "i", kids: parseInline(rest.slice(1, end), at + 1) };
          took = end + 1;
        }
      }
    }
    if (!node && rest.startsWith("[[")) {
      const end = rest.indexOf("]]", 2);
      const name = end > 2 ? rest.slice(2, end) : "";
      if (name.trim() && !name.includes("\n")) {
        node = { t: "wiki", s: name, at: at + 2 };
        took = end + 2;
      }
    }
    if (!node && rest[0] === "[") {
      const close = closingBracket(rest, 0);
      const attr = close > 1 ? COLOR_ATTR.exec(rest.slice(close + 1)) : null;
      if (attr) {
        node = {
          t: "color",
          bg: !!attr[1],
          color: attr[2] as TextColor,
          kids: parseInline(rest.slice(1, close), at + 1),
        };
        took = close + 1 + attr[0].length;
      }
    }
    if (!node && rest[0] === "[") {
      const m = /^\[([^\]\n]+)\]\(([^)\s]+)\)/.exec(rest);
      if (m?.[1] && m[2]) {
        node = { t: "link", kids: parseInline(m[1], at + 1), url: m[2] };
        took = m[0].length;
      }
    }
    if (!node && (rest[0] === "h" || rest[0] === "H") && !wordBefore) {
      const m = BARE_URL.exec(rest);
      if (m) {
        const url = trimUrl(m[0]);
        if (url.length > 10) {
          node = { t: "url", s: url, at };
          took = url.length;
        }
      }
    }
    if (node) {
      flush();
      out.push(node);
      i += took;
      bufAt = base + i;
      continue;
    }
    if (!buf) bufAt = at;
    buf += text[i];
    i++;
  }
  flush();
  return out;
}

/** The words of an inline text, its marks left off: "**BTC** to [100k](…)" → "BTC to 100k". */
export function plainInline(text: string): string {
  const walk = (nodes: Inline[]): string =>
    nodes.map((n) => ("kids" in n ? walk(n.kids) : n.s)).join("");
  return walk(parseInline(text));
}

/** Wraps `text[from, to)` in `mark` ("**"), or takes it off when it's already there. */
export function toggleMark(
  text: string,
  from: number,
  to: number,
  mark: string,
): { text: string; from: number; to: number } {
  const n = mark.length;
  if (text.slice(from - n, from) === mark && text.slice(to, to + n) === mark) {
    return {
      text: text.slice(0, from - n) + text.slice(from, to) + text.slice(to + n),
      from: from - n,
      to: to - n,
    };
  }
  const inner = text.slice(from, to);
  if (inner.length >= 2 * n && inner.startsWith(mark) && inner.endsWith(mark)) {
    const bare = inner.slice(n, -n);
    return { text: text.slice(0, from) + bare + text.slice(to), from, to: from + bare.length };
  }
  return {
    text: text.slice(0, from) + mark + inner + mark + text.slice(to),
    from: from + n,
    to: to + n,
  };
}

/**
 * `text[from, to)` given a colour (`bg`: a highlight behind it), or its
 * colour taken off (`color` undefined). A colour already round the words
 * (or the words chosen with it) is changed in place; the other kind
 * (colour and highlight) nests.
 */
export function setColor(
  text: string,
  from: number,
  to: number,
  bg: boolean,
  color: TextColor | undefined,
): { text: string; from: number; to: number } {
  const attrOf = (c: TextColor) => `{.${bg ? "bg-" : ""}${c}}`;
  const sameKind = (m: RegExpExecArray | null) => !!m && !!m[1] === bg;
  // The words chosen sit inside "[...]{.x}".
  if (text[from - 1] === "[" && closingBracket(text, from - 1) === to) {
    const m = COLOR_ATTR.exec(text.slice(to + 1));
    if (m && sameKind(m)) {
      const end = to + 1 + m[0].length;
      if (!color)
        return {
          text: text.slice(0, from - 1) + text.slice(from, to) + text.slice(end),
          from: from - 1,
          to: to - 1,
        };
      return { text: text.slice(0, to + 1) + attrOf(color) + text.slice(end), from, to };
    }
  }
  // The words chosen are the whole "[...]{.x}".
  if (text[from] === "[" && closingBracket(text, from) > from) {
    const close = closingBracket(text, from);
    const m = COLOR_ATTR.exec(text.slice(close + 1));
    if (m && sameKind(m) && close + 1 + m[0].length === to) {
      const inner = text.slice(from + 1, close);
      if (!color)
        return {
          text: text.slice(0, from) + inner + text.slice(to),
          from,
          to: from + inner.length,
        };
      return {
        text: `${text.slice(0, from)}[${inner}]${attrOf(color)}${text.slice(to)}`,
        from: from + 1,
        to: from + 1 + inner.length,
      };
    }
  }
  if (!color || from === to) return { text, from, to };
  const inner = text.slice(from, to);
  return {
    text: `${text.slice(0, from)}[${inner}]${attrOf(color)}${text.slice(to)}`,
    from: from + 1,
    to: from + 1 + inner.length,
  };
}

/** A web address worth linking: http or https, with a host. */
export const isWebUrl = (s: string): boolean => /^https?:\/\/[^\s/?#]+\.[^\s]+$/i.test(s.trim());
