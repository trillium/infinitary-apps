import { CLAUDE_CREWMATE_MARKER, type Scenario } from "../mockProvider";
import { toolCallCount } from "../providerRequest";

/**
 * A Claude crewmate whose conversation an app update keeps
 * (docs/claude-client.md, "A conversation kept across an update"). Its first
 * turn reports a check-back with the `report` tool, so its task rests and its
 * client records the conversation. Steered after the update, it calls
 * `report` again by the name its conversation recorded, and steered once
 * more it answers in plain words.
 */
export const KEPT_TITLE = `Tally the capstan bars across an update ${CLAUDE_CREWMATE_MARKER}`;
export const KEPT_MARKER = "Tally the capstan bars across an update";
export const KEPT_WAIT = "the bars coming back from the smith";
export const KEPT_FIRST_REPORT = "Six capstan bars tallied; two are at the smith.";
export const KEPT_STEER = "tally the bars again now the smith is done";
export const KEPT_SECOND_REPORT = "Eight capstan bars tallied; all are back.";
export const KEPT_LATER_STEER = "say where the bars are stowed";
export const KEPT_LATER_ANSWER = "The bars are stowed in the rack by the capstan.";

const report = (text: string) => ({
  calls: [
    {
      name: "report" as const,
      args: { text, check_back: { minutes: 90, waiting_for: KEPT_WAIT } },
    },
  ],
});

export const keptConversation: Scenario =
  () =>
  ({ body, isFirstmate, wantsStream, anthropicMessages }) => {
    if (isFirstmate || !wantsStream || !anthropicMessages) return undefined;
    if (!body.includes(KEPT_MARKER)) return undefined;
    const reports = toolCallCount(body, "report");
    if (body.includes(KEPT_LATER_STEER)) return { text: KEPT_LATER_ANSWER };
    if (body.includes(KEPT_STEER))
      return reports >= 2 ? { text: "The tally is reported." } : report(KEPT_SECOND_REPORT);
    return reports >= 1 ? { text: "The tally waits for the smith." } : report(KEPT_FIRST_REPORT);
  };
