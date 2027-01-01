import { t } from "../../i18n";
import { isNewFeature } from "../../lib/newFeatures";
import { openBy } from "../../lib/openBy";
import { isFont, isOwnFont } from "../trading/chartFonts";

// The chart library builds its dialogs (a drawing's settings, an indicator's,
// the object tree) with native <select>s, which open the system's own menu.
// Here each opens a list in the app's style instead, drawn as `Select`'s is.
// The <select> stays where it is and keeps the value: a pick sets it and sends
// the events a native pick would, so the library commits it as it always did.
//
// Everything is heard at the window, before the library, whose dialogs close
// on a press outside them and on Escape: neither may reach it from the list.

let installed = false;
let open: Menu | undefined;
let made = 0;

interface Menu {
  select: HTMLSelectElement;
  list: HTMLElement;
  rows: HTMLElement[];
  active: number;
  typed: string;
  typedAt: number;
  close: () => void;
}

/** How long letters typed one after another count as one word. */
const TYPE_MS = 700;

const isMenu = (target: EventTarget | null): target is HTMLSelectElement =>
  target instanceof HTMLSelectElement && !target.multiple && target.size <= 1 && !target.disabled;

const isOff = (option?: HTMLOptionElement) =>
  !option ||
  option.hidden ||
  option.disabled ||
  (option.parentElement instanceof HTMLOptGroupElement && option.parentElement.disabled);

const SVG = "http://www.w3.org/2000/svg";
function tick() {
  const svg = document.createElementNS(SVG, "svg");
  for (const [name, value] of Object.entries({
    viewBox: "0 0 24 24",
    width: "13",
    height: "13",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": "2",
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
  }))
    svg.setAttribute(name, value);
  const path = document.createElementNS(SVG, "path");
  path.setAttribute("d", "M20 6 9 17l-5-5");
  svg.append(path);
  return svg;
}

function activate(index: number, scroll = true) {
  if (!open) return;
  open.rows[open.active]?.removeAttribute("data-active");
  open.active = index;
  const row = open.rows[index];
  if (!row) return;
  row.setAttribute("data-active", "true");
  open.select.setAttribute("aria-activedescendant", row.id);
  if (scroll) row.scrollIntoView({ block: "nearest" });
}

/** The next option that can be picked, `by` at a time from `from`; where it was if there's none. */
function step(from: number, by: number) {
  if (!open) return;
  const { options } = open.select;
  for (let i = from + by; i >= 0 && i < options.length; i += by) {
    if (!isOff(options[i])) return activate(i);
  }
}

function pick(index: number) {
  if (!open) return;
  const { select, close } = open;
  if (isOff(select.options[index])) return;
  const changed = select.selectedIndex !== index;
  close();
  if (!changed) return;
  select.selectedIndex = index;
  select.dispatchEvent(new Event("input", { bubbles: true }));
  select.dispatchEvent(new Event("change", { bubbles: true }));
}

function show(select: HTMLSelectElement) {
  open?.close();
  const id = `pd-select-menu-${++made}`;
  const list = document.createElement("div");
  list.id = id;
  list.className = "pd-select-list pd-select-menu";
  list.setAttribute("role", "listbox");
  const name = select.getAttribute("aria-label") ?? select.labels?.[0]?.textContent?.trim();
  if (name) list.setAttribute("aria-label", name);

  const rows = [...select.options].map((option, i) => {
    const row = document.createElement("div");
    row.id = `${id}-${i}`;
    row.className = "pd-select-option";
    row.setAttribute("role", "option");
    row.setAttribute("aria-selected", String(option.selected));
    row.hidden = option.hidden;
    if (isOff(option)) row.setAttribute("aria-disabled", "true");
    if (option.title) row.title = option.title;
    const check = document.createElement("span");
    check.className = "pd-select-check";
    if (option.selected) check.append(tick());
    const label = document.createElement("span");
    label.textContent = option.label;
    if (isFont(option.value)) label.style.fontFamily = option.value;
    row.append(check, label);
    if (isOwnFont(option.value) && isNewFeature("chart.fonts")) {
      const tag = document.createElement("span");
      tag.className = "pd-new-tag";
      tag.textContent = t("feature.new");
      row.append(tag);
    }
    row.addEventListener("click", () => pick(i));
    row.addEventListener("pointermove", () => {
      if (open?.active !== i && !isOff(option)) activate(i, false);
    });
    return row;
  });
  list.append(...rows);
  list.style.minWidth = `${select.getBoundingClientRect().width}px`;
  const close = openBy(select, list, () => {
    open = undefined;
    for (const name of ["aria-expanded", "aria-controls", "aria-activedescendant"])
      select.removeAttribute(name);
  });
  open = { select, list, rows, active: -1, typed: "", typedAt: 0, close };
  select.setAttribute("aria-expanded", "true");
  select.setAttribute("aria-controls", id);
  activate(select.selectedIndex);
}

/** The option a letter goes to: the next to start with it, or with the word being typed. */
function typeTo(key: string) {
  if (!open) return;
  const now = Date.now();
  const typed = now - open.typedAt < TYPE_MS ? open.typed + key : key;
  open.typed = typed;
  open.typedAt = now;
  const options = [...open.select.options];
  const from = typed.length > 1 ? open.active : open.active + 1;
  for (let n = 0; n < options.length; n++) {
    const i = (Math.max(from, 0) + n) % options.length;
    const option = options[i];
    if (!isOff(option) && option?.label.toLowerCase().startsWith(typed.toLowerCase()))
      return activate(i);
  }
}

function onKey(e: KeyboardEvent) {
  if (!open) {
    if (!isMenu(e.target) || e.metaKey || e.ctrlKey) return;
    if (!["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    show(e.target);
    return;
  }
  // Tab moves on, as from a native one.
  if (e.key === "Tab") return open.close();
  if (e.metaKey || e.ctrlKey) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.key === "Escape") open.close();
  else if (e.key === "ArrowDown") step(open.active, 1);
  else if (e.key === "ArrowUp") step(open.active, -1);
  else if (e.key === "Home") step(-1, 1);
  else if (e.key === "End") step(open.select.options.length, -1);
  else if (e.key === "Enter" || (e.key === " " && Date.now() - open.typedAt >= TYPE_MS))
    pick(open.active);
  else if (e.key.length === 1) typeTo(e.key);
}

function onPress(e: MouseEvent) {
  if (!isMenu(e.target) || e.button !== 0) return;
  // The system's menu opens on this press.
  e.preventDefault();
  if (open?.select === e.target) return open.close();
  e.target.focus({ preventScroll: true });
  show(e.target);
}

/** Gives every native select in the window the app's own list. Once is enough. */
export function installSelectMenus() {
  if (installed) return;
  installed = true;
  window.addEventListener("mousedown", onPress, true);
  window.addEventListener("keydown", onKey, true);
}
