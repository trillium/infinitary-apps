Adds `inf:run-web-view:state`, `inf:run-web-view:set`, `inf:run-web-view:reach` and `inf:run-web-view:keyless`, which a window opened beside a command asks of the command's first mate to show and set the web view that command serves.
They have `reach` `home`, and the window's page and the command are never served them (`PROGRAM_ONLY_CHANNELS`), since the state holds the links and the run's token.
A first mate that serves no web view refuses them.
A window without this change draws the web view as it did, and a first mate without it answers none of the four.
