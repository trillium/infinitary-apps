import { z } from "zod";

/** Whether connected programs may zoom Infinitary's windows (docs/screens.md, "Zoom"). */
export const connectorZoomSchema = z.strictObject({ on: z.boolean() });
export type ConnectorZoom = z.infer<typeof connectorZoomSchema>;
