import { t } from "@pewterdesk/ui";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { LuArrowRight } from "react-icons/lu";
import { keyLabel, onMac } from "../../lib/hotkeys";
import { isReloadKey } from "../../lib/reload";
import { type Box, clearOf, holeAround, nextPage, placeCard, type TourStep } from "../../lib/tour";
import { pageLabel } from "../preferences";

/** How long a page gets to show a step's target before the card does without it. */
const SETTLE_MS = 600;

interface Spot {
  hole?: Box;
  card: { left: number; top: number };
}

/** The first of the selectors with something on screen (a kept page is hidden, not gone). */
function find(selectors: readonly string[]): Element | undefined {
  for (const selector of selectors) {
    for (const el of document.querySelectorAll(selector)) {
      if (el.getClientRects().length > 0) return el;
    }
  }
  return undefined;
}

/**
 * The walkthrough: the app dimmed but for the part being explained, a card
 * beside it saying what it's for, and Next, Back and Skip (or the arrow keys
 * and Esc), with a way past the rest of a page's steps. A modal dialog, so
 * nothing behind it can be clicked or typed into meanwhile. `onStep` puts each
 * step's page on screen.
 */
export function Tour({
  steps,
  onStep,
  onClose,
}: {
  steps: readonly TourStep[];
  onStep: (step: TourStep) => void;
  /** Finished or skipped. */
  onClose: () => void;
}) {
  const id = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const [index, setIndex] = useState(0);
  const [spot, setSpot] = useState<Spot>();
  const step = steps[index];
  const last = index === steps.length - 1;
  // Past the rest of this page's steps: offered while it has more to show.
  const skipTo = nextPage(steps, index);
  const skipPage = skipTo !== undefined && skipTo > index + 1 ? steps[skipTo]?.page : undefined;

  const go = (by: -1 | 1) => {
    if (by === 1 && last) onClose();
    else setIndex((i) => Math.max(0, Math.min(i + by, steps.length - 1)));
  };

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  // Enter goes on: focused once the card shows, as a hidden button can't be.
  const placed = spot !== undefined;
  useEffect(() => {
    if (placed) nextRef.current?.focus();
  }, [placed]);

  const onStepRef = useRef(onStep);
  onStepRef.current = onStep;
  useEffect(() => {
    if (step) onStepRef.current(step);
  }, [step]);

  // Followed frame by frame: the page under it is still loading, panels
  // settle and the window resizes, and the light stays on its target.
  useEffect(() => {
    if (!step) return;
    const began = performance.now();
    let frame = 0;
    let scrolled = false;
    const follow = () => {
      frame = requestAnimationFrame(follow);
      const card = cardRef.current;
      if (!card) return;
      const target = find(step.target);
      // A page just opened: hold still while its target may yet come.
      if (!target && step.target.length > 0 && performance.now() - began < SETTLE_MS) return;
      if (target && !scrolled) {
        scrolled = true;
        target.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
      const view = { width: window.innerWidth, height: window.innerHeight };
      const hole = target && holeAround(target.getBoundingClientRect(), view);
      const size = { width: card.offsetWidth, height: card.offsetHeight };
      // Toasts sit above every dialog, so the card keeps out from under them.
      const toasts = find([".pd-toasts"])?.getBoundingClientRect();
      const next: Spot = { hole, card: clearOf(placeCard(hole, size, view), size, toasts) };
      setSpot((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next));
    };
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, [step]);

  // The app's own shortcuts wait: they'd change the page under the tour.
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isReloadKey(e, onMac())) return;
      e.stopImmediatePropagation();
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "ArrowRight") goRef.current(1);
      else if (e.key === "ArrowLeft") goRef.current(-1);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  if (!step) return null;
  return (
    <dialog
      ref={dialogRef}
      className="tour"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-body`}
      // Esc skips.
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // A click on the dimmed app keeps the focus on the card's buttons.
      onMouseDown={(e) => e.preventDefault()}
    >
      <div
        className="tour-light"
        data-on={spot?.hole !== undefined || undefined}
        style={spot?.hole ?? { left: "50%", top: "50%", width: 0, height: 0 }}
        aria-hidden
      />
      <div ref={cardRef} className="tour-card" data-placed={placed || undefined} style={spot?.card}>
        <div className="tour-top">
          <span>{pageLabel(step.page)}</span>
          {index > 0 && skipTo !== undefined && skipPage && (
            <button type="button" onClick={() => setIndex(skipTo)}>
              {t("tour.skipTo", { page: pageLabel(skipPage) })}
              <LuArrowRight size={12} aria-hidden />
            </button>
          )}
        </div>
        <div className="tour-text" aria-live="polite">
          <h2 id={`${id}-title`}>{t(step.title)}</h2>
          <p id={`${id}-body`}>{t(step.body, { key: `${keyLabel("mod", onMac())} K` })}</p>
        </div>
        <div className="tour-bar" aria-hidden>
          <div style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
        </div>
        <footer className="tour-foot">
          <span className="tour-count pd-num">
            {t("tour.stepOf", { step: index + 1, total: steps.length })}
          </span>
          {!last && (
            <button type="button" className="tour-skip" onClick={onClose}>
              {t("tour.skip")}
            </button>
          )}
          {index > 0 && (
            <button type="button" className="tour-back" onClick={() => go(-1)}>
              {t("tour.back")}
            </button>
          )}
          <button type="button" className="tour-next" ref={nextRef} onClick={() => go(1)}>
            {t(index === 0 ? "tour.start" : last ? "tour.done" : "tour.next")}
          </button>
        </footer>
      </div>
    </dialog>
  );
}
