import { SESSION_COMPACTION_TOKENS } from "../../../src/core/session/compaction";
import type { Scenario } from "../mockProvider";

/** FORK-1159: a first mate turn the Claude client summarizes and refills until it stops. */
export const CONTEXT_THRASH_PROMPT_MARKER = "refill this conversation after each summary";

const SUMMARY = "<summary>1. The captain said hello and the first mate checked the crew.</summary>";

/**
 * From the first first mate request that carries the marker, every request
 * of that conversation calls a tool and reports its context at the app's
 * summary point, and every summary request gets a short summary: the client
 * summarizes, refills at once and, after three in a row, ends the turn with
 * its "Autocompact is thrashing" stop, as FORK-1089's turn did. A request
 * with no summary of this scenario's after one was written is a new
 * conversation, which the stand-in answers as usual from then on.
 */
export const contextThrash: Scenario = () => {
  let state: "waiting" | "thrashing" | "done" = "waiting";
  let summaries = 0;
  return ({ isFirstmate, anthropicMessages, body, latestUserTail }) => {
    if (state === "done" || !anthropicMessages) return undefined;
    if (state === "waiting") {
      if (!isFirstmate || !latestUserTail.includes(CONTEXT_THRASH_PROMPT_MARKER)) return undefined;
      state = "thrashing";
    }
    if (latestUserTail.includes("create a detailed summary")) {
      summaries += 1;
      return { text: `<analysis>ok</analysis>\n${SUMMARY}` };
    }
    if (!isFirstmate) return undefined;
    if (summaries > 0 && !body.includes(SUMMARY)) {
      state = "done";
      return undefined;
    }
    return {
      calls: [{ name: "crew_status", args: {} }],
      inputTokens: SESSION_COMPACTION_TOKENS + 5_000,
    };
  };
};
