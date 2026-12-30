import { z } from "zod";

/**
 * Fork: where a connection check found a model's reply at fault, beside the
 * check's `incompatible` category (docs/helper/fork_account-commands.md,
 * "Where a test failed"): in its first reply, which is to call the check's
 * tool once, or in its reply to that tool's result, which is to say the
 * result back.
 */
// i18n-exempt: answered by a terminal command and to a connected program, in English as every answer of the command is
export const CUSTOM_REPLY_FAULTS = {
  "tool-call-as-text": "wrote its tool call as text instead of calling the tool",
  "no-tool-call": "answered in words and called no tool",
  "another-call": "called a tool the check did not ask for, or with other arguments",
  "tool-call-again": "called the tool again instead of answering with the tool's result",
  "other-words": "did not repeat the tool's result",
} as const;
export type CustomReplyFault = keyof typeof CUSTOM_REPLY_FAULTS;

export const customReplyFaultSchema = z.object({
  at: z.enum(["first-reply", "second-reply"]),
  found: z.enum(Object.keys(CUSTOM_REPLY_FAULTS) as [CustomReplyFault, ...CustomReplyFault[]]),
});
export type CustomReplyFaultAt = z.infer<typeof customReplyFaultSchema>;
