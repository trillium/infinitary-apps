The integrations view gains an optional `connectorNetwork` with whether the connector listens for services on the private network, its fixed loopback port and why it could not listen, and each connected service gains an optional `keys` count of the keys and sign-ins that still work.
Two new requests, `inf:connector:network` and `inf:connector:key`, turn the listening on or off and make a key for a service that the answer shows once.
A view that does not list this change never sees `connectorNetwork` or `keys`, and never asks the two requests.
