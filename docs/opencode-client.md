# OpenCode's free models

Infinitary runs crew work on OpenCode's free models through the OpenCode program the person installed.
There is no sign-in and no secret.
The app ships no OpenCode binary and downloads none.

The provider id is `opencode-free-models`.
Its chip reads OpenCode free models.
Turning it on checks the installed program, keeps the allowed models that program offered, and places those models at Simple.
A model whose provider trains on prompts takes only work on a public MIT project, and its task reaches no integration ("Models that train on prompts" below).
The first mate has no seat on this provider.
A crewmate that reads outside data never routes here, because the program's tools cannot be limited to reading.

## The program

The oldest program this backend runs is OpenCode 2.5.1.
It is started as `opencode acp` in the task's working copy with the task's shell environment, through the shared Agent Client Protocol client.
It is looked for in `~/.opencode/bin`, `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin` and then the search path; on Windows in `%USERPROFILE%\.opencode\bin` and then the search path.
`INFINITARY_OPENCODE_LOOKUP=home` leaves the folders in the home alone, and the e2e launcher sets it, so no journey finds the program installed on the computer it runs on.
A missing program greys the chip and links OpenCode's install page.
The app never runs the install script.

Each run keeps its settings and database in a `0700` folder beside the task record, `opencode/`, through `OPENCODE_CONFIG_DIR` and `OPENCODE_DB`.
`OPENCODE_DISABLE_PROJECT_CONFIG` is set, and `OPENCODE_API_KEY` is dropped, so a key on the computer cannot sign the run in.
`HOME` and `XDG_*` are never assigned: OpenCode passes those into the model's shell.
`OPENCODE_CONFIG` and `OPENCODE_CONFIG_CONTENT` are dropped, so no other settings file layers over this one.
`opencode.json` denies every provider but `opencode` and denies web search, disables share and update, turns snapshots and automations off, and pins the session model for the default, title and compaction agents.

It also denies these tools.

- `subagent`, `classify`, `generate_image` and `generate_video` take any model by name, so work sent through one could leave the list below.
- `skill`: the program has a `report` skill of its own, which a crewmate told to report could load in place of the app's `report` command.
  The crew's skills reach the model as files its instructions name.
- `execute`: with code mode on, the tools the app still serves over the protocol, those with no command, are reached only through code the model writes.
  Without it they are listed by name, as `infinitary_<name>`.
- `question`: a crewmate asks on a card.

## No sign-in

OpenCode 2.5.1 copies `~/.local/share/opencode/auth.json` into each database it creates, and no setting stops it without moving `HOME` or `XDG_DATA_HOME`.
Before every session and program check the app starts and stops the program once, then deletes the copied sign-ins from that database.
A database without the expected tables refuses the session.

## Instructions and reopening

The protocol has no field for instructions, so they head the first prompt, and head the next one again after they change or the conversation is reopened.
A reopened task asks for its own conversation with `session/resume`, and starts a new one only when the program no longer holds it.

OpenCode's own web search is off, so a crewmate here gets the app's `web_search` while a source on the Web search list is on (`docs/web-search.md`).

## Stopping and the record

A stop sends `session/cancel` and returns at once; a program that has not ended the turn in ten seconds is stopped.
A prompt after the program stopped or was let go starts it again and reopens the conversation.

The app writes the conversation's record itself, in the Pi dialect, under the task's record folder, so Activity and Observe read it.

## Shell commands stay in the foreground

OpenCode moves a command that outlasts its two-minute limit, or one the model asks to run in the background, out of the turn.
It then answers the prompt, and resumes the model by itself when the command ends, with nothing on the protocol to say when that work is over.
The app would call the crewmate stopped while it went on, so the task's settings folder holds a plugin that keeps every `shell` call in the foreground with the longest timer OpenCode takes.
The turn lasts as long as the command, and a stop ends both.
The crewmate's note says so, and that a server is started with `&` and its output sent to a file.

## The models

A typed list decides what is offered.
Each row names the model id, OpenCode's privacy words, the day those words were read, the page they were read from, and whether those words let the provider train on prompts (`trains`).
The list today is DeepSeek V4.1 Flash Free, Hy4 flash Free, MiMo-V2.6-Flash Free, SubQ Savant 1.4 Free and Muse Ember 1.1 Free, which do not train, and Big Pickle, Flint 1.1 Free and Iceman Free, which do.
The Nemotron free models stay off the list, because NVIDIA's trial terms ask for no confidential data.
The first row is the program's default model, so it is one that does not train.
A model stays on the list until a fix ships after the terms change.
The wire id is `opencode/<id>`.
Every open sets that id and refuses the turn unless OpenCode's answer to that request names it.
A model is offered only when the program offers it and the list names it.
A model update that names any other model ends the turn and stops the program; the next prompt reopens the conversation and sets the model again.
A child session ends the turn the same way, since its updates name no model.

With no allowance reading, these models rank behind measured paid models in the same slot.

## Models that train on prompts

OpenCode's words for Big Pickle, Flint 1.1 Free and Iceman Free say collected data may be used to improve the model during its free period.
Routing gives such a model only a task whose project is public and MIT-licensed where it lives (`trainsOnPrompts`, `OpenProjects`).
The project is the one the work lands in, the upstream project for a contribution from an owned fork.
GitHub's answer is `visibility` and `license.spdx_id` of `GET /repos/{owner}/{repo}`; GitLab's is `visibility` and `license.key` of `GET /projects/:id?license=true`.
A project on Bitbucket or a plain Git host, a task with no project, a failed read and a read that takes longer than five seconds all count as not open, and the work goes to a model that does not train.
An answer is kept for ten minutes and a failed read for one minute.
The project is read only while such a model is among the available models, so a person without one never sends the read.
The Models board is the switch: taking these models out of Simple keeps them off open-source work too.
A task that names one for other work waits instead of starting on another model, as any task does whose named model no computer it may run on serves, and the first mate hears it once (`namedModelWaitWake`).
Such a model takes development work only, never the captain's own data (the captain's answer on its review: "We should be using them for development only, not reading my email").
A task on one reaches no integration, Gmail and the rest: its call, ask ahead, kept ask and hold's look are refused ([Integrations](integrations.md#models-that-train-on-prompts)).
Its browser never uses a signed-in site by the site's `Use it without asking` rule, only by the captain's click on its request card, and a site it got by the rule before the move goes before its next command ([Task browser](task-browser.md#signed-in-sites)).
A task whose conversation already holds words from outside (`OutsideReads.holds`) never routes or moves to one, whatever its project.
The ledger names only fenced kinds - Google, the inbox and an MCP server reached at an address - and files from outside, so a task that read a forge connection or an MCP program run on the computer can still move to one.
Pages a task read in a signed-in browser are not noted either, so what it read there stays in its conversation after a move to one.

## A spent free limit

OpenCode answers a spent free model with JSON-RPC error data `errorName: provider.free-limit`, `status` 429 and `retryAfterMs`.
That becomes a typed spent reading for that model, held until `retryAfterMs` passes.
The account itself is not cut off: the other free models serve on, and routing reads the refused one as spent until then (`docs/quota.md`, "A hold on one model").

## Computers that run work

A computer that runs work offers the provider only when both sides list the change `opencode-free-models`.
An older home does not see the row, and an older computer does not receive a turn on this backend.
It offers the models that train on prompts only to a home that also lists `opencode-open-source-models`, since an older home would route them to any project.
The account row is an ordinary registry string.
No secret is stored.
