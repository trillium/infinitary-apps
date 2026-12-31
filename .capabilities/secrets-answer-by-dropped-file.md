# Answer a Secrets ask by dropping a credentials file

- Status: kept (compared with upstream release v0.8.20 205dcebba and upstream main a5f3b9c006)
- Commits: `9342134e4` `533542ee9` `fad335184` `0b48a1dc2` `1161ea814` `b63dbc7dd` `5741aaa5f` none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/secrets/secretDrops.ts` `src/core/secrets/dropRead.ts` `src/core/secrets/askTemplate.ts` `src/core/secrets/askKeepLoop.ts` `tests/e2e/secret-ask-file.spec.ts` `tests/e2e/fork_browser-door-own-answers.spec.ts` `tests/e2e/fork_browser-ask-file-stays.spec.ts`

## What

A waiting Secrets ask can be answered with a file. The card draws a drop strip with Choose file, Show drop folder and Save template, and takes a file dragged onto it. The strip sits between the ask's fields and its buttons, so Shift+Tab from Don't save walks back through those three buttons before the fields. Each waiting ask also has a private folder (mode 0700, kept out of Time Machine and Spotlight) that Infinitary watches only while the ask waits. The core's stop ends each watch, so a home closed with an ask waiting, such as a phone gate part's test home, lets its process end. Infinitary reads the file as NAME=value lines or as one whole value, fills the card, removes the file and leaves Save to the person. An ask may carry a one-line scope and a file-name pattern per secret, and the first mate's tool, whose `secrets` parameter says what each takes, and `ask --secrets` take them. The template is a values-free file of names and scopes. The Use history row, the journal line and the asker's inbox say a value was kept from a dropped file, never the value, its length or a digest. A window on another computer sends the file's bytes and removes its own copy once the home answers taken; the web view only says where to drop the file, and a paired browser saves the template as its own download. A paired browser sends the bytes too but can remove nothing, so its card says, before a file is given and once it is taken, that the file stays on that device for the person to delete after saving, since the value is only held until Save. The iPhone and iPad cards offer Choose file, send the file's bytes, remove the original once taken and say when an iCloud Drive file stays in Recently Deleted. A window whose home does not list `secrets-ask-file` draws none of it.

## Why

A key held as a file, such as an App Store `.p8`, otherwise has to be pasted into the card or read by an agent; a dropped file keeps the value from every agent.

## Where it lives

src/core/secrets (askToKeep, askKeepLoop, askTemplate, dropRead, secretDrops, asks, handlers, journal, wiring), src/core/pi/secretTools.ts, src/core/axi/secretsCommands.ts, src/shared/contract-changes/secrets-ask-file.md, src/main/ipc (droppedFile, inf:app:open-secret-drop, inf:app:save-secret-template, inf:app:remove-dropped-file), src/preload/api.ts, src/renderer/src/cards/SecretAskFields.tsx, src/renderer/src/cards/fork_secretFileLeft.ts and src/shared/fork_secretFileStays.ts (what a window says of a file it cannot remove), src/renderer/src/app/stage/StackedCard.tsx, src/renderer/src/settings/SecretsTab.tsx, docs/secrets.md ("Answering with a file"), primitives/secrets.md, the docs site's secrets page, release-notes/changes/secrets-ask-dropped-file.json, ios/Infinitary (PhoneSecretFile.swift, PhoneSecretAsk.swift, PhoneCardActions.swift), scripts/generate-phone-contract.ts, src/web/fork_standIns.ts (a paired browser's Save template), tests/e2e/secret-ask-file.spec.ts, tests/e2e/secret-ask.spec.ts, tests/e2e/fork_browser-door-own-answers.spec.ts and tests/e2e/fork_browser-ask-file-stays.spec.ts

## Checked against upstream

Upstream release v0.8.20 and main a5f3b9c006 take a Secrets ask's values only typed into the card; neither watches a drop folder or accepts a file for an ask.

## For the merge

Keep. The ask's keep loop lives in `keepFields` (askKeepLoop.ts) and Save and a dropped file both go through it; when upstream edits the keep loop in askToKeep.ts, port the edit there. Keep the `secrets-ask-file` contract change listed in the views' hello so an older view gets the plain Keep offer (`plainKeepOffer` in taskAllow.ts).
