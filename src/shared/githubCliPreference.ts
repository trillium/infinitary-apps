import { z } from "zod";

const forgeHostSchema = z.string().min(1).max(253);

/**
 * Using each computer's own GitHub CLI for github.com (`docs/forge.md`,
 * "Use GitHub CLI for GitHub"): the checks a computer passes before its
 * sign-in is replaced, what a computer answers to the order that runs them,
 * and the line each computer's GitHub row shows. Nothing here carries a token.
 */

/** What GitHub CLI's access must include for the app's work: clones, pushes, pull requests, workflows and organization reads. */
export const GITHUB_CLI_REQUIRED_SCOPES = ["repo", "workflow", "read:org"] as const;

/** A scope that also grants a required one, as GitHub documents the scope tree. */
const SCOPE_COVERS: Record<string, readonly string[]> = {
  "read:org": ["write:org", "admin:org"],
};

/** The required scopes the access lacks, in the order they are required. */
export function missingGitHubCliScopes(scopes: readonly string[]): string[] {
  return GITHUB_CLI_REQUIRED_SCOPES.filter(
    (need) =>
      !scopes.includes(need) && !SCOPE_COVERS[need]?.some((wider) => scopes.includes(wider)),
  );
}

/**
 * The check that kept a sign-in as it was. The first three are about the
 * program, then who it answers as, what its access holds, what it can do on
 * a repository the computer works on, and whether the app's own saved token
 * was gone afterwards.
 */
export const githubCliChecks = [
  "gh-missing",
  "gh-signed-out",
  "gh-unreachable",
  "other-account",
  "missing-access",
  "no-repository",
  "cannot-read",
  "no-push",
  "refused",
  "token-remains",
] as const;
export const githubCliCheckSchema = z.enum(githubCliChecks);
export type GitHubCliCheck = z.infer<typeof githubCliCheckSchema>;

/** The order `inf:sign-ins:forge-prefer-cli`: prove GitHub CLI there, and only then replace the sign-in. */
export const githubCliProofRequestSchema = z
  .object({
    host: forgeHostSchema,
    /** Who the row says the present sign-in is; GitHub CLI must answer as the same account. */
    login: z.string().max(100).nullable(),
    /** Repositories (`owner/name`) the computer works on, one of which it must read and push to. */
    repos: z.array(z.string().min(3).max(200)).max(8),
  })
  .strict();
export type GitHubCliProofRequest = z.infer<typeof githubCliProofRequestSchema>;

export const githubCliProofResultSchema = z.discriminatedUnion("ok", [
  z
    .object({
      ok: z.literal(true),
      login: z.string().max(100),
      repo: z.string().max(200),
      /** False where the sign-in was already through GitHub CLI. */
      switched: z.boolean(),
    })
    .strict(),
  z
    .object({
      ok: z.literal(false),
      check: githubCliCheckSchema,
      /** Names the check and what it saw; never a token. */
      detail: z.string().max(300),
      /** The account GitHub CLI answered as, where it was not the row's. */
      login: z.string().max(100).optional(),
    })
    .strict(),
]);
export type GitHubCliProofResult = z.infer<typeof githubCliProofResultSchema>;

/** One computer's GitHub row, as the home last tried it: `computer` is its device id, null for the home itself. */
export const githubCliRowSchema = z
  .object({
    computer: z.string().max(200).nullable(),
    host: forgeHostSchema,
    at: z.number().int().nonnegative(),
    outcome: z.discriminatedUnion("ok", [
      z.object({ ok: z.literal(true), login: z.string().max(100), repo: z.string().max(200) }),
      z.object({
        ok: z.literal(false),
        check: githubCliCheckSchema,
        detail: z.string().max(300),
        login: z.string().max(100).optional(),
        /** When the next try is due; absent once the setting is off. */
        nextAt: z.number().int().nonnegative().optional(),
      }),
    ]),
  })
  .strict();
export type GitHubCliRow = z.infer<typeof githubCliRowSchema>;

export const githubCliPreferenceViewSchema = z
  .object({ enabled: z.boolean(), rows: z.array(githubCliRowSchema) })
  .strict();
export type GitHubCliPreferenceView = z.infer<typeof githubCliPreferenceViewSchema>;

/** Waits between tries on one computer: short at first, then up to an hour. */
export const GITHUB_CLI_RETRY_MS = [
  60_000,
  5 * 60_000,
  15 * 60_000,
  30 * 60_000,
  60 * 60_000,
] as const;

/** The wait after `failures` failed tries in a row (at least one). */
export function githubCliRetryAfter(failures: number): number {
  return GITHUB_CLI_RETRY_MS[
    Math.min(Math.max(failures, 1), GITHUB_CLI_RETRY_MS.length) - 1
  ] as number;
}
