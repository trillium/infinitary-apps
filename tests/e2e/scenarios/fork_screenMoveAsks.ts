import type { ScriptedCall } from "../../helpers/scriptedCalls";
import type { Scenario } from "../mockProvider";
import { latestServedTurn, sinceLastUser } from "../providerRequest";

/** A first mate turn that reads or moves screens: the words after this name the calls, as JSON. */
export const SCREEN_ASKS_MARKER = "screen-move asks ";

/** Ends the JSON, since the served turn carries more words after the asked ones. */
export const SCREEN_ASKS_END = " end-of-asks";

export type ScreenAsk = { name: string; args: Record<string, unknown> };

/**
 * Makes the scripted first mate run the asked tool calls one after another and hands the test
 * each real tool result, so a journey reads what the first mate itself was answered.
 */
export function screenMoveAsks(observe: (results: string[]) => void): Scenario {
  return () =>
    ({ body, isFirstmate, wantsStream, latestUserTail }) => {
      if (!isFirstmate || !wantsStream || !latestUserTail.includes(SCREEN_ASKS_MARKER))
        return undefined;
      const input =
        latestServedTurn(body)?.segments.findLast((part) => part.body.includes(SCREEN_ASKS_MARKER))
          ?.body ?? "";
      const asked = input.slice(input.lastIndexOf(SCREEN_ASKS_MARKER) + SCREEN_ASKS_MARKER.length);
      const steps = JSON.parse(asked.slice(0, asked.indexOf(SCREEN_ASKS_END))) as ScreenAsk[];
      const { results } = sinceLastUser(body);
      const next = steps[results.length];
      // The calls arrive as JSON from the test, so their shape is the test's to keep.
      if (next) return { calls: [next as ScriptedCall] };
      observe(results);
      return { text: "I read and moved the screens." };
    };
}
