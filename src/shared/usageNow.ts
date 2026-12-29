import { z } from "zod";
import { connectorZoomSchema } from "./connectorZoom";

/**
 * Whether the crew and account use read is served (docs/usage-now.md): the
 * same `{ on }` answer as the other connector switches. On until the person
 * turns it off.
 */
export const connectorUsageSchema = connectorZoomSchema;
export type ConnectorUsage = z.infer<typeof connectorUsageSchema>;

/** What every door answers while Settings, Integrations has the switch off. */
// i18n-exempt: read by the connected program or the command, never shown in the window
export const USAGE_SWITCH_OFF =
  "Crew and account use is turned off in Settings, Integrations, Connected services, so it is not served";

const time = z.string();

/** One crewmate working now: the task, where it runs, and the account and model it runs on. */
export const usageWorkingSchema = z.object({
  task: z.string(),
  title: z.string(),
  computer: z.string(),
  account: z.string().nullable(),
  account_id: z.string().nullable(),
  model: z.string().nullable(),
  since: time.nullable(),
});

/** A call's place: the newest one an account or the first mate made. */
const callSchema = z.object({
  last_call: time.nullable(),
  age_min: z.number().int().nonnegative().nullable(),
  model: z.string().nullable(),
  task: z.string().nullable(),
  computer: z.string().nullable(),
});

export const usageAccountSchema = callSchema.extend({
  provider: z.string(),
  account: z.string(),
  account_ids: z.array(z.string()),
  calls_24h: z.number().int().nonnegative(),
  working_now: z.number().int().nonnegative(),
  /** Absent where the account has no allowance reading. Keyed by the reading's own window label. */
  percent_used: z.record(z.string(), z.number()).optional(),
  percent_measured_at: time.optional(),
});

/** What `inf:usage:now` answers, as `infinitary-axi usage --json`, the `usage` tool and `/usage.json` give it. */
export const usageNowSchema = z.object({
  at: time,
  crew: z.object({
    working: z.number().int().nonnegative(),
    idle: z.number().int().nonnegative(),
    queued: z.number().int().nonnegative(),
    working_now: z.array(usageWorkingSchema),
  }),
  first_mate: callSchema.extend({
    account: z.string().nullable(),
    /** Whether its turn is running now. */
    running: z.boolean(),
  }),
  accounts: z.array(usageAccountSchema),
});
export type UsageNow = z.infer<typeof usageNowSchema>;
export type UsageAccount = z.infer<typeof usageAccountSchema>;
