import type { ScriptedCall } from "../../helpers/scriptedCalls";
import type { Scenario } from "../mockProvider";
import { sinceLastUser } from "../providerRequest";
import { claudeStarter } from "../starters";

/**
 * The Fable account (docs/use-when.md, "The Fable account"): the captain asks
 * for a task on Fable or on Sonnet, and the first mate starts it through
 * spawn_crewmate naming that model (`override_model_id`), as it does for a
 * model the captain names. Each crewmate counts the anchor links, reports
 * once and ends, so the next start never waits for a free agent.
 *
 * An ask reads `start on Fable: <title>` or `start on Sonnet: <title>`.
 */
export const FABLE_MODEL = `anthropic-claude/${claudeStarter("premium").id}`;
export const SONNET_MODEL = `anthropic-claude/${claudeStarter("medium").id}`;
const ASK = /start on (Fable|Sonnet): ([^\n"]+)/;
const CREW_GOAL = "Count the anchor links.";
export const FABLE_CREW_REPORT = "Counted the anchor links: forty.";

function firstmateMove(body: string): { calls: ScriptedCall[] } | { text: string } | undefined {
  const { user, results } = sinceLastUser(body);
  if (!user.includes("[user]")) return undefined;
  const asked = user.slice(user.lastIndexOf("[user]")).match(ASK);
  if (!asked) return undefined;
  if (results.length > 0) return { text: "Started it." };
  const [, model, title = ""] = asked;
  return {
    calls: [
      {
        name: "spawn_crewmate",
        args: {
          title: title.trim(),
          goal: CREW_GOAL,
          user_words: asked[0],
          shape: {
            override_model_id: model === "Fable" ? FABLE_MODEL : SONNET_MODEL,
            rigor_ask: "quick",
          },
        },
      },
    ],
  };
}

export const fableAccount: Scenario =
  () =>
  ({ body, isFirstmate, wantsStream, hasToolResults }) => {
    if (isFirstmate) return wantsStream ? firstmateMove(body) : undefined;
    if (!body.includes(CREW_GOAL) || !wantsStream) return undefined;
    if (hasToolResults) return { text: "done" };
    return { calls: [{ name: "report", args: { text: FABLE_CREW_REPORT } }] };
  };
