A connected service's view in the integrations view's `connectors` field carries an optional `wakeUps`, which is `true` while the captain has the wake-up seat on for it this session and absent while it is off.
`inf:connector:allowed` takes one more tick shape, `{ wakeUps }`, which turns the wake-up seat on or off for the named service until the app quits.
A home that does not list this change refuses the tick, so a window controlling it draws no such switch.
A view that does not list this change is sent each service without its `wakeUps`, so it reads Settings, Integrations as before.
