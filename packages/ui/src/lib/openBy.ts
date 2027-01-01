import { placeList } from "./placeList";

/**
 * Shows `list` by `field`, over everything, until the returned function is
 * called, or the trader presses elsewhere, the field moves or goes, or the
 * window does. `onClose` runs once, however it closes.
 */
export function openBy(field: HTMLElement, list: HTMLElement, onClose: () => void): () => void {
  // In a modal dialog, anything outside it is under it and can't be pressed.
  (field.closest("dialog") ?? document.body).append(list);
  placeList(list, field);
  const at = field.getBoundingClientRect();

  const off = new AbortController();
  const close = () => {
    if (off.signal.aborted) return;
    off.abort();
    watch.disconnect();
    onClose();
    list.remove();
  };
  // The chart library redraws a dialog as its values change: the list goes with its field.
  const watch = new MutationObserver(() => {
    if (!field.isConnected) close();
  });
  watch.observe(document.body, { childList: true, subtree: true });

  const opts = { capture: true, signal: off.signal };
  const inList = (e: Event) => e.target instanceof Node && list.contains(e.target);
  window.addEventListener(
    "pointerdown",
    (e) => {
      // A dialog of the library's closes on a press outside it: not on one in here.
      if (inList(e)) e.stopPropagation();
      // A press on the field itself is for whoever opened this.
      else if (!(e.target instanceof Node && field.contains(e.target))) close();
    },
    opts,
  );
  window.addEventListener(
    "mousedown",
    (e) => {
      if (!inList(e)) return;
      e.stopPropagation();
      // The field keeps the focus, so its dialog doesn't see it leave.
      e.preventDefault();
    },
    opts,
  );
  window.addEventListener(
    "scroll",
    (e) => {
      if (inList(e)) return;
      const now = field.getBoundingClientRect();
      if (Math.abs(now.top - at.top) > 1 || Math.abs(now.left - at.left) > 1) close();
    },
    opts,
  );
  window.addEventListener("resize", close, { signal: off.signal });
  window.addEventListener("blur", close, { signal: off.signal });
  return close;
}
