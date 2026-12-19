A connected service's view in the integrations view's `connectors` field carries an optional `asks`, which is `false` once the captain turned off the card a refused press raises for it and absent while the card is on.
`inf:connector:allowed` takes one more tick shape, `{ asks }`, which turns that card on or off for the named service.
A home that does not list this change refuses the tick, so a window controlling it draws no such switch.
A view that does not list this change is sent each service without its `asks`, so it reads Settings, Integrations as before.
