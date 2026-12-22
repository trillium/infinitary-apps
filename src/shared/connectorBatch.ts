import { type ConnectorZoom, connectorZoomSchema } from "./connectorZoom";

/** Whether connected programs are served read_cards and done_many (docs/connector.md, "Many cards in one call"): the same `{ on }` answer as the zoom switch's. */
export const connectorBatchSchema = connectorZoomSchema;
export type ConnectorBatch = ConnectorZoom;
