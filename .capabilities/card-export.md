# Agents export one card as a self-contained page

- Status: kept (compared with upstream main; upstream has no card export)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `src/core/clientCopy/cardExport.ts` `docs/card-export.md`

## What

The first mate has an `export_card` tool and the crew's card command has `card export <card id> --out <file>.html`. Either writes one card, open or closed, as one page that loads nothing: its title and sender, its body drawn in a frame that runs no script, its pictures inlined, its stored diagram drawings as they are, and its buttons as labels with the suggested one marked and a line saying to answer in Infinitary. The page follows the display's light or dark scheme. It never holds the thread, typed answers, paths, models or accounts, and a card the app itself raised is refused. A computer that runs work asks the home through a work request. Settings, General, "Let agents export a card as a page" turns every export off; it is on by default.

## Why

A card could not be handed to another screen, such as a panel beside the desk, as a file; the crew had to retype it.

## Where it lives

src/core/clientCopy (cardExport.ts, cardPage.ts), src/core/pi/cardTool.ts, src/core/axi/appToolRegistry.ts, src/shared/cardExport.ts, the `inf:work:export-card` and `inf:settings:card-export` requests, src/renderer/src/settings/CardExportRow.tsx, src/shared/contract-changes/card-export.md, docs/card-export.md

## Checked against upstream

Upstream has no client copy (a fork feature, client-copy-and-diagram-layout.md), whose renderer this reuses, and no tool or command that writes a card.

## For the merge

Keep. No saved-data migration: the switch is its own `card-export` row, written only while off. src/core/services.ts is held at its size line, so `startHomeCardExport` is exported through src/core/cardPages/homeCardPages.ts.
