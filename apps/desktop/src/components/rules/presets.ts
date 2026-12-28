import type { MessageKey } from "@pewterdesk/ui";
import type { Preset } from "../../lib/tradingRules";

/** Each preset by name. */
export const PRESET_NAME: Record<Preset, MessageKey> = {
  classic: "rules.preset.classic",
  oneStep: "rules.preset.oneStep",
  instant: "rules.preset.instant",
  hyroCore: "rules.preset.hyroCore",
  own: "rules.preset.own",
};
