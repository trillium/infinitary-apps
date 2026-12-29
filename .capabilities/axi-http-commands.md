# The local door answers every action over HTTP

- Status: kept (compared with upstream main a24633bc5)
- Commits: `a02c8153b` `26714789b`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/axi/httpCommands.ts` `src/core/axi/httpCommands.test.ts`

## What

The door `infinitary-axi` enters through also answers plain JSON: `POST /command` takes one request as the socket's invoke frame names it, and `GET /command` lists every request a POST reaches, or one request's arguments. It keeps the command's TLS pin, key, `Origin` refusal, crew and switch checks and captain's tool. A window app's own door answers it too.

## Why

A program on the first mate's computer reaches what `infinitary-axi api` reaches without a shell or the launcher.

## Where it lives

src/core/axi/httpCommands.ts and its test, src/core/axi/commandDoor.ts, src/core/connection/commandAdmission.ts, src/main/windowDoor.ts, scripts/limits.ts, docs/axi-commands.md ("Infinitary over HTTP"), docs/connection.md.

## Checked against upstream

git grep for `httpCommands` and `GET /command` over upstream main a24633bc5 finds nothing under src or docs.

## For the merge

Keep. Keep `commandDoor.ts`'s and `windowDoor.ts`'s HTTP branch beside upstream's door changes.
