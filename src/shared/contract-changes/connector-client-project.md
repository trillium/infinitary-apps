A connected service can be limited to one project, through one more tick of `inf:connector:allowed`: the project's id, or null to lift the limit.
A service's view in the integrations view's `connectors` field then carries an optional `project`, the id of the project it is limited to.
A home that does not list this change refuses the new tick, so a window controlling it shows no project row and a service never reads as limited.
A view that does not list this change is sent each service without its `project`, so it reads Settings, Integrations as before and shows no limit.
