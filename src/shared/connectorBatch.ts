import { z } from "zod";

/** Whether connected programs are served read_cards and done_many (docs/connector.md, "Many cards in one call"). */
export const connectorBatchSchema = z.strictObject({ on: z.boolean() });
export type ConnectorBatch = z.infer<typeof connectorBatchSchema>;
