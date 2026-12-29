import { decisionReasonRefusal } from "../../../src/core/orchestrator/fork_decisionReason";
import type { ScriptedCall } from "../../helpers/scriptedCalls";
import { MOCK_STANDARD_CARD_BODY } from "../crewCards";
import {
  HANDLE_PROMPT_MARKER,
  type Scenario,
  type ScenarioAnswer,
  type ScenarioRequest,
} from "../mockProvider";

/**
 * Just handle it (docs/fleet.md, "Decision cards"). A task whose title
 * carries this marker is commissioned the way a request saying "just handle
 * it" commissions it: the shared stand-in's spawn relays
 * `decision_cards: "handle"`. Its crewmate then raises a decision card with
 * no reason, which the host refuses, raises it again naming one, and ends
 * with a merge card, so the journey reads what the host did with each.
 */
export const HANDLE_DECISION_TITLE = (title: string) => `Which account for ${title}?`;
export const HANDLE_MERGE_TITLE = (title: string) => `Ready to merge - ${title}`;
/** The host's refusal of a decision card with no reason, from the module that words it; the crewmate's turn carries it once the card is refused. */
const REFUSAL = (
  decisionReasonRefusal({
    actions: [{}],
    consent: false,
    handoff: false,
    other: false,
  }) as string
).slice(0, 60);
export const HANDLE_REASON = "no-clear-winner";
/** The routine call the crewmate notes as a decided entry, which the task's Decided for you row lists. */
export const HANDLE_DECIDED = {
  question: "Which test layer covers the account pick?",
  choice: "A unit test",
  why: "The pick is a pure rule.",
  change: "Reply in the Crewmate tab to ask for a journey instead.",
};
const REPORT =
  "Intent: pick the account. What changed: nothing in code. Verified: the card waits. Risk: low. Not done: nothing.";

export const justHandleIt: Scenario =
  () =>
  ({
    body,
    isFirstmate,
    wantsStream,
    latestUserTail,
    hasToolResults,
  }: ScenarioRequest): ScenarioAnswer | undefined => {
    if (isFirstmate || !wantsStream || !latestUserTail.includes(HANDLE_PROMPT_MARKER))
      return undefined;
    const title = latestUserTail.match(/commission a crewmate: ([^"\\]+)/)?.[1]?.trim() ?? "";
    const decision = (reason?: string): ScriptedCall => ({
      name: "emit_card",
      args: {
        title: HANDLE_DECISION_TITLE(title),
        body: MOCK_STANDARD_CARD_BODY,
        actions: [
          { id: "work", label: "Use the work account", default: true },
          { id: "home", label: "Use the personal account" },
        ],
        ...(reason ? { reason } : {}),
      },
    });
    if (!hasToolResults)
      return {
        calls: [
          {
            name: "note_progress",
            args: { text: "Chose a test layer.", decided: HANDLE_DECIDED },
          },
          {
            name: "bash",
            args: { command: 'git commit --allow-empty -m "fix: pick the account"' },
          },
        ],
      };
    if (latestUserTail.includes(REPORT)) return { text: "done" };
    if (!body.includes(REFUSAL)) return { calls: [decision()] };
    return {
      calls: [
        decision(HANDLE_REASON),
        {
          name: "emit_card",
          args: {
            title: HANDLE_MERGE_TITLE(title),
            body: MOCK_STANDARD_CARD_BODY,
            actions: [
              {
                id: "ship",
                label: "Ship it",
                default: true,
                effect: { kind: "merge", after: "close" },
              },
            ],
          },
        },
        { name: "report", args: { text: REPORT } },
      ],
    };
  };
