/**
 * Where a character of a textarea sits on screen, measured with a hidden copy
 * of it (same font, width and wrapping): for the notes editor's arrow keys
 * (is the caret on the first or last line?) and for placing its menus.
 */

const COPIED = [
  "boxSizing",
  "width",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "fontStyle",
  "fontVariant",
  "fontWeight",
  "fontStretch",
  "fontSize",
  "lineHeight",
  "fontFamily",
  "fontFeatureSettings",
  "textAlign",
  "textTransform",
  "textIndent",
  "letterSpacing",
  "wordSpacing",
  "tabSize",
  "whiteSpace",
  "wordBreak",
  "overflowWrap",
] as const;

export interface Caret {
  /** From the textarea's top-left corner, in pixels. */
  top: number;
  left: number;
  height: number;
}

export function caretCoords(area: HTMLTextAreaElement, at: number): Caret {
  const style = getComputedStyle(area);
  const copy = document.createElement("div");
  for (const p of COPIED) copy.style[p] = style[p];
  copy.style.position = "absolute";
  copy.style.visibility = "hidden";
  copy.style.top = "0";
  copy.style.left = "-9999px";
  copy.style.height = "auto";
  copy.style.overflow = "hidden";
  copy.textContent = area.value.slice(0, at);
  const mark = document.createElement("span");
  // Something to measure even at the very end; the rest keeps the wrapping the same.
  mark.textContent = area.value.slice(at) || ".";
  copy.appendChild(mark);
  document.body.appendChild(copy);
  const line = Number.parseFloat(style.lineHeight) || Number.parseFloat(style.fontSize) * 1.5;
  const out = { top: mark.offsetTop, left: mark.offsetLeft, height: line };
  copy.remove();
  return out;
}

/** Whether the caret is on the textarea's first line, as wrapped. */
export function onFirstLine(area: HTMLTextAreaElement): boolean {
  const at = area.selectionStart;
  if (at === 0) return true;
  return caretCoords(area, at).top - caretCoords(area, 0).top < 2;
}

/** Whether the caret is on the textarea's last line, as wrapped. */
export function onLastLine(area: HTMLTextAreaElement): boolean {
  const at = area.selectionEnd;
  if (at === area.value.length) return true;
  return caretCoords(area, area.value.length).top - caretCoords(area, at).top < 2;
}

/**
 * The character under a click in a block's rendered text, as an offset into
 * its source: each piece of text carries `data-at`, where it starts there.
 */
export function offsetAtPoint(x: number, y: number, within: HTMLElement): number | undefined {
  const doc = document as Document & {
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
  };
  let node: Node | undefined;
  let offset = 0;
  const pos = doc.caretPositionFromPoint?.(x, y);
  if (pos) {
    node = pos.offsetNode;
    offset = pos.offset;
  } else {
    const range = doc.caretRangeFromPoint?.(x, y);
    if (range) {
      node = range.startContainer;
      offset = range.startOffset;
    }
  }
  if (!node || !within.contains(node) || node.nodeType !== Node.TEXT_NODE) return undefined;
  const piece = node.parentElement?.closest<HTMLElement>("[data-at]");
  if (!piece || !within.contains(piece)) return undefined;
  const at = Number(piece.dataset.at);
  return Number.isFinite(at) ? at + offset : undefined;
}
