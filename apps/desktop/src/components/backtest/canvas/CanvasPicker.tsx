import { isNewFeature, NewTag, t } from "@pewterdesk/ui";
import {
  GRAPH_TEMPLATES,
  type Graph,
  type GraphTemplate,
  graphTemplate,
} from "../../../lib/strategyGraph";
import { GraphThumb } from "./GraphThumb";

export type Pick = GraphTemplate | "blank";
export const PICKS: readonly Pick[] = ["blank", ...GRAPH_TEMPLATES];

/** Ready-made strategies that read who bought and sold. */
const DELTA_PICKS: readonly Pick[] = ["deltaBreakout", "deltaDivergence"];

export const pickName = (id: Pick) => (id === "blank" ? t("bt.g.blank") : t(`bt.g.tpl.${id}`));
export const pickBody = (id: Pick) =>
  id === "blank" ? t("bt.g.blankBody") : t(`bt.g.tplBody.${id}`);

/**
 * The strategies to start a canvas from: a blank one and the ready-made
 * ones, each drawn small. Picking one marks it; what happens next is the
 * caller's (run it, open it).
 */
export function CanvasPicker({
  picked,
  onPick,
  onOpen,
  disabled = false,
}: {
  picked?: Pick;
  onPick: (id: Pick, graph: Graph) => void;
  /** A double-click: open it straight away. */
  onOpen?: (id: Pick, graph: Graph) => void;
  disabled?: boolean;
}) {
  return (
    <div className="gx-start">
      {PICKS.map((id) => {
        const graph = graphTemplate(id);
        return (
          <button
            key={id}
            type="button"
            className={`gx-start-card${picked === id ? " on" : ""}`}
            aria-pressed={picked === id}
            disabled={disabled}
            onClick={() => {
              onPick(id, graph);
            }}
            onDoubleClick={() => onOpen?.(id, graph)}
          >
            <GraphThumb graph={graph} />
            <b>
              {pickName(id)}{" "}
              {DELTA_PICKS.includes(id) && isNewFeature("backtest.delta") && <NewTag />}
            </b>
            <p>{pickBody(id)}</p>
            <span className="lab-dim">
              {graph.nodes.length === 1
                ? t("bt.g.briefOne", { w: graph.edges.length })
                : t("bt.g.brief", { n: graph.nodes.length, w: graph.edges.length })}
            </span>
          </button>
        );
      })}
    </div>
  );
}
