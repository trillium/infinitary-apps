import { z } from "zod";

/**
 * The Claude token pool box in Settings → Intelligence → Subscriptions
 * (docs/claude-client.md, "The pool as a setting"): the tokens in the order a
 * turn tries them, the rule that picks among them, where their allowance is
 * read from, and the token the next turn runs on with the reason. A view never
 * carries a token's value, only its name, where it is kept and a fingerprint.
 */

export const POOL_RULES = ["order", "most-left"] as const;
export const poolRuleSchema = z.enum(POOL_RULES);

export const POOL_SOURCES = ["none", "url", "file"] as const;
export const poolSourceSchema = z.enum(POOL_SOURCES);

/** The most a person may reserve: past it the first token would never be used. */
export const POOL_RESERVE_MAX = 50;
/** One press of the reserve's arrows. */
export const POOL_RESERVE_STEP = 5;

export const claudeTokenPoolNextSchema = z.object({
  account: z.string(),
  /** `first`: the top of the order, with room. `most-left`: the rule's own ranking. `passed`: the token above it gave way. `every-held`: every token waits for a reset. */
  why: z.enum(["first", "most-left", "passed", "every-held"]),
  passed: z
    .object({
      account: z.string(),
      because: z.enum(["held", "spent", "reserve", "unreadable"]),
    })
    .optional(),
  resetsAt: z.number().optional(),
  /** With `first`: a paused token listed above it. */
  pausedAbove: z.string().optional(),
  /** With `first`: an allowance source read this token's share. */
  roomRead: z.boolean().optional(),
  /** With `first`: its share is at or below the reserve, or empty. */
  low: z.enum(["reserve", "spent"]).optional(),
});
export type ClaudeTokenPoolNext = z.infer<typeof claudeTokenPoolNextSchema>;

export const claudeTokenPoolViewSchema = z.object({
  rule: poolRuleSchema,
  reservePercent: z.number(),
  source: poolSourceSchema,
  allowance: z.string().optional(),
  allowPlainHttp: z.boolean(),
  tokens: z.array(
    z.object({
      account: z.string(),
      kept: z.enum(["protected", "file"]),
      file: z.string().optional(),
      fingerprint: z.string().optional(),
      paused: z.boolean(),
      heldUntil: z.number().optional(),
    }),
  ),
  /** A run's settings file named where tokens come from, so these are not what a turn uses. */
  overridden: z.boolean(),
  next: claudeTokenPoolNextSchema.optional(),
  /** With no `next` and tokens kept: every token is paused, or every open one could not be read. */
  blocked: z.enum(["paused", "unreadable"]).optional(),
  /** The share left by token name, in whole percent, where the allowance source read one. */
  left: z.record(z.string(), z.number()),
});
export type ClaudeTokenPoolView = z.infer<typeof claudeTokenPoolViewSchema>;

export const claudeTokenPoolChangeSchema = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("save"),
    rule: poolRuleSchema,
    reservePercent: z.number().int().min(0).max(POOL_RESERVE_MAX),
    source: poolSourceSchema,
    allowance: z.string().max(4096).optional(),
    allowPlainHttp: z.boolean(),
  }),
  z.object({
    op: z.literal("add"),
    account: z.string().max(200),
    /** A pasted token, kept in protected storage; the view never returns it. */
    value: z.string().max(8192).optional(),
    /** A token file of the person's own, by its full path. */
    file: z.string().max(4096).optional(),
  }),
  z.object({
    op: z.literal("replace"),
    account: z.string().max(200),
    value: z.string().max(8192),
  }),
  z.object({ op: z.literal("rename"), account: z.string().max(200), name: z.string().max(200) }),
  z.object({ op: z.literal("move"), account: z.string().max(200), to: z.number().int().min(0) }),
  z.object({ op: z.literal("pause"), account: z.string().max(200), paused: z.boolean() }),
  z.object({ op: z.literal("remove"), account: z.string().max(200) }),
]);
export type ClaudeTokenPoolChange = z.infer<typeof claudeTokenPoolChangeSchema>;

/** Why a change was refused, a closed set the box words. */
export const POOL_PROBLEMS = [
  "missing",
  "reserve",
  "allowance",
  "account",
  "twice",
  "token",
  "file",
  "secrets-locked",
] as const;
export const claudeTokenPoolProblemSchema = z.enum(POOL_PROBLEMS);
export type ClaudeTokenPoolProblem = z.infer<typeof claudeTokenPoolProblemSchema>;

export const claudeTokenPoolChangedSchema = z.discriminatedUnion("saved", [
  z.object({ saved: z.literal(true), view: claudeTokenPoolViewSchema }),
  z.object({ saved: z.literal(false), problem: claudeTokenPoolProblemSchema }),
]);
export type ClaudeTokenPoolChanged = z.infer<typeof claudeTokenPoolChangedSchema>;
