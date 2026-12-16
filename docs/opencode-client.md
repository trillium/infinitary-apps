# OpenCode's free models

Infinitary runs crew work on OpenCode's free models through the OpenCode program the person installed.
There is no sign-in and no secret.
The app ships no OpenCode binary and downloads none.

The provider id is `opencode-free-models`.
Its chip reads OpenCode free models.
Turning it on checks the installed program, keeps the allowed models that program offered, and places those models at Simple.
The first mate has no seat on this provider.
A crewmate that reads outside data never routes here, because the program's tools cannot be limited to reading.

## The program

The oldest program this backend runs is OpenCode 2.5.1.
It is started as `opencode acp` in the task's working copy, through the shared Agent Client Protocol client.
A missing program greys the chip and links OpenCode's install page.
The app never runs the install script.

Each run keeps its settings and database in a `0700` folder beside the task record, `opencode/`, through `OPENCODE_CONFIG_DIR` and `OPENCODE_DB`.
`OPENCODE_DISABLE_PROJECT_CONFIG` is set, and `OPENCODE_API_KEY` is dropped, so a key on the computer cannot sign the run in.
`HOME` and `XDG_*` are never assigned: OpenCode passes those into the model's shell.
`opencode.json` denies every provider but `opencode`, allows `websearch.use`, disables share and update, turns snapshots and automations off, and pins the session model for the default agent and the title agent.

## The models

A typed list decides what is offered.
Each row names the model id, OpenCode's privacy words, the day those words were read, and the page they were read from.
The list today is DeepSeek V4.1 Flash Free, Hy4 flash Free, MiMo-V2.6-Flash Free, SubQ Savant 1.4 Free and Muse Ember 1.1 Free.
A model stays on the list until a fix ships after the terms change.
The wire id is `opencode/<id>`.
Every open sets that id and refuses the turn unless OpenCode confirms it.
A model update or a child-session update that names any other model ends the turn.

With no allowance reading, these models rank behind measured paid models in the same slot.

## A spent free limit

OpenCode answers a spent free model with JSON-RPC error data `errorName: provider.free-limit`, `status` 429 and `retryAfterMs`.
That becomes a typed spent reading for that model, held until `retryAfterMs` passes.
The account itself is not cut off.

## Computers that run work

A computer that runs work offers the provider only when both sides list the change `opencode-free-models`.
An older home does not see the row, and an older computer does not receive a turn on this backend.
The account row is an ordinary registry string.
No secret is stored.
