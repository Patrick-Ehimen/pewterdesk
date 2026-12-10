import { afterEach, describe, expect, it, vi } from "vitest";
import { onWidthChange } from "./viewport";

/** A window whose size the test sets, firing `resize` as a browser would. */
function fakeWindow(width: number) {
  const listeners = new Set<() => void>();
  const win = {
    innerWidth: width,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  };
  vi.stubGlobal("window", win);
  return {
    resize(to: number) {
      win.innerWidth = to;
      for (const fn of listeners) fn();
    },
    listening: () => listeners.size,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("onWidthChange", () => {
  it("ignores a resize that only changes the height, as the keyboard does", () => {
    const win = fakeWindow(1280);
    const fn = vi.fn();
    onWidthChange(fn);
    win.resize(1280);
    expect(fn).not.toHaveBeenCalled();
  });

  it("calls back when the width changes, once per change", () => {
    const win = fakeWindow(1280);
    const fn = vi.fn();
    onWidthChange(fn);
    win.resize(800);
    win.resize(800);
    win.resize(1280);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("stops listening when asked", () => {
    const win = fakeWindow(1280);
    const stop = onWidthChange(() => {});
    stop();
    expect(win.listening()).toBe(0);
  });
});
