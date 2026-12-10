/**
 * The window on a touch screen (the Android tablet), where focusing a text
 * box opens the on-screen keyboard and the keyboard shrinks the page.
 */

/** A touch screen is the main pointer: a focused text box brings up the keyboard. */
export function touchFirst(): boolean {
  return typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
}

/**
 * Calls `fn` when the window gets wider or narrower, and not when only its
 * height changes, as it does when the on-screen keyboard opens or closes:
 * a menu that closes on a resize would otherwise close as soon as its own
 * search box is tapped. Returns the way to stop listening.
 */
export function onWidthChange(fn: () => void): () => void {
  let width = window.innerWidth;
  const check = () => {
    if (window.innerWidth === width) return;
    width = window.innerWidth;
    fn();
  };
  window.addEventListener("resize", check);
  return () => window.removeEventListener("resize", check);
}
