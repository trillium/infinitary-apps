import type { Scenario } from "../mockProvider";
import { latestServedTurn } from "../providerRequest";

/** One short sentence, which a voice reads whole and in one part. */
export const SPOKEN_ANSWER = "The review found one fault, and the fix is ready.";

/**
 * The first mate's answer to whatever the captain asks: the same sentence
 * each time. A real voice service writes down what it heard in its own
 * spelling, so its check (`fork_voice-service-live.check.spec.ts`) cannot
 * script an answer by the request's exact words.
 */
export const spokenAnswer: Scenario = () => (request) => {
  if (!request.isFirstmate || !request.wantsStream || request.hasToolResults) return undefined;
  const asked = latestServedTurn(request.body)?.segments.some((segment) => segment.kind === "user");
  return asked ? { text: SPOKEN_ANSWER } : undefined;
};
