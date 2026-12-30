import type { AssistantMessage } from "@earendil-works/pi-ai";
import type { CustomReplyFaultAt } from "@shared/fork_customReplyFault";
import { CustomApiError } from "./customApiPolicy";

/**
 * Fork: where a connection check found a model's reply at fault
 * (docs/helper/fork_account-commands.md, "Where a test failed"). The check
 * asks for one call of its own tool and then for the tool's result back in
 * words; each way a reply misses that is a closed fact here, which the
 * command and a connected program read beside the failure's category.
 */

/**
 * The marks a model's reply carries when it writes a tool call as text: the
 * tags chat templates wrap a call in, which a server that does not parse
 * them passes through as words (qwen3-coder on Ollama's /v1 route).
 */
const CALL_WRITTEN_AS_TEXT =
  /<\/?tool_call>|<\/?function_call>|<function=|<\|tool_call|\[TOOL_CALLS\]|<\|python_tag\|>/i;

function wordsOf(reply: AssistantMessage): string {
  return reply.content
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");
}

/**
 * The first reply's fault: it made no call of the check's tool, or made
 * another call. A reply that names the tool or wraps a call in a template's
 * tags wrote its call as text.
 */
export function firstReplyFault(reply: AssistantMessage, tool: string): CustomReplyFaultAt {
  if (reply.content.some((part) => part.type === "toolCall"))
    return { at: "first-reply", found: "another-call" };
  const words = wordsOf(reply);
  return {
    at: "first-reply",
    found:
      CALL_WRITTEN_AS_TEXT.test(words) || words.includes(tool)
        ? "tool-call-as-text"
        : "no-tool-call",
  };
}

/** The fault of the reply to the tool's result: another call, or words that are not the result. */
export function secondReplyFault(reply: AssistantMessage): CustomReplyFaultAt {
  return {
    at: "second-reply",
    found: reply.content.some((part) => part.type === "toolCall")
      ? "tool-call-again"
      : "other-words",
  };
}

/** The check's incompatible failure, carrying where its reply was at fault. */
export function incompatibleReply(fault: CustomReplyFaultAt): CustomApiError {
  const error = new CustomApiError("incompatible");
  error.incompatibleReply = fault;
  return error;
}
