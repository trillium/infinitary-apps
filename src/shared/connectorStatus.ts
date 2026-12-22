import { z } from "zod";

/** Whether connected programs may read the first mate's status (docs/connector.md, "The first mate's status"). */
export const connectorStatusSchema = z.strictObject({ on: z.boolean() });
export type ConnectorStatus = z.infer<typeof connectorStatusSchema>;
