# A client's private answer page

- Status: kept (nothing in upstream main or release v0.8.18 serves a client's cards on a web page)
- Commits: `7502903c4` `91036639f` `34fe612f6` `005ab4db2`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

A connected program limited to one project (a client) can have a private web page. In Settings, Integrations, its Answer page row makes a link that goes straight to the clipboard; whoever holds the link sees that project's open cards, with their questions and buttons, and presses them at once, marked From the client's name. Enter in a field or on an option sends nothing; only a button's press sends its choice.

The page is the client's own tools drawn, so the host's limit is the one a program meets: every read is the client's filtered read, every press goes through `choose`, a button that needs the person at a computer, or whose effect asks for a consent, is drawn disabled, any other consent button is refused if sent, and a card changed since it was read is not pressed. One key per client; a new link, lifting the limit, removing the client or End link ends it. Every request that is not a live client's answers one 404.

## Why

A client with no program of their own still needs to answer the decisions of their project. The fork's connector already limited a program to a project; this gives that limit a door a person can open.

## Where it lives

src/core/connector (answerServer, answerPage, homeAnswers, store), src/renderer/src/settings/ConnectorsSection.tsx, src/shared/contract-changes/connector-answer-page.md, docs/connector.md, and tests/client-answer-enter.test.ts, whose Chromium starts with TMPDIR at the run's chromium-temp folder (tests/helpers/browserChromiumTemp.ts), so a shared-memory file Chromium leaves on Linux fails no unit run
