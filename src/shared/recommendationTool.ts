import { z } from "zod";

/**
 * The Recommendation tool (docs/use-when.md, "Asking my tool"): the person's
 * own program or address that ranks a provider's accounts before a pick. It
 * is told only a provider, the allowed accounts' labels and keys and whose
 * work the turn is for - never a credential - and answers a JSON list of
 * labels or keys, best first.
 */

/** How long the tool has to answer before the usual ranking decides. */
export const RECOMMENDATION_TIMEOUT_MS = 2000;
/** Infinitary asks at most once per provider in this many ms; a pick in between reads the last answer. */
export const RECOMMENDATION_EVERY_MS = 30_000;
/** The most an answer may weigh, so a runaway tool never fills memory. */
export const RECOMMENDATION_MAX_BYTES = 65_536;

export const recommendationToolSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("none") }),
  /** An address Infinitary POSTs the request to; plain http needs `allowPlainHttp`. */
  z.strictObject({
    kind: z.literal("http"),
    url: z.string().min(1).max(2048),
    allowPlainHttp: z.boolean(),
  }),
  /** A program run as the person from this path, with no shell and no arguments; it reads the request on stdin. */
  z.strictObject({ kind: z.literal("command"), path: z.string().min(1).max(1024) }),
]);
export type RecommendationToolSetting = z.infer<typeof recommendationToolSchema>;

export const NO_RECOMMENDATION_TOOL: RecommendationToolSetting = { kind: "none" };

/** What Infinitary tells the tool: nothing that signs in. */
export const recommendationRequestSchema = z.strictObject({
  provider: z.string(),
  accounts: z.array(z.strictObject({ label: z.string(), key: z.string() })),
  /** Whose work the turn is for: a crewmate's or the first mate's own. */
  work: z.enum(["crew", "firstmate"]),
});
export type RecommendationRequest = z.infer<typeof recommendationRequestSchema>;

/** Why a setting cannot be used as saved, as a typed fact a settings line words. */
export type RecommendationToolProblem = "plain-http" | "bad-address" | "bad-path";

const ABSOLUTE_PATH = /^(\/|[A-Za-z]:[\\/]|\\\\)/;

/** What stops a saved setting from being used, or undefined when it can be. */
export function recommendationToolProblem(
  setting: RecommendationToolSetting,
): RecommendationToolProblem | undefined {
  if (setting.kind === "command") return ABSOLUTE_PATH.test(setting.path) ? undefined : "bad-path";
  if (setting.kind === "http") {
    let url: URL;
    try {
      url = new URL(setting.url);
    } catch {
      return "bad-address";
    }
    if (url.protocol === "https:") return undefined;
    if (url.protocol === "http:") return setting.allowPlainHttp ? undefined : "plain-http";
    return "bad-address";
  }
  return undefined;
}

/**
 * The tool's last answer for a provider, kept at the home. `silent` answered
 * nothing, `slow` missed its seconds, `failed` errored or answered what is no
 * list, and `refused` was never asked because its setting cannot be used.
 */
export type RecommendationAnswer =
  | { at: number; outcome: "answered"; order: string[] }
  | { at: number; outcome: "silent" | "slow" | "failed" | "refused" };

/** How the tool's last answer for each provider went, by provider, for a row to say why the usual ranking decided. */
export const recommendationOutcomesSchema = z.record(
  z.string(),
  z.enum(["answered", "silent", "slow", "failed", "refused"]),
);
export type RecommendationOutcomes = z.infer<typeof recommendationOutcomesSchema>;

/** Reads a tool's answer text: a JSON array of strings, best first; undefined is no list. */
export function parseRecommendation(text: string): string[] | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return undefined;
  }
  const list = z.array(z.string()).safeParse(parsed);
  return list.success ? list.data : undefined;
}
