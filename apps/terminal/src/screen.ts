// The web terminal is for big screens only, for now: the workspace needs the
// room, and nothing here is laid out for a phone.

/** The narrowest window the terminal opens in, in CSS pixels. */
export const MIN_WIDTH = 1024;

export const isBigScreen = () => window.innerWidth >= MIN_WIDTH;

/** Says the window is too small, and resolves once it isn't. */
export function waitForBigScreen(root: HTMLElement): Promise<void> {
  if (isBigScreen()) return Promise.resolve();
  const note = document.createElement("main");
  note.className = "small-screen";
  const title = document.createElement("h1");
  title.textContent = "PewterDesk needs a bigger screen";
  const body = document.createElement("p");
  body.textContent = `The web terminal is built for desktop screens. Open it in a window at least ${MIN_WIDTH} pixels wide.`;
  note.append(title, body);
  root.replaceChildren(note);
  return new Promise((resolve) => {
    const check = () => {
      if (!isBigScreen()) return;
      window.removeEventListener("resize", check);
      root.replaceChildren();
      resolve();
    };
    window.addEventListener("resize", check);
  });
}
