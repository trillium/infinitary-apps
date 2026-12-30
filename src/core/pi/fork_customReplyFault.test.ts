import type { AssistantMessage, ToolCall } from "@earendil-works/pi-ai";
import { describe, expect, it } from "vitest";
import { CustomApiError } from "./customApiPolicy";
import { firstReplyFault, requireCheckCall, secondReplyFault } from "./fork_customReplyFault";

/**
 * FORK-383, the captain's constraint: "Test output must report exactly where
 * failures happen (e.g., endpoint errors, stray <tool_call> text from
 * Ollama)". A connection check asks for one call of its tool, then for the
 * tool's result back in words; these are the ways a reply misses that.
 */
function reply(...content: AssistantMessage["content"]): AssistantMessage {
  return { role: "assistant", content } as AssistantMessage;
}
const text = (words: string) => ({ type: "text" as const, text: words });
const call = (name: string, args: Record<string, unknown>) =>
  ({
    type: "toolCall",
    id: "call_1",
    name,
    arguments: args,
  }) as AssistantMessage["content"][number];

describe("where a connection check found a model's reply at fault", () => {
  it("reads a call a chat template wrapped in tags, passed through as words, as a call written as text", () => {
    // qwen3-coder:30b through Ollama's /v1 route, and a Llama function tag.
    for (const words of [
      '<tool_call>\n{"name": "firstmate_echo", "arguments": {"text": "FIRSTMATE_CUSTOM_API_OK"}}\n</tool_call>',
      '<function=firstmate_echo>{"text": "FIRSTMATE_CUSTOM_API_OK"}</function>',
      '{"name": "firstmate_echo", "parameters": {"text": "FIRSTMATE_CUSTOM_API_OK"}}',
    ])
      expect(firstReplyFault(reply(text(words)), "firstmate_echo"), words).toEqual({
        at: "first-reply",
        found: "tool-call-as-text",
      });
  });

  it("reads plain words as no tool call, and a call the check did not ask for as another call", () => {
    expect(firstReplyFault(reply(text("Sure, I can help with that.")), "firstmate_echo")).toEqual({
      at: "first-reply",
      found: "no-tool-call",
    });
    expect(
      firstReplyFault(reply(call("firstmate_echo", { text: "something else" })), "firstmate_echo"),
    ).toEqual({ at: "first-reply", found: "another-call" });
  });

  it("passes a first reply that repeats the check's one call, and fails any other with what it held", () => {
    const token = "FIRSTMATE_CUSTOM_API_OK";
    const callsOf = (message: AssistantMessage) =>
      message.content.filter((part): part is ToolCall => part.type === "toolCall");
    const caught = (message: AssistantMessage): unknown => {
      const calls = callsOf(message);
      try {
        requireCheckCall(message, calls, calls[0], token);
      } catch (error) {
        return error;
      }
      return undefined;
    };
    // qwen3-coder:30b on Ollama's native path calls the tool twice though told to call it once.
    const echo = call("firstmate_echo", { text: token });
    expect(caught(reply(echo, echo))).toBeUndefined();

    const asText = caught(reply(text(`<tool_call>{"name": "firstmate_echo"}</tool_call>`)));
    expect(asText).toBeInstanceOf(CustomApiError);
    expect(asText).toMatchObject({
      category: "incompatible",
      incompatibleReply: { at: "first-reply", found: "tool-call-as-text" },
    });
    expect(caught(reply(echo, call("firstmate_other", { text: token })))).toMatchObject({
      category: "incompatible",
      incompatibleReply: { at: "first-reply", found: "another-call" },
    });
  });

  it("tells a second call from other words in the reply to the tool's result", () => {
    expect(secondReplyFault(reply(call("firstmate_echo", { text: "again" })))).toEqual({
      at: "second-reply",
      found: "tool-call-again",
    });
    expect(secondReplyFault(reply(text("The tool returned a value.")))).toEqual({
      at: "second-reply",
      found: "other-words",
    });
  });
});
