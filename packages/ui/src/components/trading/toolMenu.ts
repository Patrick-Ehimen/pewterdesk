import type { Widget } from "openalgo-charts/widget";
import { type MessageKey, t } from "../../i18n";
import { chartToolsEn } from "../../i18n/locales/chartTools/en";

// The drawing rail's tool menus (the library's `.oac-fly`), dressed after a
// cleaner menu: a search field over the tools, each section's header with a
// rule and its count, the tools' icons on tiles, a count at the foot, and a
// card beside a tool pointed at that says what it does. The library builds
// the menu and keeps every row's own handlers: this only adds around them,
// hides rows a search leaves out, and moves the focus among those shown.

/** How long a tool is pointed at before its card shows; then it follows at once. */
const CARD_DELAY_MS = 280;
/** Space kept between the menu or card and the edge of the chart. */
const EDGE = 8;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** What a tool does, if there's a line for it. */
export function toolDescription(tool: string): string | undefined {
  const key = `chart.toolDesc.${tool}`;
  return key in chartToolsEn ? t(key as MessageKey) : undefined;
}

const countText = (shown: number, total: number) =>
  shown === total
    ? total === 1
      ? t("chart.toolMenu.countOne")
      : t("chart.toolMenu.count", { n: total })
    : t("chart.toolMenu.countOf", { n: shown, total });

const ROW = ".oac-fly__row";

/** Dresses one menu. Returns what undoes the parts that live outside it. */
function dress(fly: HTMLElement): () => void {
  const host = fly.parentElement;
  if (!host || fly.dataset.pdDressed) return () => {};
  fly.dataset.pdDressed = "1";
  fly.classList.add("pd-fly");

  // Sections: each header and the rows under it, moved into a scrolling body.
  type Section = { head: HTMLElement | null; count: HTMLElement | null; rows: HTMLElement[] };
  const sections: Section[] = [];
  const body = el("div", "pd-fly__body");
  let section: Section | null = null;
  for (const child of Array.from(fly.children) as HTMLElement[]) {
    if (child.classList.contains("oac-head")) {
      const label = child.textContent ?? "";
      const count = el("span", "pd-fly__badge");
      child.replaceChildren(el("span", "pd-fly__label", label), el("span", "pd-fly__rule"), count);
      child.classList.add("pd-fly__head");
      section = { head: child, count, rows: [] };
      sections.push(section);
    } else if (child.matches(ROW)) {
      if (!section) {
        section = { head: null, count: null, rows: [] };
        sections.push(section);
      }
      section.rows.push(child);
      const name = child.querySelector(".oac-fly__name")?.textContent ?? "";
      child.dataset.pdName = name.toLowerCase();
    } else {
      continue;
    }
    body.append(child);
  }
  const rows = sections.flatMap((s) => s.rows);

  const find = el("label", "pd-fly__find");
  const input = el("input");
  input.type = "text";
  input.placeholder = t("chart.toolMenu.search");
  input.setAttribute("aria-label", t("chart.toolMenu.search"));
  input.spellcheck = false;
  input.autocomplete = "off";
  find.append(searchIcon(), input);

  const empty = el("div", "pd-fly__empty", t("chart.toolMenu.none"));
  empty.hidden = true;
  const foot = el("div", "pd-fly__foot");
  fly.replaceChildren(find, body, empty, foot);

  const shown = () => rows.filter((r) => !r.hidden);
  const filter = () => {
    const words = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let total = 0;
    for (const s of sections) {
      let n = 0;
      for (const row of s.rows) {
        const name = row.dataset.pdName ?? "";
        const tool = row.dataset.tool ?? "";
        row.hidden = !words.every((w) => name.includes(w) || tool.includes(w));
        if (!row.hidden) n++;
      }
      if (s.head) s.head.hidden = n === 0;
      if (s.count) s.count.textContent = String(n);
      total += n;
    }
    empty.hidden = total > 0;
    foot.textContent = countText(total, rows.length);
    hideCard();
  };

  // The card beside the menu: the tool's icon and name, and what it does.
  const card = el("div", "pd-fly-card");
  card.setAttribute("role", "tooltip");
  card.hidden = true;
  host.append(card);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let current: HTMLElement | null = null;
  const hideCard = () => {
    clearTimeout(timer);
    current = null;
    card.hidden = true;
  };
  const showCard = (row: HTMLElement) => {
    current = row;
    const tool = row.dataset.tool ?? "";
    const head = el("div", "pd-fly-card__head");
    const glyph = row.querySelector(".oac-glyph")?.cloneNode(true);
    const tile = el("span", "pd-fly-card__tile");
    if (glyph) tile.append(glyph);
    head.append(tile, el("span", "pd-fly-card__name", nameOf(row)));
    const about = toolDescription(tool);
    card.replaceChildren(head);
    if (about) card.append(el("p", "pd-fly-card__about", about));
    card.hidden = false;
    place(row);
  };
  const place = (row: HTMLElement) => {
    const flyBox = fly.getBoundingClientRect();
    const hostBox = host.getBoundingClientRect();
    const rowBox = row.getBoundingClientRect();
    const w = card.offsetWidth;
    const h = card.offsetHeight;
    let left = flyBox.right - hostBox.left + 6;
    // No room on the right: on the left of the menu instead.
    if (left + w > hostBox.width - EDGE) left = flyBox.left - hostBox.left - 6 - w;
    // No room either side: no card, rather than one over the tools.
    if (left < EDGE) {
      card.hidden = true;
      return;
    }
    const top = Math.min(
      Math.max(EDGE, rowBox.top - hostBox.top - 4),
      Math.max(EDGE, hostBox.height - h - EDGE),
    );
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  };
  const point = (row: HTMLElement | null) => {
    if (row === current) return;
    clearTimeout(timer);
    if (!row) {
      hideCard();
      return;
    }
    if (!card.hidden) showCard(row);
    else timer = setTimeout(() => showCard(row), CARD_DELAY_MS);
  };
  const onOver = (e: PointerEvent) => point((e.target as Element).closest<HTMLElement>(ROW));
  const onLeave = () => point(null);
  const onFocus = (e: FocusEvent) => {
    const row = (e.target as Element).closest<HTMLElement>(ROW);
    if (row) showCard(row);
    else hideCard();
  };
  fly.addEventListener("pointerover", onOver);
  fly.addEventListener("pointerleave", onLeave);
  fly.addEventListener("focusin", onFocus);
  body.addEventListener("scroll", hideCard, { passive: true });

  input.addEventListener("input", filter);
  // The library moves the focus by its own list of rows, hidden ones and
  // all: while a search is on, the arrows move among those shown here.
  const onKey = (e: KeyboardEvent) => {
    const inInput = e.target === input;
    const list = shown();
    const at = list.indexOf((e.target as Element).closest?.(ROW) as HTMLElement);
    const focus = (i: number) => list[(i + list.length) % list.length]?.focus();
    if (inInput) {
      if (e.key === "ArrowDown") focus(0);
      else if (e.key === "ArrowUp") focus(list.length - 1);
      else if (e.key === "Enter") list[0]?.click();
      else return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (input.value.trim() && at >= 0) {
      if (e.key === "ArrowDown") focus(at + 1);
      else if (e.key === "ArrowUp") focus(at - 1);
      else if (e.key === "Home") focus(0);
      else if (e.key === "End") focus(list.length - 1);
      else return;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // Typing anywhere in the menu searches.
    if (e.key.length === 1 && e.key !== " " && !e.metaKey && !e.ctrlKey && !e.altKey) {
      input.focus();
    }
  };
  fly.addEventListener("keydown", onKey, true);

  filter();
  // The library placed the menu by its size before it was dressed: keep it on the chart.
  const room = host.clientHeight - EDGE;
  if (fly.offsetTop + fly.offsetHeight > room) {
    fly.style.top = `${Math.max(EDGE, room - fly.offsetHeight)}px`;
  }

  return () => {
    clearTimeout(timer);
    card.remove();
  };
}

const nameOf = (row: HTMLElement) =>
  row.querySelector(".oac-fly__name")?.textContent ?? row.dataset.tool ?? "";

function searchIcon(): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("aria-hidden", "true");
  const circle = document.createElementNS(ns, "circle");
  circle.setAttribute("cx", "7");
  circle.setAttribute("cy", "7");
  circle.setAttribute("r", "4.75");
  const line = document.createElementNS(ns, "path");
  line.setAttribute("d", "M10.5 10.5 14 14");
  svg.append(circle, line);
  return svg;
}

/** Dresses every drawing-tool menu the rail opens on this chart. */
export function attachToolMenu(widget: Widget): () => void {
  const undo = new Map<Element, () => void>();
  const watch = new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (!(node instanceof HTMLElement)) continue;
        const fly = node.classList.contains("oac-fly") ? node : node.querySelector(".oac-fly");
        if (fly instanceof HTMLElement && !undo.has(fly)) undo.set(fly, dress(fly));
      }
      for (const node of record.removedNodes) {
        for (const [fly, done] of undo) {
          if (node === fly || (node instanceof Element && node.contains(fly))) {
            done();
            undo.delete(fly);
          }
        }
      }
    }
  });
  watch.observe(widget.root, { childList: true, subtree: true });
  return () => {
    watch.disconnect();
    for (const done of undo.values()) done();
    undo.clear();
  };
}
