import type { GraphEdge } from "@pewterdesk/core";
import { t } from "@pewterdesk/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LuChevronRight,
  LuCopy,
  LuDownload,
  LuFullscreen,
  LuHand,
  LuLayoutGrid,
  LuMaximize,
  LuMinus,
  LuMousePointer2,
  LuPanelLeftClose,
  LuPanelRightClose,
  LuPlus,
  LuRedo2,
  LuSearch,
  LuStickyNote,
  LuTrash2,
  LuUndo2,
  LuUpload,
  LuX,
} from "react-icons/lu";
import {
  bounds,
  CATEGORIES,
  categoryName,
  categoryOf,
  connect,
  EXEC_IN,
  fits,
  type Graph,
  graphFromJson,
  graphParams,
  heightOf,
  inputName,
  newNode,
  newNodeId,
  nodeDesc,
  nodeName,
  outline,
  outputName,
  type ParamValue,
  PORT_TYPES,
  paramOf,
  portVar,
  problems,
  SPECS,
  tidy,
  typeName,
  widthOf,
} from "../../../lib/strategyGraph";
import { Rail, useFold } from "./Fold";
import { GraphCanvas, type Pending, type View, wireKey } from "./GraphCanvas";
import { ParamControl, sourceOf } from "./NodeCard";

type Tab = "node" | "strategy" | "problems";

/**
 * The canvas builder for a strategy drawn as nodes: the palette of every
 * node the engine runs, the canvas, and an inspector for the picked node,
 * the strategy in words and what stops it running.
 */
export function GraphBuilder({
  graph,
  name,
  onChange,
  stepsFolded = false,
  onFoldSteps,
}: {
  graph: Graph;
  /** For the file name of an export. */
  name: string;
  onChange: (g: Graph) => void;
  /** Whether the builder's steps, left of the canvas, are minimized. */
  stepsFolded?: boolean;
  onFoldSteps?: (folded: boolean) => void;
}) {
  // The panels either side minimize to a rail; Focus minimizes them all, for the canvas alone.
  const [paletteFolded, foldPalette] = useFold("palette");
  const [inspectorFolded, foldInspector] = useFold("inspector");
  const focused = paletteFolded && inspectorFolded && (stepsFolded || !onFoldSteps);
  const focus = (on: boolean) => {
    foldPalette(on);
    foldInspector(on);
    onFoldSteps?.(on);
  };
  // Undo and redo: the graphs before and after, each change one step.
  const past = useRef<Graph[]>([]);
  const future = useRef<Graph[]>([]);
  const latest = useRef(graph);
  latest.current = graph;
  const change = useCallback(
    (next: Graph, keep = true) => {
      if (keep) {
        past.current = [...past.current.slice(-99), latest.current];
        future.current = [];
      }
      onChange(next);
    },
    [onChange],
  );
  const undo = () => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(latest.current);
    onChange(prev);
  };
  const redo = () => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(latest.current);
    onChange(next);
  };
  // A setting typed into keeps one step per field, not one per keystroke.
  const typing = useRef<string | undefined>(undefined);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [wire, setWire] = useState<string>();
  const [view, setView] = useState<View>({ x: 40, y: 40, k: 0.8 });
  const [tool, setTool] = useState<"select" | "hand">("select");
  const [space, setSpace] = useState(false);
  const [tab, setTab] = useState<Tab>("node");
  const [quick, setQuick] = useState<{
    screen: { x: number; y: number };
    world: { x: number; y: number };
    pending?: Pending;
  }>();
  const area = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [bad, setBad] = useState(false);

  const issues = useMemo(() => problems(graph), [graph]);
  const errorNodes = useMemo(
    () => new Set(issues.flatMap((p) => (p.level === "error" && p.node ? [p.node] : []))),
    [issues],
  );

  const fitView = useCallback(() => {
    const el = area.current?.querySelector<HTMLElement>(".gx-canvas");
    if (!el || latest.current.nodes.length === 0) return;
    const b = bounds(latest.current);
    const w = el.clientWidth;
    const h = el.clientHeight;
    const k = Math.min(1.1, Math.max(0.45, Math.min((w - 80) / b.w, (h - 120) / b.h)));
    const x = b.w * k < w - 80 ? (w - b.w * k) / 2 - b.x * k : 40 - b.x * k;
    const y = b.h * k < h - 100 ? (h - 40 - b.h * k) / 2 - b.y * k : 56 - b.y * k;
    setView({ x, y, k });
  }, []);
  // Fitted once it has a size.
  useEffect(() => {
    const id = requestAnimationFrame(fitView);
    return () => cancelAnimationFrame(id);
  }, [fitView]);

  const taken = (id: string) => latest.current.nodes.some((n) => n.id === id);
  const add = (kind: string, at: { x: number; y: number }) => {
    const n = newNode(kind, at.x, at.y, newNodeId(kind, taken));
    change({ ...latest.current, nodes: [...latest.current.nodes, n] });
    setSelected(new Set([n.id]));
    setTab("node");
    return n;
  };
  const center = () => {
    const el = area.current?.querySelector<HTMLElement>(".gx-canvas");
    return {
      x: ((el?.clientWidth ?? 800) / 2 - view.x) / view.k - 120,
      y: ((el?.clientHeight ?? 600) / 2 - view.y) / view.k - 60,
    };
  };

  const remove = () => {
    const g = latest.current;
    if (wire) {
      change({ ...g, edges: g.edges.filter((e) => wireKey(e) !== wire) });
      setWire(undefined);
      return;
    }
    if (selected.size === 0) return;
    change({
      ...g,
      nodes: g.nodes.filter((n) => !selected.has(n.id)),
      edges: g.edges.filter((e) => !selected.has(e.from) && !selected.has(e.to)),
    });
    setSelected(new Set());
  };

  const duplicate = () => {
    const g = latest.current;
    if (selected.size === 0) return;
    const names = new Map<string, string>();
    const copies = g.nodes
      .filter((n) => selected.has(n.id))
      .map((n) => {
        const id = newNodeId(n.kind, (x) => taken(x) || [...names.values()].includes(x));
        names.set(n.id, id);
        return { ...n, id, params: structuredClone(n.params), x: n.x + 40, y: n.y + 40 };
      });
    const wires = g.edges
      .filter((e) => names.has(e.from) && names.has(e.to))
      .map((e) => ({ ...e, from: names.get(e.from) ?? e.from, to: names.get(e.to) ?? e.to }));
    change({ ...g, nodes: [...g.nodes, ...copies], edges: [...g.edges, ...wires] });
    setSelected(new Set(copies.map((c) => c.id)));
  };

  const onParam = useCallback(
    (node: string, id: string, v: ParamValue) => {
      const g = latest.current;
      const key = `${node}.${id}`;
      const keep = typing.current !== key;
      typing.current = key;
      change(
        {
          ...g,
          nodes: g.nodes.map((n) =>
            n.id === node ? { ...n, params: { ...n.params, [id]: v } } : n,
          ),
        },
        keep,
      );
    },
    [change],
  );

  const onMove = useCallback(
    (ids: readonly string[], dx: number, dy: number) => {
      typing.current = undefined;
      const g = latest.current;
      const set = new Set(ids);
      change({
        ...g,
        nodes: g.nodes.map((n) => (set.has(n.id) ? { ...n, x: n.x + dx, y: n.y + dy } : n)),
      });
    },
    [change],
  );

  const onConnect = useCallback(
    (from: string, out: string, to: string, input: string): string | undefined => {
      typing.current = undefined;
      const r = connect(latest.current, from, out, to, input);
      if ("error" in r) return r.error || undefined;
      change(r);
      return undefined;
    },
    [change],
  );

  const onDetach = useCallback(
    (e: GraphEdge) => {
      const g = latest.current;
      change({ ...g, edges: g.edges.filter((x) => wireKey(x) !== wireKey(e)) });
    },
    [change],
  );

  const onQuickAdd = useCallback(
    (screen: { x: number; y: number }, world: { x: number; y: number }, pending?: Pending) =>
      setQuick({ screen, world, pending }),
    [],
  );

  /** A node from the quick add, wired to the port it was asked from. */
  const pick = (kind: string) => {
    if (!quick) return;
    const spec = SPECS.get(kind);
    const p = quick.pending;
    const at =
      p?.dir === "in"
        ? { x: quick.world.x - widthOf(kind) - 20, y: quick.world.y - 20 }
        : { x: quick.world.x + 10, y: quick.world.y - 20 };
    const n = add(kind, at);
    setQuick(undefined);
    if (!p || !spec) return;
    // The node was just added through `change`; wire it without a second step.
    const g = latest.current;
    const withNode = g.nodes.some((x) => x.id === n.id) ? g : { ...g, nodes: [...g.nodes, n] };
    let r: ReturnType<typeof connect> | undefined;
    if (p.dir === "out") {
      const input =
        p.ty === "exec"
          ? EXEC_IN
          : spec.inputs.find((i) => i.ty !== "setting" && fits(p.ty, i.ty))?.id;
      if (input) r = connect(withNode, p.node, p.port, n.id, input);
    } else {
      const out =
        p.ty === "exec" ? spec.execOut[0] : spec.outputs.find((o) => fits(o.ty, p.ty))?.id;
      if (out) r = connect(withNode, n.id, out, p.node, p.port);
    }
    if (r && !("error" in r)) change(r, false);
  };

  // Keys, while the pointer or focus is in the builder and not typing.
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (!area.current?.contains(el) && el !== document.body) return;
      if (el.closest("input, textarea, select, [contenteditable]")) return;
      const mod = e.metaKey || e.ctrlKey;
      const k = e.key.toLowerCase();
      if (k === " ") {
        setSpace(true);
        e.preventDefault();
      } else if (k === "backspace" || k === "delete") {
        remove();
        e.preventDefault();
      } else if (mod && k === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (mod && k === "d") {
        e.preventDefault();
        duplicate();
      } else if (mod && k === "a") {
        e.preventDefault();
        setSelected(new Set(latest.current.nodes.map((n) => n.id)));
      } else if (!mod && k === "f") fitView();
      else if (!mod && k === "\\") focus(!focused);
      else if (!mod && k === "v") setTool("select");
      else if (!mod && k === "h") setTool("hand");
      else if (k === "escape") {
        setSelected(new Set());
        setWire(undefined);
        setQuick(undefined);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === " ") setSpace(false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  });

  const zoom = (f: number) => {
    const el = area.current?.querySelector<HTMLElement>(".gx-canvas");
    const mx = (el?.clientWidth ?? 800) / 2;
    const my = (el?.clientHeight ?? 600) / 2;
    const k = Math.min(2, Math.max(0.2, f === 0 ? 1 : view.k * f));
    setView({ k, x: mx - ((mx - view.x) * k) / view.k, y: my - ((my - view.y) * k) / view.k });
  };

  const exportFile = () => {
    const blob = new Blob([JSON.stringify(graph, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${name.replace(/[^\w-]+/g, "-").toLowerCase() || "strategy"}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const errors = issues.filter((p) => p.level === "error").length;
  const warns = issues.length - errors;
  const only = selected.size === 1 ? graph.nodes.find((n) => selected.has(n.id)) : undefined;

  return (
    <div
      className="gx"
      ref={area}
      style={{
        gridTemplateColumns: `${paletteFolded ? "40px" : "236px"} minmax(0, 1fr) ${inspectorFolded ? "40px" : "300px"}`,
      }}
    >
      {paletteFolded ? (
        <Rail label={t("bt.g.nodes")} side="left" onOpen={() => foldPalette(false)} />
      ) : (
        <Palette onAdd={(kind) => add(kind, center())} onFold={() => foldPalette(true)} />
      )}
      <div className="gx-center lab-panel">
        <div className="gx-bar">
          <button
            type="button"
            className={`gx-status ${errors ? "bad" : warns ? "warn" : "ok"}`}
            onClick={() => setTab("problems")}
          >
            <i />
            {errors
              ? t("bt.g.status.fix", { n: errors })
              : warns
                ? `${t("bt.g.status.ready")} · ${t("bt.g.status.warn", { n: warns })}`
                : t("bt.g.status.ready")}
          </button>
          <span className="lab-grow" />
          <button
            type="button"
            className={`lab-btn small ghost${focused ? " on" : ""}`}
            title={t(focused ? "bt.g.unfocusTip" : "bt.g.focusTip")}
            aria-pressed={focused}
            onClick={() => focus(!focused)}
          >
            <LuFullscreen size={13} aria-hidden />
            {t(focused ? "bt.g.unfocus" : "bt.g.focus")}
          </button>
          <button
            type="button"
            className="lab-btn small ghost"
            title={t("bt.g.tidyTip")}
            onClick={() => {
              change(tidy(latest.current));
              requestAnimationFrame(fitView);
            }}
          >
            <LuLayoutGrid size={13} aria-hidden />
            {t("bt.g.tidy")}
          </button>
          <button type="button" className="lab-btn small" onClick={() => file.current?.click()}>
            <LuUpload size={13} aria-hidden />
            {t("bt.g.import")}
          </button>
          <button type="button" className="lab-btn small" onClick={exportFile}>
            <LuDownload size={13} aria-hidden />
            {t("bt.g.export")}
          </button>
          <input
            ref={file}
            type="file"
            accept="application/json,.json"
            hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (!f) return;
              const g = graphFromJson(await f.text());
              setBad(!g);
              if (g) {
                change(g);
                requestAnimationFrame(fitView);
              }
            }}
          />
        </div>
        <div className="gx-stage">
          <GraphCanvas
            graph={graph}
            view={view}
            onView={setView}
            selected={selected}
            selectedWire={wire}
            hand={tool === "hand" || space}
            errors={errorNodes}
            onSelect={(s) => {
              setSelected(s);
              if (s.size > 0) setTab("node");
            }}
            onSelectWire={setWire}
            onMove={onMove}
            onConnect={onConnect}
            onDetach={onDetach}
            onParam={onParam}
            onQuickAdd={onQuickAdd}
            onDropKind={(kind, at) => add(kind, at)}
          />
          {bad && (
            <div className="gx-flash" role="alert">
              {t("bt.g.importBad")}
              <button type="button" aria-label={t("bt.g.delete")} onClick={() => setBad(false)}>
                <LuX size={12} aria-hidden />
              </button>
            </div>
          )}
          <p className="gx-hint">{t("bt.g.hint")}</p>
          <div className="gx-tools" role="toolbar">
            <ToolBtn
              on={tool === "select" && !space}
              title={t("bt.g.select")}
              onClick={() => setTool("select")}
            >
              <LuMousePointer2 size={14} />
            </ToolBtn>
            <ToolBtn
              on={tool === "hand" || space}
              title={t("bt.g.pan")}
              onClick={() => setTool("hand")}
            >
              <LuHand size={14} />
            </ToolBtn>
            <span className="gx-sep-v" />
            <ToolBtn title={t("bt.g.zoomOut")} onClick={() => zoom(1 / 1.2)}>
              <LuMinus size={14} />
            </ToolBtn>
            <button
              type="button"
              className="gx-zoom"
              title={t("bt.g.zoomReset")}
              onClick={() => zoom(0)}
            >
              {Math.round(view.k * 100)}%
            </button>
            <ToolBtn title={t("bt.g.zoomIn")} onClick={() => zoom(1.2)}>
              <LuPlus size={14} />
            </ToolBtn>
            <span className="gx-sep-v" />
            <ToolBtn title={t("bt.g.undo")} onClick={undo}>
              <LuUndo2 size={14} />
            </ToolBtn>
            <ToolBtn title={t("bt.g.redo")} onClick={redo}>
              <LuRedo2 size={14} />
            </ToolBtn>
            <span className="gx-sep-v" />
            <ToolBtn title={t("bt.g.fit")} onClick={fitView}>
              <LuMaximize size={14} />
            </ToolBtn>
            <ToolBtn title={t("bt.g.addNote")} onClick={() => add("note", center())}>
              <LuStickyNote size={14} />
            </ToolBtn>
          </div>
        </div>
      </div>
      {inspectorFolded ? (
        <Rail label={t("bt.g.tabNode")} side="right" onOpen={() => foldInspector(false)} />
      ) : (
        <Inspector
          onFold={() => foldInspector(true)}
          graph={graph}
          tab={tab}
          onTab={setTab}
          node={only}
          count={selected.size}
          issues={issues}
          onParam={onParam}
          onChange={(g) => change(g)}
          onDuplicate={duplicate}
          onDelete={remove}
          onFocus={(id) => {
            const n = graph.nodes.find((x) => x.id === id);
            const el = area.current?.querySelector<HTMLElement>(".gx-canvas");
            if (!n || !el) return;
            setSelected(new Set([id]));
            setView((v) => ({
              ...v,
              x: el.clientWidth / 2 - (n.x + widthOf(n.kind) / 2) * v.k,
              y: el.clientHeight / 2 - (n.y + heightOf(n.kind) / 2) * v.k,
            }));
          }}
        />
      )}
      {quick && (
        <QuickAdd
          at={quick.screen}
          pending={quick.pending}
          onPick={pick}
          onClose={() => setQuick(undefined)}
        />
      )}
    </div>
  );
}

function ToolBtn({
  on,
  title,
  onClick,
  children,
}: {
  on?: boolean;
  title: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      className={on ? "on" : undefined}
      title={title}
      aria-label={title}
      aria-pressed={on}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** Every node, by group: click to add one in the middle, or drag it onto the canvas. */
function Palette({ onAdd, onFold }: { onAdd: (kind: string) => void; onFold: () => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Set<string>>(() => new Set(["structure", "zones"]));
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.key === "/" && !el.closest("input, textarea, select")) {
        e.preventDefault();
        search.current?.focus();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  const words = q.trim().toLowerCase();
  const groups = CATEGORIES.map((c) => ({
    ...c,
    items: [...SPECS.values()].filter(
      (s) =>
        s.category === c.id &&
        (!words ||
          `${nodeName(s.kind)} ${nodeDesc(s.kind)} ${categoryName(c.id)}`
            .toLowerCase()
            .includes(words)),
    ),
  })).filter((g) => g.items.length > 0);
  return (
    <aside className="gx-palette lab-panel">
      <div className="gx-search-row">
        <label className="gx-search">
          <LuSearch size={13} aria-hidden />
          <input
            ref={search}
            value={q}
            placeholder={`${t("bt.g.search")}  /`}
            aria-label={t("bt.g.search")}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <button
          type="button"
          className="gx-fold"
          title={t("bt.g.fold", { panel: t("bt.g.nodes") })}
          aria-label={t("bt.g.fold", { panel: t("bt.g.nodes") })}
          onClick={onFold}
        >
          <LuPanelLeftClose size={15} aria-hidden />
        </button>
      </div>
      <div className="gx-groups">
        {groups.length === 0 && <p className="lab-dim gx-none">{t("bt.g.noMatch")}</p>}
        {groups.map((g) => {
          const shown = words !== "" || open.has(g.id);
          return (
            <div key={g.id} className={`gx-group${shown ? " open" : ""}`}>
              <button
                type="button"
                className="gx-group-h"
                aria-expanded={shown}
                style={{ "--h": g.hue } as React.CSSProperties}
                onClick={() =>
                  setOpen((o) => {
                    const n = new Set(o);
                    if (n.has(g.id)) n.delete(g.id);
                    else n.add(g.id);
                    return n;
                  })
                }
              >
                <LuChevronRight size={12} className="gx-chev" aria-hidden />
                <span className="gx-mark">{g.mark}</span>
                {categoryName(g.id)}
                <span className="gx-n">{g.items.length}</span>
              </button>
              {shown && (
                <div className="gx-items">
                  {g.items.map((s) => (
                    <button
                      key={s.kind}
                      type="button"
                      className="gx-item"
                      draggable
                      title={nodeDesc(s.kind)}
                      onDragStart={(e) => {
                        e.dataTransfer.setData("application/x-pd-node", s.kind);
                        e.dataTransfer.effectAllowed = "copy";
                      }}
                      onClick={() => onAdd(s.kind)}
                    >
                      {nodeName(s.kind)}
                      <span className="gx-dots">
                        {s.outputs.slice(0, 4).map((o) => (
                          <i key={o.id} style={{ "--c": portVar(o.ty) } as React.CSSProperties} />
                        ))}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="gx-legend">
        {PORT_TYPES.map((ty) => (
          <span key={ty}>
            <i
              className={ty === "exec" ? "sq" : undefined}
              style={{ "--c": portVar(ty) } as React.CSSProperties}
            />
            {typeName(ty)}
          </span>
        ))}
      </div>
    </aside>
  );
}

/** A search over the nodes, at a point; only those that fitView the wire it came from. */
function QuickAdd({
  at,
  pending,
  onPick,
  onClose,
}: {
  at: { x: number; y: number };
  pending?: Pending;
  onPick: (kind: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [onClose]);
  const words = q.trim().toLowerCase();
  const list = [...SPECS.values()]
    .filter((s) => {
      if (words && !`${nodeName(s.kind)} ${categoryName(s.category)}`.toLowerCase().includes(words))
        return false;
      if (!pending) return true;
      if (pending.dir === "out")
        return pending.ty === "exec"
          ? s.execIn
          : s.inputs.some((x) => x.ty !== "setting" && fits(pending.ty, x.ty));
      return pending.ty === "exec"
        ? s.execOut.length > 0
        : s.outputs.some((o) => fits(o.ty, pending.ty));
    })
    .slice(0, 40);
  const cur = Math.min(i, Math.max(0, list.length - 1));
  return (
    <div
      ref={box}
      className="gx-quick"
      style={{
        left: Math.min(at.x, window.innerWidth - 320),
        top: Math.min(at.y, window.innerHeight - 380),
      }}
    >
      <input
        // biome-ignore lint/a11y/noAutofocus: opened by the user's own double-click or wire, to type into
        autoFocus
        value={q}
        placeholder={pending ? t("bt.g.addFits") : t("bt.g.add")}
        aria-label={t("bt.g.add")}
        onChange={(e) => {
          setQ(e.target.value);
          setI(0);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setI(Math.min(cur + 1, list.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setI(Math.max(cur - 1, 0));
          } else if (e.key === "Enter") {
            const hit = list[cur];
            if (hit) onPick(hit.kind);
          } else if (e.key === "Escape") onClose();
        }}
      />
      <div className="gx-quick-list">
        {list.length === 0 && <p className="lab-dim gx-none">{t("bt.g.nothingFits")}</p>}
        {list.map((s, k) => (
          <button
            key={s.kind}
            type="button"
            className={k === cur ? "on" : undefined}
            onMouseEnter={() => setI(k)}
            onClick={() => onPick(s.kind)}
          >
            <span>{nodeName(s.kind)}</span>
            <small>{categoryName(s.category)}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

function Inspector({
  onFold,
  graph,
  tab,
  onTab,
  node,
  count,
  issues,
  onParam,
  onChange,
  onDuplicate,
  onDelete,
  onFocus,
}: {
  onFold: () => void;
  graph: Graph;
  tab: Tab;
  onTab: (t: Tab) => void;
  node?: Graph["nodes"][number];
  count: number;
  issues: ReturnType<typeof problems>;
  onParam: (node: string, id: string, v: ParamValue) => void;
  onChange: (g: Graph) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onFocus: (id: string) => void;
}) {
  const spec = node && SPECS.get(node.kind);
  return (
    <aside className="gx-inspector lab-panel">
      <div className="gx-tabs" role="tablist">
        {(["node", "strategy", "problems"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className={tab === k ? "on" : undefined}
            onClick={() => onTab(k)}
          >
            {t(
              k === "node"
                ? "bt.g.tabNode"
                : k === "strategy"
                  ? "bt.g.tabStrategy"
                  : "bt.g.tabProblems",
            )}
            {k === "problems" && issues.length > 0 && (
              <span className="lab-count">{issues.length}</span>
            )}
          </button>
        ))}
        <button
          type="button"
          className="gx-fold"
          title={t("bt.g.fold", { panel: t("bt.g.tabNode") })}
          aria-label={t("bt.g.fold", { panel: t("bt.g.tabNode") })}
          onClick={onFold}
        >
          <LuPanelRightClose size={15} aria-hidden />
        </button>
      </div>
      <div className="gx-insp">
        {tab === "problems" &&
          (issues.length === 0 ? (
            <p className="lab-dim gx-none">{t("bt.g.none")}</p>
          ) : (
            issues.map((p) => (
              <button
                key={`${p.node ?? ""}${p.text}`}
                type="button"
                className={`gx-problem ${p.level}`}
                disabled={!p.node}
                onClick={() => p.node && onFocus(p.node)}
              >
                <i />
                {p.text}
              </button>
            ))
          ))}

        {tab === "strategy" && (
          <>
            <div className="gx-said">
              {outline(graph).map((l, k) => (
                <button
                  // biome-ignore lint/suspicious/noArrayIndexKey: lines have no ids; their order is what they are
                  key={k}
                  type="button"
                  style={{ paddingLeft: 8 + l.depth * 14 }}
                  disabled={!l.node}
                  onClick={() => l.node && onFocus(l.node)}
                >
                  {l.text}
                </button>
              ))}
              {outline(graph).length === 0 && <p className="lab-dim">{t("bt.g.say.empty")}</p>}
            </div>
            <span className="lab-label gx-sect">{t("bt.g.size")}</span>
            <dl className="gx-kv">
              <dt>{t("bt.g.sizeNodes")}</dt>
              <dd>{graph.nodes.length}</dd>
              <dt>{t("bt.g.sizeWires")}</dt>
              <dd>{graph.edges.length}</dd>
              <dt>{t("bt.g.sizeSettings")}</dt>
              <dd>{graphParams(graph).length}</dd>
            </dl>
            <label className="gx-field">
              <span>{t("bt.g.leverage")}</span>
              <input
                className="gx-ctl wide num"
                type="number"
                min={1}
                max={50}
                step={1}
                value={graph.maxLeverage ?? 10}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  if (v >= 1 && v <= 50) onChange({ ...graph, maxLeverage: v });
                }}
              />
            </label>
          </>
        )}

        {tab === "node" &&
          (!node || !spec ? (
            <div className="gx-none">
              <p className="lab-dim">
                {count > 1 ? t("bt.g.picked", { n: count }) : t("bt.g.pickNode")}
              </p>
              {count > 1 && (
                <div className="gx-acts">
                  <button type="button" className="lab-btn small" onClick={onDuplicate}>
                    <LuCopy size={12} aria-hidden />
                    {t("bt.g.duplicate")}
                  </button>
                  <button type="button" className="lab-btn small" onClick={onDelete}>
                    <LuTrash2 size={12} aria-hidden />
                    {t("bt.g.delete")}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <span
                className="gx-cat"
                style={{ "--h": categoryOf(node.kind).hue } as React.CSSProperties}
              >
                {categoryName(spec.category)}
              </span>
              <h3>{nodeName(node.kind)}</h3>
              <p className="gx-desc">{nodeDesc(node.kind)}</p>
              {(spec.execIn || spec.execOut.length > 0) && (
                <dl className="gx-kv">
                  <dt>{t("bt.g.flow")}</dt>
                  <dd>
                    {spec.execIn ? t("bt.g.flowIn") : ""}
                    {spec.execIn && spec.execOut.length > 0 ? " → " : ""}
                    {spec.execOut.map((x) => outputName(x, true)).join(" / ")}
                  </dd>
                </dl>
              )}
              {spec.inputs.length > 0 && node.kind !== "note" && (
                <>
                  <span className="lab-label gx-sect">{t("bt.g.inputs")}</span>
                  {spec.inputs.map((i) => {
                    const wired = graph.edges.find((e) => e.to === node.id && e.input === i.id);
                    return (
                      <div key={i.id} className="gx-prm">
                        {i.ty !== "setting" && (
                          <i
                            className="gx-dot"
                            style={{ "--c": portVar(i.ty) } as React.CSSProperties}
                          />
                        )}
                        <span className="gx-prm-lb">
                          {inputName(i.id)}
                          {i.optional && <em> · {t("bt.g.optional")}</em>}
                        </span>
                        {wired ? (
                          <>
                            <span className="gx-wired">
                              {t("bt.g.from", { node: sourceOf(graph, node.id, i.id) ?? "" })}
                            </span>
                            <button
                              type="button"
                              className="gx-unwire"
                              title={t("bt.g.unwire")}
                              aria-label={t("bt.g.unwire")}
                              onClick={() =>
                                onChange({
                                  ...graph,
                                  edges: graph.edges.filter((e) => e !== wired),
                                })
                              }
                            >
                              <LuX size={12} aria-hidden />
                            </button>
                          </>
                        ) : i.param ? (
                          <ParamControl
                            wide
                            input={i}
                            value={paramOf(node, i.id)}
                            onChange={(v) => onParam(node.id, i.id, v)}
                          />
                        ) : (
                          <span className="gx-need">
                            {t("bt.g.wireA", { type: typeName(i.ty).toLowerCase() })}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </>
              )}
              {spec.outputs.length > 0 && (
                <>
                  <span className="lab-label gx-sect">{t("bt.g.outputs")}</span>
                  {spec.outputs.map((o) => (
                    <div key={o.id} className="gx-prm">
                      <span className="gx-prm-lb">{outputName(o.id)}</span>
                      <span className="gx-type">
                        <i
                          className="gx-dot"
                          style={{ "--c": portVar(o.ty) } as React.CSSProperties}
                        />
                        {typeName(o.ty)}
                      </span>
                    </div>
                  ))}
                </>
              )}
              <div className="gx-acts">
                <button type="button" className="lab-btn small" onClick={onDuplicate}>
                  <LuCopy size={12} aria-hidden />
                  {t("bt.g.duplicate")}
                </button>
                <button type="button" className="lab-btn small" onClick={onDelete}>
                  <LuTrash2 size={12} aria-hidden />
                  {t("bt.g.delete")}
                </button>
              </div>
            </>
          ))}
      </div>
    </aside>
  );
}
