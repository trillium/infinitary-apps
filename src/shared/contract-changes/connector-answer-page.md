A connected client can have a private answer page, through one more request, `inf:connector:answer-link`: with a service's name, `make`, `copy` or `remove`, and for `make` the public address that reaches the page, it answers the page's address, or null when the service has none.
A service's view in the integrations view's `connectors` field then carries an optional `answerLink`, true while the client has an address.
A home that does not list this change has no such request, so a window controlling it draws no answer page row.
A view that does not list this change is sent each service without its `answerLink`, so it reads Settings, Integrations as before.
