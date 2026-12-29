import { z } from "zod";
import type { ConnectorHost } from "./connectorTools";

/**
 * The `usage` tool (docs/usage-now.md): the crew working now and each
 * inference account's newest call, as `inf:usage:now` answers. A program
 * limited to one project is never served it, since it names every project's
 * tasks (`CLIENT_TOOLS` lists the tools such a program may call).
 */
export function usageTool(host: Pick<ConnectorHost, "dispatch">) {
  return {
    name: "usage",
    ability: "read" as const,
    switch: "usage" as const,
    // i18n-exempt: read by the connected program, never shown to a person
    description:
      "How many crewmates work now, and for every inference account its last call: when, the model, the task and computer, calls in 24 hours, crewmates working on it now and percent of each allowance window used. Answers { at, crew: { working, idle, queued, working_now: [{ task, computer, account, model, since }] }, first_mate, accounts: [{ provider, account, account_ids, last_call, age_min, model, task, computer, calls_24h, working_now, percent_used }] }, accounts newest call first, times in ISO 8601 with the home's offset. It names every project's tasks, so a program limited to one project is not served it.",
    input: z.strictObject({}),
    run: async () => host.dispatch("inf:usage:now", []),
  };
}
