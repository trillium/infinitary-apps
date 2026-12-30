import type { Scenario } from "../mockProvider";

/**
 * The first mate and a crewmate, each in the middle of a turn while the
 * connector's tools reload (fork_tool-layer.spec.ts; docs/connector.md,
 * "Reloading the tools"). The stand-in keeps each one's next step back, the
 * model still working, until the spec lets it go: the crewmate then reports
 * and the first mate looks at the crew and answers.
 */
export const TOOL_LAYER_CREW_MARKER = "sound the hold while the tools reload";
export const TOOL_LAYER_CREW_REPORT = "The hold is sounded: four feet of water, as before.";
export const TOOL_LAYER_FIRSTMATE_MARKER = "how is the tide while the tools reload";

export const toolLayerReload: Scenario =
  () =>
  ({ body, isFirstmate, wantsStream, hasToolResults, latestUserTail }) => {
    if (!wantsStream || hasToolResults) return undefined;
    if (isFirstmate)
      return latestUserTail.includes(TOOL_LAYER_FIRSTMATE_MARKER)
        ? { threadHeld: [{ name: "crew_status", args: {} }] }
        : undefined;
    if (!body.includes(TOOL_LAYER_CREW_MARKER)) return undefined;
    return { threadHeld: [{ name: "report", args: { text: TOOL_LAYER_CREW_REPORT } }] };
  };
