import { useState } from "react";
import { createRoot } from "react-dom/client";
import { openBy } from "../../lib/openBy";
import { type Day, fromDay, MonthCalendar } from "./DateRangePicker";

// Every native date field in the window (the chart library's and our own)
// opens our calendar instead of the system's. The field stays as it is, typed
// into as ever; a day picked is set on it with the events a native pick sends.

let installed = false;
let open: { field: HTMLInputElement; close: () => void } | undefined;

const isDate = (target: EventTarget | null): target is HTMLInputElement =>
  target instanceof HTMLInputElement &&
  target.type === "date" &&
  !target.disabled &&
  !target.readOnly;

function Calendar({ field, onPick }: { field: HTMLInputElement; onPick: (day: Day) => void }) {
  const [view, setView] = useState(() => fromDay(field.value) ?? fromDay(field.max) ?? new Date());
  return (
    <MonthCalendar
      view={view}
      onView={setView}
      min={field.min}
      max={field.max}
      from={field.value}
      onPick={onPick}
    />
  );
}

function pick(field: HTMLInputElement, day: Day) {
  // Past React's own setter, so a controlled field hears the change.
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, day);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  field.dispatchEvent(new Event("change", { bubbles: true }));
}

function show(field: HTMLInputElement) {
  open?.close();
  const list = document.createElement("div");
  list.className = "pd-select-list pd-dates-pop pd-date-pop";
  list.setAttribute("role", "dialog");
  const name = field.getAttribute("aria-label") ?? field.labels?.[0]?.textContent?.trim();
  if (name) list.setAttribute("aria-label", name);
  const root = createRoot(list);
  const close = openBy(field, list, () => {
    open = undefined;
    root.unmount();
  });
  open = { field, close };
  root.render(
    <Calendar
      field={field}
      onPick={(day) => {
        close();
        field.focus({ preventScroll: true });
        pick(field, day);
      }}
    />,
  );
}

/** Gives every native date field in the window the app's own calendar. Once is enough. */
export function installDateMenus() {
  if (installed) return;
  installed = true;
  window.addEventListener(
    "click",
    (e) => {
      if (!isDate(e.target)) return;
      // The system's calendar opens on this click.
      e.preventDefault();
      if (open?.field !== e.target) show(e.target);
    },
    true,
  );
  window.addEventListener(
    "keydown",
    (e) => {
      if (open && (e.key === "Escape" || e.key === "Enter" || e.key === "Tab")) {
        const { field, close } = open;
        const inside = e.target instanceof Node && !field.contains(e.target);
        // A day or an arrow with the focus takes Enter and Tab itself.
        if (inside && e.key !== "Escape") return;
        close();
        if (e.key !== "Escape") return;
        // Closes the calendar only, not the dialog it's over.
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      if (!isDate(e.target)) return;
      if (e.key !== " " && e.key !== "F4" && !(e.altKey && e.key === "ArrowDown")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (open) open.close();
      else show(e.target);
    },
    true,
  );
}
