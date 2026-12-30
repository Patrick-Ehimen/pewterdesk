import { type FlowTools, flowToolsFrom } from "@pewterdesk/ui";
import { useCallback, useState } from "react";

/** A chart's order flow tools, kept on this machine under `key`. */
export function useFlowTools(key: string) {
  const [tools, setTools] = useState<FlowTools>(() => {
    try {
      return flowToolsFrom(JSON.parse(localStorage.getItem(key) ?? "null"));
    } catch {
      return flowToolsFrom(null);
    }
  });
  const change = useCallback(
    (next: FlowTools) => {
      setTools(next);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Storage unavailable: it holds while the page is open.
      }
    },
    [key],
  );
  return [tools, change] as const;
}
