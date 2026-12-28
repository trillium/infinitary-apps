A connected service's Pause and Remove are new requests, `inf:connector:pause` and `inf:connector:remove`, each answering the integrations view.
The integrations view gains an optional `connectors` list of the services the person connected through `infinitary-axi mcp`, with each one's grants, last use and the presses its grants did not cover.
The host's two new card operations, `connector-allow` and `connector-decline`, answer the card that asks whether a service may connect.
The record of what a change did gains `connector:<service>` beside `command` as the place a change came from.
A view that does not list this change never sees them: the home leaves the connect card's two buttons, a service's `connector:` mark and the integrations view's `connectors` list out of what it sends, and the view never asks the two requests.
The press card a refused press raises (`docs/connector.md`, "Asking when a press is refused") answers with the same two operations and an argument that names its kind, `press:<name>` or `everything:<name>`, and button ids that carry its ask: a phone of any build is sent its buttons, and a desktop view reads them as it reads the connect card's.
