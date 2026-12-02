import {
  bounds,
  categoryOf,
  type Graph,
  heightOf,
  portPoint,
  widthOf,
} from "../../../lib/strategyGraph";

/** A strategy graph in miniature: its nodes as boxes in their groups' hues, and its wires. */
export function GraphThumb({ graph }: { graph: Graph }) {
  const b = bounds(graph);
  const pad = 60;
  return (
    <svg
      className="gx-thumb"
      viewBox={`${b.x - pad} ${b.y - pad} ${b.w + pad * 2} ${b.h + pad * 2}`}
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      {graph.edges.map((e) => {
        const from = graph.nodes.find((n) => n.id === e.from);
        const to = graph.nodes.find((n) => n.id === e.to);
        const a = from && portPoint(from, e.out, "out");
        const z = to && portPoint(to, e.input, "in");
        if (!a || !z) return null;
        const dx = Math.max(40, Math.abs(z.x - a.x) / 2);
        return (
          <path
            key={`${e.from}.${e.out}>${e.to}.${e.input}`}
            d={`M${a.x} ${a.y}C${a.x + dx} ${a.y} ${z.x - dx} ${z.y} ${z.x} ${z.y}`}
            strokeWidth={6}
          />
        );
      })}
      {graph.nodes.map((n) => (
        <rect
          key={n.id}
          x={n.x}
          y={n.y}
          width={widthOf(n.kind)}
          height={heightOf(n.kind)}
          rx={14}
          strokeWidth={5}
          style={{ "--h": categoryOf(n.kind).hue } as React.CSSProperties}
        />
      ))}
    </svg>
  );
}
