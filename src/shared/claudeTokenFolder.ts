import { z } from "zod";

/**
 * The folder of Claude setup tokens, as Settings → Intelligence shows it
 * (docs/claude-client.md, "A folder of setup tokens"): each token file as its
 * own account with its fingerprint and health, the files passed over and why,
 * and whether a run's token program or pool comes before these accounts. A
 * view never carries a token's value: only its digest, which tells two tokens
 * apart.
 */

/** Why no account comes from a file in the folder. */
export const TOKEN_PASS_REASONS = ["open", "not-own", "link", "not-file", "bad-name"] as const;
export const tokenPassReasonSchema = z.enum(TOKEN_PASS_REASONS);
export type TokenPassReason = z.infer<typeof tokenPassReasonSchema>;

/** Whether a token file holds a token the app can hand to the client. */
export const tokenHealthSchema = z.enum(["usable", "unusable"]);
export type TokenHealth = z.infer<typeof tokenHealthSchema>;

export const claudeTokenRowSchema = z.object({
  /** The name before `.token`, which is the account this file serves. */
  account: z.string(),
  /** Equal tokens, equal digests; nothing of the value. Absent for a file that holds no token. */
  digest: z.string().optional(),
  health: tokenHealthSchema,
  /** The name of the row serving this file, which the person may rename. */
  name: z.string().optional(),
  /** The Claude login this file's token signs in as, in words; absent while unread. */
  login: z.string().optional(),
  /** One short turn read the login. */
  viaTurn: z.boolean().optional(),
  /** The name holds an email that is not the login's. */
  warning: z.boolean().optional(),
  /** Another file already serves this login, so this one is left unused. */
  unused: z.boolean().optional(),
  /** The row waits paused until the person resumes it. */
  paused: z.boolean().optional(),
  /** Published shape kept for older views; each file is its own account, so no row is ever in use. */
  inUse: z.boolean(),
  /** Published shape kept for older views; this view keeps no pin, so it is always false. */
  pinned: z.boolean(),
});
export type ClaudeTokenRow = z.infer<typeof claudeTokenRowSchema>;

export const claudePassedFileSchema = z.object({
  name: z.string(),
  reason: tokenPassReasonSchema,
  /** The mode can be set to the person's own alone from here. */
  fixable: z.boolean(),
});
export type ClaudePassedFile = z.infer<typeof claudePassedFileSchema>;

/**
 * Published values an older view reads: `folder` no longer arrives, since
 * every file is its own account; `run-settings` is the token program or pool
 * a run's settings file names; `sign-in` is what an account without a token
 * file uses.
 */
export const CLAUDE_TOKEN_ROUTES = ["folder", "run-settings", "sign-in"] as const;
export const claudeTokenRouteSchema = z.enum(CLAUDE_TOKEN_ROUTES);
export type ClaudeTokenRoute = z.infer<typeof claudeTokenRouteSchema>;

export const claudeTokenFolderViewSchema = z.object({
  /** The full path of the folder the app reads. */
  folder: z.string(),
  /** Whether the person's run settings named it, or it is the default beside their other tool configuration. */
  folderSource: z.enum(["default", "run-settings"]),
  exists: z.boolean(),
  tokens: z.array(claudeTokenRowSchema),
  passedOver: z.array(claudePassedFileSchema),
  route: claudeTokenRouteSchema,
  /** Published shape kept for older views; this view keeps no pin, so it is never set. */
  pinned: z.string().optional(),
  /** Published shape kept for older views; no pin means nothing is unusable because of one. */
  pinnedUnusable: z.boolean(),
  /** The environment the app started in sets `CLAUDE_CODE_OAUTH_TOKEN`; a launch never uses it. */
  terminalTokenSet: z.boolean(),
  /** Whether this computer can start a guided add (it needs the Claude client). */
  canAdd: z.boolean(),
});
export type ClaudeTokenFolderView = z.infer<typeof claudeTokenFolderViewSchema>;

/** A change to the folder's use: make a token file private again. Which account the crew uses is Prefer, not a pin here, so a pin is refused. */
export const claudeTokenChangeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("pin"), account: z.string().nullable() }),
  z.object({ kind: z.literal("fix"), name: z.string() }),
]);
export type ClaudeTokenChange = z.infer<typeof claudeTokenChangeSchema>;

export const claudeTokenChangedSchema = z.object({
  view: claudeTokenFolderViewSchema,
  /** The change was refused: the account or file is not there any more. */
  refused: z.boolean(),
});
export type ClaudeTokenChanged = z.infer<typeof claudeTokenChangedSchema>;

/** Why a guided add stopped, in a word a window can say. */
export const MINT_PROBLEMS = [
  "name",
  "exists",
  "busy",
  "no-client",
  "unsupported",
  "timeout",
  "client",
  "ended",
  "write",
  "cancelled",
  "other",
] as const;
export const mintProblemSchema = z.enum(MINT_PROBLEMS);
export type MintProblem = z.infer<typeof mintProblemSchema>;

/**
 * One guided add. It waits for the person to sign in on the page `url`
 * names, which they open themselves; the app handles no password and no
 * token value.
 */
export const claudeTokenMintSchema = z.object({
  id: z.string(),
  account: z.string(),
  state: z.enum(["starting", "waiting", "done", "failed"]),
  /** The sign-in address the client printed, once it has. */
  url: z.string().optional(),
  /** The new token's digest, once kept. */
  digest: z.string().optional(),
  problem: mintProblemSchema.optional(),
});
export type ClaudeTokenMint = z.infer<typeof claudeTokenMintSchema>;

export const claudeTokenMintRequestSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("start"), account: z.string(), replace: z.boolean() }),
  z.object({ kind: z.literal("poll"), id: z.string() }),
  /** The code the sign-in page shows when it shows one, handed on to the client. */
  z.object({ kind: z.literal("code"), id: z.string(), code: z.string() }),
  z.object({ kind: z.literal("cancel"), id: z.string() }),
]);
export type ClaudeTokenMintRequest = z.infer<typeof claudeTokenMintRequestSchema>;

/** The answer to a mint request; `mint` is absent when the job is not there (an old id). */
export const claudeTokenMintAnswerSchema = z.object({
  mint: claudeTokenMintSchema.optional(),
  view: claudeTokenFolderViewSchema,
});
export type ClaudeTokenMintAnswer = z.infer<typeof claudeTokenMintAnswerSchema>;
