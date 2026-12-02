import { t } from "@pewterdesk/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  bounds,
  categoryOf,
  EXEC_IN,
  type Graph,
  type GraphEdge,
  type GraphPortType,
  heightOf,
  outType,
  type ParamValue,
  portPoint,
  portVar,
  SPECS,
  widthOf,
} from "../../../lib/strategyGraph";
import { NodeCard } from "./NodeCard";

export interface View {
  x: number;
  y: number;
  k: number;
}

export const wireKey = (e: GraphEdge) => `${e.from}.${e.out}>${e.to}.${e.input}`;

/** A wire being drawn from a port. */
export interface Pending {
  node: string;
  port: string;
  dir: "in" | "out";
  ty: GraphPortType;
}

const MIN_K = 0.2;
const MAX_K = 2;

const curve = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  const dx = Math.max(40, Math.abs(b.x - a.x) * 0.5);
  return `M${a.x} ${a.y}C${a.x + dx} ${a.y} ${b.x - dx} ${b.y} ${b.x} ${b.y}`;
};

/** The port an element is, or is in. */
function portOf(el: Element | null): Pending | undefined {
  const p = el?.closest<HTMLElement>(".gx-port");
  const { node, port, dir, ty } = p?.dataset ?? {};
  if (!node || !port || (dir !== "in" && dir !== "out") || !ty) return undefined;
  return { node, port, dir, ty: ty as GraphPortType };
}

type Drag =
  | { kind: "pan"; sx: number; sy: number; vx: number; vy: number }
  | { kind: "move"; sx: number; sy: number; ids: string[]; moved: boolean }
  | { kind: "box"; sx: number; sy: number; add: Set<string> }
  | { kind: "wire"; from: Pending };

export function GraphCanvas({
  graph,
  view,
  onView,
  selected,
  selectedWire,
  hand,
  errors,
  onSelect,
  onSelectWire,
  onMove,
  onConnect,
  onDetach,
  onParam,
  onQuickAdd,
  onDropKind,
}: {
  graph: Graph;
  view: View;
  onView: (v: View) => void;
  selected: ReadonlySet<string>;
  selectedWire?: string;
  /** Pan with the left button (the hand tool, or Space held). */
  hand: boolean;
  /** Nodes with a problem that stops the run. */
  errors: ReadonlySet<string>;
  onSelect: (ids: Set<string>) => void;
  onSelectWire: (key: string | undefined) => void;
  onMove: (ids: readonly string[], dx: number, dy: number) => void;
  /** Wires two ports; an error to show, if it can't be. */
  onConnect: (from: string, out: string, to: string, input: string) => string | undefined;
  /** Takes a wire off, for re-routing. */
  onDetach: (e: GraphEdge) => void;
  onParam: (node: string, id: string, v: ParamValue) => void;
  /** Asks for a node at a point: double-click, or a wire let go in space. */
  onQuickAdd: (
    screen: { x: number; y: number },
    world: { x: number; y: number },
    pending?: Pending,
  ) => void;
  onDropKind: (kind: string, world: { x: number; y: number }) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const [offset, setOffset] = useState<{ ids: Set<string>; dx: number; dy: number }>();
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number }>();
  const [loose, setLoose] = useState<{ from: Pending; x: number; y: number }>();
  // The port a wire being drawn is over, lit up.
  const target = useRef<HTMLElement | null>(null);
  const light = useCallback((el: HTMLElement | null) => {
    if (target.current === el) return;
    target.current?.classList.remove("target");
    el?.classList.add("target");
    target.current = el;
  }, []);
  const [flash, setFlash] = useState<string>();
  const [panning, setPanning] = useState(false);
  const [size, setSize] = useState({ w: 800, h: 600 });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(undefined), 2200);
    return () => clearTimeout(id);
  }, [flash]);

  const toWorld = useCallback((cx: number, cy: number) => {
    const r = box.current?.getBoundingClientRect();
    const v = viewRef.current;
    return { x: (cx - (r?.left ?? 0) - v.x) / v.k, y: (cy - (r?.top ?? 0) - v.y) / v.k };
  }, []);

  // A node where it's drawn: moved by the drag in progress.
  const at = useCallback(
    (id: string) => {
      const n = graph.nodes.find((x) => x.id === id);
      if (!n) return undefined;
      return offset?.ids.has(id) ? { ...n, x: n.x + offset.dx, y: n.y + offset.dy } : n;
    },
    [graph.nodes, offset],
  );

  const wires = useMemo(
    () =>
      graph.edges.flatMap((e) => {
        const a = at(e.from);
        const b = at(e.to);
        const pa = a && portPoint(a, e.out, "out");
        const pb = b && portPoint(b, e.input, "in");
        const spec = a && SPECS.get(a.kind);
        const ty = (spec && outType(spec, e.out)) ?? "any";
        return pa && pb ? [{ key: wireKey(e), d: curve(pa, pb), ty, e }] : [];
      }),
    [graph.edges, at],
  );

  const onPointerDown = (e: React.PointerEvent) => {
    const el = e.target as HTMLElement;
    const port = portOf(el);
    if (port && e.button === 0) {
      e.preventDefault();
      let from = port;
      // Pulling on a wired data input picks its wire up, to move it elsewhere.
      if (port.dir === "in" && port.port !== EXEC_IN) {
        const wired = graph.edges.find((x) => x.to === port.node && x.input === port.port);
        if (wired) {
          onDetach(wired);
          from = { node: wired.from, port: wired.out, dir: "out", ty: port.ty };
        }
      }
      drag.current = { kind: "wire", from };
      const w = toWorld(e.clientX, e.clientY);
      setLoose({ from, ...w });
      return;
    }
    if (el.closest("input, select, textarea, button, fieldset, .gx-pop")) return;
    const wire = el.closest<SVGElement>(".gx-hit");
    if (wire && e.button === 0 && !hand) {
      onSelectWire(wire.dataset.key);
      return;
    }
    const nodeEl = el.closest<HTMLElement>(".gx-node");
    if (nodeEl && e.button === 0 && !hand) {
      const id = nodeEl.dataset.id ?? "";
      let next = new Set(selected);
      if (e.shiftKey || e.metaKey) {
        if (next.has(id)) next.delete(id);
        else next.add(id);
      } else if (!next.has(id)) next = new Set([id]);
      onSelect(next);
      onSelectWire(undefined);
      drag.current = { kind: "move", sx: e.clientX, sy: e.clientY, ids: [...next], moved: false };
      return;
    }
    if (e.button === 1 || hand) {
      e.preventDefault();
      drag.current = { kind: "pan", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y };
      setPanning(true);
      return;
    }
    if (e.button === 0) {
      onSelectWire(undefined);
      const add = e.shiftKey ? new Set(selected) : new Set<string>();
      if (!e.shiftKey) onSelect(new Set());
      drag.current = { kind: "box", sx: e.clientX, sy: e.clientY, add };
    }
  };

  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = drag.current;
      if (!d) return;
      if (d.kind === "pan") {
        onView({ ...viewRef.current, x: d.vx + e.clientX - d.sx, y: d.vy + e.clientY - d.sy });
      } else if (d.kind === "move") {
        const k = viewRef.current.k;
        const dx = Math.round((e.clientX - d.sx) / k);
        const dy = Math.round((e.clientY - d.sy) / k);
        if (!d.moved && Math.hypot(dx, dy) < 3) return;
        d.moved = true;
        setOffset({ ids: new Set(d.ids), dx, dy });
      } else if (d.kind === "wire") {
        const w = toWorld(e.clientX, e.clientY);
        setLoose({ from: d.from, ...w });
        const el = document
          .elementFromPoint(e.clientX, e.clientY)
          ?.closest<HTMLElement>(".gx-port");
        const over = portOf(el ?? null);
        light(over && over.dir !== d.from.dir ? (el ?? null) : null);
      } else if (d.kind === "box") {
        const r = box.current?.getBoundingClientRect();
        if (!r) return;
        const x = Math.min(e.clientX, d.sx);
        const y = Math.min(e.clientY, d.sy);
        const w = Math.abs(e.clientX - d.sx);
        const h = Math.abs(e.clientY - d.sy);
        setMarquee({ x: x - r.left, y: y - r.top, w, h });
        const a = toWorld(x, y);
        const b = toWorld(x + w, y + h);
        const next = new Set(d.add);
        for (const n of graph.nodes) {
          const inside =
            n.x < b.x && n.x + widthOf(n.kind) > a.x && n.y < b.y && n.y + heightOf(n.kind) > a.y;
          if (inside) next.add(n.id);
        }
        onSelect(next);
      }
    };
    const up = (e: PointerEvent) => {
      const d = drag.current;
      drag.current = null;
      setPanning(false);
      setMarquee(undefined);
      light(null);
      if (!d) return;
      if (d.kind === "move" && d.moved) {
        const k = viewRef.current.k;
        onMove(d.ids, Math.round((e.clientX - d.sx) / k), Math.round((e.clientY - d.sy) / k));
        setOffset(undefined);
      }
      if (d.kind === "wire") {
        setLoose(undefined);
        const under = document.elementFromPoint(e.clientX, e.clientY);
        const to = portOf(under);
        if (to && to.dir !== d.from.dir) {
          const [a, b] = d.from.dir === "out" ? [d.from, to] : [to, d.from];
          const error = onConnect(a.node, a.port, b.node, b.port);
          if (error) setFlash(error);
        } else if (!to && under && box.current?.contains(under) && !under.closest(".gx-node")) {
          onQuickAdd({ x: e.clientX, y: e.clientY }, toWorld(e.clientX, e.clientY), d.from);
        }
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  }, [graph.nodes, light, onConnect, onMove, onQuickAdd, onSelect, onView, toWorld]);

  // Scroll pans; ⌘ / Ctrl + scroll and a pinch zoom around the pointer.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = viewRef.current;
      if (e.ctrlKey || e.metaKey) {
        const r = el.getBoundingClientRect();
        const mx = e.clientX - r.left;
        const my = e.clientY - r.top;
        const k = Math.min(MAX_K, Math.max(MIN_K, v.k * Math.exp(-e.deltaY * 0.008)));
        onView({ k, x: mx - ((mx - v.x) * k) / v.k, y: my - ((my - v.y) * k) / v.k });
      } else {
        onView({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY });
      }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [onView]);

  const loosePath = (() => {
    if (!loose) return undefined;
    const n = at(loose.from.node);
    const p = n && portPoint(n, loose.from.port, loose.from.dir);
    if (!p) return undefined;
    const q = { x: loose.x, y: loose.y };
    return loose.from.dir === "out" ? curve(p, q) : curve(q, p);
  })();

  // The overview: every node, and the part on screen.
  const all = bounds(graph);
  const seen = { x: -view.x / view.k, y: -view.y / view.k, w: size.w / view.k, h: size.h / view.k };
  const mm = {
    x: Math.min(all.x, seen.x) - 40,
    y: Math.min(all.y, seen.y) - 40,
    x2: Math.max(all.x + all.w, seen.x + seen.w) + 40,
    y2: Math.max(all.y + all.h, seen.y + seen.h) + 40,
  };
  const mmW = mm.x2 - mm.x;
  const mmH = mm.y2 - mm.y;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: a drawing surface; its nodes and controls are reachable from the inspector and palette
    <div
      ref={box}
      className={`gx-canvas${hand ? " hand" : ""}${panning ? " panning" : ""}`}
      style={{
        backgroundSize: `${22 * view.k}px ${22 * view.k}px`,
        backgroundPosition: `${view.x}px ${view.y}px`,
      }}
      onPointerDown={onPointerDown}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest(".gx-node")) return;
        onQuickAdd({ x: e.clientX, y: e.clientY }, toWorld(e.clientX, e.clientY));
      }}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("application/x-pd-node")) e.preventDefault();
      }}
      onDrop={(e) => {
        const kind = e.dataTransfer.getData("application/x-pd-node");
        if (!kind) return;
        e.preventDefault();
        const w = toWorld(e.clientX, e.clientY);
        onDropKind(kind, { x: w.x - 30, y: w.y - 16 });
      }}
    >
      <div
        className="gx-layer"
        style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}
      >
        <svg className="gx-wires" aria-hidden="true">
          {wires.map((w) => (
            <g key={w.key}>
              <path
                className={`gx-wire${w.ty === "exec" ? " exec" : ""}${selectedWire === w.key ? " sel" : ""}`}
                style={{ "--c": portVar(w.ty) } as React.CSSProperties}
                d={w.d}
              />
              <path className="gx-hit" data-key={w.key} d={w.d} />
            </g>
          ))}
          {loosePath && <path className="gx-wire loose" d={loosePath} />}
        </svg>
        {graph.nodes.map((n) => {
          const spec = SPECS.get(n.kind);
          if (!spec) return null;
          const shown = at(n.id) ?? n;
          return (
            <NodeCard
              key={n.id}
              node={shown}
              spec={spec}
              graph={graph}
              selected={selected.has(n.id)}
              hasError={errors.has(n.id)}
              onParam={onParam}
            />
          );
        })}
      </div>
      {marquee && (
        <div
          className="gx-marquee"
          style={{ left: marquee.x, top: marquee.y, width: marquee.w, height: marquee.h }}
        />
      )}
      {flash && (
        <div className="gx-flash" role="status">
          {flash}
        </div>
      )}
      <button
        type="button"
        className="gx-minimap"
        title={t("bt.g.minimap")}
        aria-label={t("bt.g.minimap")}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const s = Math.max(mmW / r.width, mmH / r.height);
          const ox = (r.width - mmW / s) / 2;
          const oy = (r.height - mmH / s) / 2;
          const gx = mm.x + (e.clientX - r.left - ox) * s;
          const gy = mm.y + (e.clientY - r.top - oy) * s;
          onView({ ...view, x: size.w / 2 - gx * view.k, y: size.h / 2 - gy * view.k });
        }}
      >
        <svg viewBox={`${mm.x} ${mm.y} ${mmW} ${mmH}`} aria-hidden="true">
          {graph.nodes.map((n) => (
            <rect
              key={n.id}
              x={n.x}
              y={n.y}
              width={widthOf(n.kind)}
              height={heightOf(n.kind)}
              rx={10}
              className={selected.has(n.id) ? "sel" : undefined}
              style={{ "--h": categoryOf(n.kind).hue } as React.CSSProperties}
            />
          ))}
          <rect
            className="gx-mm-view"
            x={seen.x}
            y={seen.y}
            width={seen.w}
            height={seen.h}
            strokeWidth={mmW / 110}
            rx={8}
          />
        </svg>
      </button>
    </div>
  );
}
