import { z } from "zod";

/**
 * A connector switch's state: whether connected programs may do one thing,
 * on until the person turns it off. Zoom (docs/screens.md, "Zoom") and the
 * first mate's status (docs/connector.md) each read and set one.
 */
export const connectorSwitchSchema = z.strictObject({ on: z.boolean() });
export type ConnectorSwitch = z.infer<typeof connectorSwitchSchema>;
