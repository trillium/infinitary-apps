A connected service's Pause and Remove are new requests, `inf:connector:pause` and `inf:connector:remove`, each answering the integrations view.
The integrations view gains an optional `connectors` list of the services the person connected through `infinitary-axi mcp`, with each one's grants, last use and the presses its grants did not cover.
The host's two new card operations, `connector-allow` and `connector-decline`, answer the card that asks whether a service may connect.
The record of what a change did gains `connector:<service>` beside `command` as the place a change came from.
An older side leaves the list out, never sees the requests, and draws the service's name as the command's.
