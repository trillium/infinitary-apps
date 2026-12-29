import type { Scenario } from "../mockProvider";
import { sinceLastUser } from "../providerRequest";

/**
 * Two asks, each one spawn_crewmate: ordinary Normal work with no model
 * named, and Normal work that names the Simple-only model. The answer read
 * back is the short "Started it." once the spawn's result is in.
 */
export const SIMPLE_ONLY_FALL_ASK = "spawn the dial polish as ordinary work";
export const SIMPLE_ONLY_FALL_TITLE = "Polish the dial";
export const SIMPLE_ONLY_NAMED_ASK = "spawn the needle polish on the kept model";
export const SIMPLE_ONLY_NAMED_TITLE = "Polish the needle";

export const simpleOnlySpawn =
  (keptModel: () => string): Scenario =>
  () =>
  ({ body, isFirstmate, wantsStream }) => {
    if (!isFirstmate || !wantsStream) return undefined;
    const { user, results } = sinceLastUser(body);
    if (!user.includes("[user]")) return undefined;
    const ask = user.slice(user.lastIndexOf("[user]"));
    const pick =
      (ask.includes(SIMPLE_ONLY_NAMED_ASK) && [
        SIMPLE_ONLY_NAMED_TITLE,
        SIMPLE_ONLY_NAMED_ASK,
        true,
      ]) ||
      (ask.includes(SIMPLE_ONLY_FALL_ASK) && [SIMPLE_ONLY_FALL_TITLE, SIMPLE_ONLY_FALL_ASK, false]);
    if (!pick) return undefined;
    if (results.length > 0) return { text: "Started it." };
    const [title, words, named] = pick as [string, string, boolean];
    return {
      calls: [
        {
          name: "spawn_crewmate",
          args: {
            title,
            goal: `${title}.`,
            user_words: words,
            shape: {
              intelligence: "medium",
              rigor_ask: "quick",
              ...(named ? { override_model_id: keptModel() } : {}),
            },
          },
        },
      ],
    };
  };
