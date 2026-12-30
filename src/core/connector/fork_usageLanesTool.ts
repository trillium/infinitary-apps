import { z } from "zod";
import type { LanesAnswer, LanesAsk } from "../orchestrator/fork_lanes";

/**
 * The `usage_lanes` tool (fork; docs/helper/fork_usage-lanes.md): which
 * account, computer and model a launch can name, which allowance each pair
 * draws on, how much of it is used, when it resets and whether a launch
 * there starts now. It names every account of the captain, so a program
 * limited to one project is never served it (`CLIENT_TOOLS`).
 */

export type UsageLanesDeps = {
  /** The project a name stands for, as `new_task` reads it. */
  projectIdOf: (name: string) => Promise<string | null>;
  lanes: (ask: LanesAsk) => LanesAnswer;
};

export type UsageLanesAsked = {
  account?: string;
  computer?: string;
  model?: string;
  project?: string;
};

const name = z.string().trim().min(1).max(200).optional();

export function usageLanesTool(deps: UsageLanesDeps) {
  return {
    name: "usage_lanes",
    ability: "read" as const,
    // i18n-exempt: read by the connected program, never shown to a person
    description:
      "The usage lanes a launch can name: one account of one computer and one model, which together decide which allowance the work draws on. Answers { at, accounts: [{ computer, computer_name, account, account_id, buckets, unknown, models: [{ model, can_start, why, own_buckets }] }], out_of_reach }. buckets are what every model of the account draws on (session, weekly), own_buckets what that model draws on beside them (such as Fable weekly), each with percent_used and resets_at where the reading says so. unknown says what the reading leaves out: say so to the captain, never fill it in. can_start is yes, waits (taken, and starts by itself at the reset) or no, with why. Without model it lists the models placed at a level in Settings. To use a lane, pass its account_id, computer and model to new_task or start_task.",
    input: z.strictObject({
      account: name.describe("Only this account, by login email, name in Settings or id"),
      computer: name.describe("Only this computer, by name or id, or this-mac"),
      model: name.describe('Only this model, by id or plain words such as "Fable week"'),
      project: name.describe("The project the work is in, since an account may serve only some"),
    }),
    run: async ({ project, ...ask }: UsageLanesAsked) =>
      deps.lanes({
        ...ask,
        ...(project !== undefined ? { projectId: await deps.projectIdOf(project) } : {}),
      }),
  };
}
