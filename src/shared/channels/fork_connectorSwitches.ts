import { z } from "zod";
import { connectorZoomSchema } from "../connectorZoom";
import { setupAnswerSchema, setupOpSchema } from "../fork_accountSetup";
import { connectorStatusSchema } from "../fork_connectorStatus";
import { connectorUsageSchema } from "../usageNow";

/**
 * Fork: the connector's switches that live in a file of the fork's own, and
 * the account jobs the command and a connected program start
 * (docs/helper/fork_account-commands.md). `signInsChannels` spreads these at
 * the place the usage switch was declared, so a new one adds no line there.
 */
export const connectorSwitchChannels = {
  // Whether the crew and account use read is served (docs/usage-now.md).
  "inf:connector:usage:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: connectorUsageSchema,
  },
  "inf:connector:usage:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.boolean()]),
    response: connectorUsageSchema,
  },
  // Whether connected programs may read the first mate's status (docs/connector.md, "The first mate's status").
  "inf:connector:status:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: connectorStatusSchema,
  },
  "inf:connector:status:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.boolean()]),
    response: connectorStatusSchema,
  },
  // One ask of the account jobs: start one, read it on, answer a sign-in's step or stop it.
  "inf:connector:account-setup": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([setupOpSchema]),
    response: setupAnswerSchema,
  },
  // Whether the command and connected programs may set up accounts.
  "inf:connector:account-setup:get": {
    effect: "read",
    surface: "core",
    reach: "views",
    request: z.tuple([]),
    response: connectorZoomSchema,
  },
  "inf:connector:account-setup:set": {
    effect: "change",
    surface: "core",
    reach: "views",
    request: z.tuple([z.boolean()]),
    response: connectorZoomSchema,
  },
} as const;
