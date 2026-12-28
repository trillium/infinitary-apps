import { browserShellMessages } from "../browserScript";
import type { Scenario } from "../mockProvider";
import { calledTool, providerMessages } from "../providerRequest";

/**
 * A crewmate whose brief carries this marker runs one Infinitary command in
 * its shell, `infinitary-stops-axi`, which only lists the task's stops, then
 * reports, so the tool call page shows a crewmate's tool calls and its
 * command (docs/tool-activity.md).
 */
export const TOOL_ACTIVITY_PROMPT_MARKER = "list your stops";

export const TOOL_ACTIVITY_COMMAND = "infinitary-stops-axi";

export const MOCK_TOOL_ACTIVITY_REPORT = "Listed this task's stops.";

export const toolActivity: Scenario =
  () =>
  ({ body, isFirstmate, wantsStream }) => {
    if (isFirstmate || !wantsStream) return undefined;
    const messages = providerMessages(body);
    const assignment = messages.findLastIndex(
      (message) => message.role === "user" && message.text.includes(TOOL_ACTIVITY_PROMPT_MARKER),
    );
    if (assignment < 0) return undefined;
    if (calledTool(body, "report")) return { text: "done" };
    const { readings, pending } = browserShellMessages(messages);
    if (pending) return { text: "" };
    const ran = readings.slice(assignment + 1).some((message) => message.role === "tool");
    if (!ran) return { calls: [{ name: "bash", args: { command: TOOL_ACTIVITY_COMMAND } }] };
    return { calls: [{ name: "report", args: { text: MOCK_TOOL_ACTIVITY_REPORT } }] };
  };
