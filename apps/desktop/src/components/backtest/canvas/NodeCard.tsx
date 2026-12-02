import type { GraphInputSpec } from "@pewterdesk/core";
import { t } from "@pewterdesk/ui";
import { memo, useEffect, useRef, useState } from "react";
import {
  categoryOf,
  EXEC_IN,
  type Graph,
  type GraphNode,
  type GraphNodeSpec,
  type GraphPortType,
  inputName,
  NODE_W,
  NOTE_W,
  nodeName,
  optionName,
  outputName,
  type ParamValue,
  paramOf,
  portVar,
  SPECS,
} from "../../../lib/strategyGraph";

/** A setting's control: a number, a choice, a time, some days, or text. */
export function ParamControl({
  input,
  value,
  onChange,
  wide = false,
}: {
  input: GraphInputSpec;
  value: ParamValue | undefined;
  onChange: (v: ParamValue) => void;
  /** The inspector's, a size up. */
  wide?: boolean;
}) {
  const p = input.param;
  const cls = `gx-ctl${wide ? " wide" : ""}`;
  // A number as typed, so "0." and "-" survive until they read as one.
  const [typed, setTyped] = useState<string>(typeof value === "number" ? String(value) : "");
  // Following the value when it changes elsewhere (undo, the optimizer), not
  // while it's being typed: "1." stays "1." while the value is 1.
  useEffect(() => {
    if (typeof value === "number")
      setTyped((now) => (Number(now) === value && now.trim() !== "" ? now : String(value)));
  }, [value]);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [open]);
  if (!p) return null;
  const label = inputName(input.id);
  switch (p.kind) {
    case "num":
      return (
        <input
          className={`${cls} num`}
          type="number"
          aria-label={label}
          step={p.step}
          min={p.min}
          max={p.max}
          value={typed}
          onChange={(e) => {
            setTyped(e.target.value);
            const n = Number(e.target.value);
            if (e.target.value.trim() !== "" && Number.isFinite(n)) onChange(n);
          }}
        />
      );
    case "choice":
      return (
        <select
          className={cls}
          aria-label={label}
          value={typeof value === "string" ? value : p.default}
          onChange={(e) => onChange(e.target.value)}
        >
          {p.options.map((o) => (
            <option key={o} value={o}>
              {optionName(o)}
            </option>
          ))}
        </select>
      );
    case "time":
      return (
        <input
          className={`${cls} num`}
          type="time"
          aria-label={label}
          value={typeof value === "string" ? value : p.default}
          onChange={(e) => e.target.value && onChange(e.target.value)}
        />
      );
    case "days": {
      const list = Array.isArray(value) ? value : p.default;
      const shown =
        list.length === p.options.length
          ? t("bt.g.opt.all")
          : list.length === 0
            ? "–"
            : `${list.slice(0, 2).map(optionName).join(", ")}${list.length > 2 ? ` +${list.length - 2}` : ""}`;
      return (
        <div className="gx-days" ref={box}>
          <button
            type="button"
            className={cls}
            aria-label={label}
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
          >
            {shown}
          </button>
          {open && (
            <fieldset className="gx-pop" aria-label={label}>
              {p.options.map((o) => (
                <label key={o}>
                  <input
                    type="checkbox"
                    checked={list.includes(o)}
                    onChange={(e) =>
                      onChange(
                        e.target.checked
                          ? p.options.filter((x) => x === o || list.includes(x))
                          : list.filter((x) => x !== o),
                      )
                    }
                  />
                  {optionName(o)}
                </label>
              ))}
            </fieldset>
          )}
        </div>
      );
    }
    case "text":
      return (
        <input
          className={cls}
          type="text"
          aria-label={label}
          maxLength={60}
          value={typeof value === "string" ? value : p.default}
          onChange={(e) => onChange(e.target.value)}
        />
      );
  }
}

function Port({
  node,
  id,
  dir,
  ty,
  on,
}: {
  node: string;
  id: string;
  dir: "in" | "out";
  ty: GraphPortType;
  on: boolean;
}) {
  return (
    <span
      className={`gx-port ${dir}${ty === "exec" ? " exec" : ""}${on ? " on" : ""}`}
      data-node={node}
      data-port={id}
      data-dir={dir}
      data-ty={ty}
      style={{ "--c": portVar(ty) } as React.CSSProperties}
    />
  );
}

/** Where a wired input's value comes from, in a few words. */
export function sourceOf(g: Graph, node: string, input: string): string | undefined {
  const e = g.edges.find((x) => x.to === node && x.input === input);
  const from = e && g.nodes.find((n) => n.id === e.from);
  const spec = from && SPECS.get(from.kind);
  if (!e || !from || !spec) return undefined;
  return spec.outputs.length > 1
    ? `${nodeName(from.kind)} · ${outputName(e.out)}`
    : nodeName(from.kind);
}

/** One node on the canvas: its flow ports, outputs, then inputs and settings. */
export const NodeCard = memo(function NodeCard({
  node,
  spec,
  graph,
  selected,
  hasError,
  onParam,
}: {
  node: GraphNode;
  spec: GraphNodeSpec;
  graph: Graph;
  selected: boolean;
  hasError: boolean;
  onParam: (node: string, id: string, v: ParamValue) => void;
}) {
  const cat = categoryOf(node.kind);
  const style = {
    left: node.x,
    top: node.y,
    width: node.kind === "note" ? NOTE_W : NODE_W,
    "--h": cat.hue,
  } as React.CSSProperties;
  const cls = `gx-node${selected ? " sel" : ""}${hasError ? " err" : ""}${node.kind === "note" ? " note" : ""}`;
  if (node.kind === "note") {
    return (
      <div className={cls} style={style} data-id={node.id}>
        <div className="gx-head">
          <span className="gx-mark">{cat.mark}</span>
          <span className="gx-title">{nodeName("note")}</span>
        </div>
        <textarea
          className="gx-note"
          aria-label={nodeName("note")}
          value={typeof node.params.text === "string" ? node.params.text : ""}
          onChange={(e) => onParam(node.id, "text", e.target.value)}
        />
      </div>
    );
  }
  const into = new Set(graph.edges.filter((e) => e.to === node.id).map((e) => e.input));
  const outOf = new Set(graph.edges.filter((e) => e.from === node.id).map((e) => e.out));
  const rows =
    (spec.execOut.length > 1 ? spec.execOut.length : 0) + spec.outputs.length + spec.inputs.length;
  return (
    <div className={cls} style={style} data-id={node.id}>
      <div className="gx-head">
        {spec.execIn && (
          <Port node={node.id} id={EXEC_IN} dir="in" ty="exec" on={into.has(EXEC_IN)} />
        )}
        <span className="gx-mark">{cat.mark}</span>
        <span className="gx-title">{nodeName(node.kind)}</span>
        {spec.liveOnly && (
          <span className="gx-live" title={t("bt.g.liveOnly")}>
            ·
          </span>
        )}
        {spec.execOut.length === 1 && spec.execOut[0] !== undefined && (
          <Port
            node={node.id}
            id={spec.execOut[0]}
            dir="out"
            ty="exec"
            on={outOf.has(spec.execOut[0])}
          />
        )}
      </div>
      {rows > 0 && (
        <div className="gx-body">
          {spec.execOut.length > 1 &&
            spec.execOut.map((x) => (
              <div key={x} className="gx-xrow">
                {outputName(x, true)}
                <Port node={node.id} id={x} dir="out" ty="exec" on={outOf.has(x)} />
              </div>
            ))}
          {spec.outputs.map((o) => (
            <div key={o.id} className="gx-row out">
              {outputName(o.id)}
              <Port node={node.id} id={o.id} dir="out" ty={o.ty} on={outOf.has(o.id)} />
            </div>
          ))}
          {spec.outputs.length > 0 && spec.inputs.length > 0 && <div className="gx-sep" />}
          {spec.inputs.map((i) => {
            const wired = into.has(i.id);
            return (
              <div key={i.id} className="gx-row in">
                {i.ty !== "setting" && (
                  <Port node={node.id} id={i.id} dir="in" ty={i.ty} on={wired} />
                )}
                <span className="gx-lb">
                  {inputName(i.id)}
                  {i.optional && <em> · {t("bt.g.optional")}</em>}
                </span>
                {wired ? (
                  <span className="gx-wired">← {sourceOf(graph, node.id, i.id)}</span>
                ) : (
                  <ParamControl
                    input={i}
                    value={paramOf(node, i.id)}
                    onChange={(v) => onParam(node.id, i.id, v)}
                  />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
});
