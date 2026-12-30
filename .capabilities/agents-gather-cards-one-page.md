# Agents gather chosen cards onto one page

- Status: kept (compared with upstream main 9d6fd513b and release v0.8.18 3941e74d6)
- Commits: `067400067` `c94da2060` `1876242dc` `92bd0f192`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/cardPages/cardPages.ts` `docs/card-pages.md`

## What

The first mate and every crewmate get a `gather_cards` tool, and the card command has a gather verb. It takes 1 to 12 card ids, a title and an optional why. The home keeps one private page per set behind a 192-bit key that no answer, note, log or record holds, and raises one note with Open the page and End the page. A page ends when every card on it closes, after 7 days, or at End the page; the same task naming the same cards revises its note. When the device's browser cannot open the page, the desktop window brings the note back to the front with the reason. Until the page's own listener serves, every call is refused with a plain answer that tells the agent to show the cards with emit_card instead. The phone apps list the card-pages change in their hello and hand a pressed page's address to the device's browser.

## Why

A set of cards that belong together had no way to open together on one page; a note promising a page that could not yet open would mislead the person, so the refusal comes first.

## Where it lives

src/core/cardPages (cardPages.ts, cardPageStore.ts, cardPageNote.ts, homeCardPages.ts), src/shared/cardPages.ts, src/shared/contract-changes/card-pages.md, src/core/pi/cardTool.ts, src/core/axi/appToolRegistry.ts, `sayOnReturn` in src/renderer/src/app/cardActions.ts, docs/card-pages.md, and the phone's PhoneCardPagesTests.swift and PhoneSessionTest.kt.

## Checked against upstream

Upstream main 9d6fd513b has no `gather_cards` tool and no src/core/cardPages. Its docs mention a "card pages" only where a shown card page loses focus (docs/keyboard.md), which is a different thing.

## For the merge

Keep. Upstream has changed 36 of this commit's files since 7fdd090c2 and shares several of its areas:
- `HOST_OPS` (src/shared/hostOps.ts): upstream e44728c15 imports and appends `TERMINAL_STEP_OP`; this commit adds the open-card-page and end-card-page ops beside it. Keep both lists' entries.
- src/core/orchestrator/hostOps.ts: upstream e44728c15 adds `setTerminalSteps` beside this commit's `setCardPages`, and f7c00bda0, b96c1fbe6 and bd5d1cd01 edit other parts of that file. Keep both.
- src/core/pi/cardTool.ts (12 upstream commits), src/core/services.ts (25) and src/core/orchestrator/crewSupervisorOptions.ts (14): keep this commit's gather wiring and take upstream's other edits.
- src/core/axi/appToolRegistry.ts: the card command's `gather` verb sits between `close` and `reply`. Upstream's readerCommandTool.bounded.test.ts (in v0.8.20) counts the verbs an unsafe data reader does not hold; the fork's count is upstream's plus this one.
