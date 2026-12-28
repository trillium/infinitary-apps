A connected service's view in the integrations view's `connectors` field carries an optional `everything`, which is `true` while the captain's Allow everything is on for it and absent while it is off.
`inf:connector:allowed` takes one more tick shape, `{ everything }`, which turns Allow everything on or off for the named service.
A home that does not list this change refuses the tick, so a window controlling it draws no such switch.
A view that does not list this change is sent each service without its `everything`, so it reads Settings, Integrations as before.
