# Every infinitary-axi request over HTTP at the local door

- Status: kept (compared with upstream main a24633bc5 and release v0.8.18 3941e74d6)
- Commits: `a02c8153b`
- Upstream change: none
- Present in the tree: `src/core/axi/httpCommands.ts` `release-notes/changes/command-over-http.json`

## What

The local door that `infinitary-axi` enters through also answers plain JSON. `POST /command` takes one request as a view's `invoke` frame names it (`{channel, args}`) and answers as the socket's `result` does; `GET /command` lists every request a POST reaches, and `?channel=` names one request's arguments. It is the same door with the same TLS pin, key header, `Origin` refusal, crew and command-switch checks, and the same captain's tool, so a change is recorded `through: "command"` as `api` records it. A window app's own door answers it the same way.

## Why

A program of the person's, such as a voice control script, reaches every request the command's `api` verb reaches without a shell or the launcher.

## Where it lives

src/core/axi/httpCommands.ts, src/core/axi/httpCommands.test.ts, docs/axi-commands.md ("Infinitary over HTTP"), docs/connection.md, scripts/limits.ts (`HTTP_COMMAND_MAX_BYTES`)

It also edits files shared with upstream: src/core/axi/commandDoor.ts, src/core/connection/commandAdmission.ts, src/core/axi/captainCommands.test.ts and src/main/windowDoor.ts (the window's own door, axi-window-run.md).

## Checked against upstream

Upstream main a24633bc5 and release v0.8.18 have no `httpCommands` and no JSON answer at the door: `git grep` for `httpCommands` and `POST /command` over both finds nothing. Upstream's `COMMAND_PATH` in src/shared/connection.ts is the path the launcher posts its form fields to, which this change leaves as it is: a request is JSON only when it is a GET or a POST whose `content-type` is `application/json`.

## For the merge

Keep. A clash in commandDoor.ts or commandAdmission.ts keeps upstream's admission and adds the JSON branch beside the launcher's form branch.
