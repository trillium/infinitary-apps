import type { Scenario } from "../mockProvider";

/** FORK-1159: a first mate turn the Claude client summarizes and refills until it stops. */
export const CONTEXT_THRASH_PROMPT_MARKER = "refill this conversation after each summary";

/**
 * The context each first mate request reports: past where the client
 * summarizes and short of where it refuses to send. The journey's client
 * talks to a loopback stand-in rather than Anthropic's own address, so Claude
 * Code gives the seat's Sonnet 5.5 a 200,000-token window instead of its
 * million-token one, below the app's 321,192-token setting: less the first
 * mate's 8,192-token answer room it summarizes from 178,808 tokens and, from
 * 188,808, ends the turn with "Prompt is too long" (`blocking_limit`) before
 * any summary.
 */
export const CONTEXT_THRASH_TOKENS = 184_000;

/** The client strips the `<summary>` tags from what it carries on, so a summarized conversation is known by these words. */
const SUMMARY_WORDS = "1. The captain said hello and the first mate checked the crew.";

/**
 * From the first first mate request that carries the marker, every request
 * of that conversation calls a tool and reports `CONTEXT_THRASH_TOKENS` of
 * context, and every summary request gets a short summary: the client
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
      return { text: `<analysis>ok</analysis>\n<summary>${SUMMARY_WORDS}</summary>` };
    }
    if (!isFirstmate) return undefined;
    if (summaries > 0 && !body.includes(SUMMARY_WORDS)) {
      state = "done";
      return undefined;
    }
    return {
      calls: [{ name: "crew_status", args: {} }],
      inputTokens: CONTEXT_THRASH_TOKENS,
    };
  };
};
