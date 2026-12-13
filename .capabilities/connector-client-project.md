# A connected program limited to one project's cards

- Status: kept (nothing in upstream main or release v0.8.18 limits a connected service to a project)
- Commits: the commits titled feat(connector): limit a connected program to one project's cards and fix(connector): refuse a one-project client in a build from before the limit
- Upstream change: none

## What

In Settings, Integrations, the captain picks a project for a connected service, which makes it a client. A client sees and presses every open card of that project's tasks, with no mark on each card, and a press acts at once, marked From the client's name.

The host enforces the limit. A client's abilities stay read and answer and its grants stay empty; only `card`, `cards`, `card_media`, `choose` and `done` are listed and served; every card read, past-card read and the chat sync keeps only cards of the project's tasks; `connectorCardGate` refuses a press on any other card; and a client reads no task id, author, thread or model: an open card without them, a past card from an allow-list of title, words, buttons, files, ending and answers. A picture or demo is read under the in-project card that lists it.

A client's abilities are saved under `clientAbilities`, with `abilities` and `grants` written empty, so a build from before the limit, which drops `project`, serves the client nothing after a switch back to it.

## Why

A person needs to give a client the decisions of one project without giving it the crew, the other projects or any consent. Before this, a connected program read every open card.

## Where it lives

src/core/connector, src/shared/connector.ts, src/renderer/src/settings/ConnectorsSection.tsx, docs/connector.md, src/shared/contract-changes/connector-client-project.md
