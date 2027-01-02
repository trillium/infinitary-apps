# A web view page's press asks the approving devices, never the first mate's computer's screen

- Status: kept (compared with upstream release v0.8.25 5a1e12f1d)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream gives a web view page an approval route of its own, or the fork drops the web view
- Forwarded: no
- Present in the tree: `src/core/fork_pagePress.ts` `src/core/secrets/fork_pagePress.ts` `src/core/storage/fork_pageApprovals.ts` `src/shared/fork_pageApprovalsActions.ts` `src/renderer/src/settings/fork_PageApprovalsRow.tsx` `src/shared/contract-changes/unattended-page-press.md` `src/core/secrets/fork_pageAsks.test.ts` `src/core/homeMove/fork_pageMoveReady.test.ts` `src/core/update/fork_pageLinuxInstall.test.ts` `tests/e2e/fork_page-approvals.spec.ts`

## What

With "Ask your approving devices from a web view page" on (Settings, General; on by default), a press on a web view page that needs the person confirmed asks no fingerprint, password, file chooser or administrator prompt on the first mate's computer.
A secret use's Allow leaves the use waiting, keeps the card's answers and names each device set up to approve; an approving device's own signed decision runs it, as upstream's remote decisions do.
Backup, Restore, Start over, Unlock, Copy value, a question on a Secrets row and an approving device's code card change nothing and say where the press can be made; a removal is handed to an approving Mac's window.
A Bring that hands a kept key to its program keeps waiting, a move waits for a window that can approve rather than leave the Secrets behind, and a Linux package install and the file change service's restart are refused before the administrator prompt. A program with a window answers a page's request directly, so the mark holds there too.
Off, a page's press asks on the first mate's computer's screen, as upstream's own window does.

## Why

The captain asked to give every consent from any device of their own network.
The web view is the fork's, and upstream's core reads its page as the first mate's own window, so a page opened on a phone raised Touch ID or the password on a screen nobody sits at, and the press waited there.

## Where it lives

src/core/fork_pagePress.ts (the mark on a page's request and the switch's reader), src/main/webView/start.ts (where a page's request is marked), src/core/secrets/fork_pagePress.ts (the person check held back, and the words), src/core/storage/fork_pageApprovals.ts, src/core/fork_settingsHandlers.ts, src/shared/channels/fork_settings.ts, src/shared/fork_pageApprovalsActions.ts, src/renderer/src/settings/fork_PageApprovalsRow.tsx, docs/web-view.md ("Asking your approving devices"), docs/secrets.md ("From a web view page")

## Checked against upstream

Upstream v0.8.25 has no web view, so it has no request that is neither its own window's nor a paired view's.
Its paired-window approvals (2753073fd, 18ca4d703) sign on the device that presses; a browser tab holds no key, so a page cannot take that route and waits for a device that does.

## For the merge

Keep the hooks in upstream's Secrets files, each one or two lines that read the mark.
`protected.ts`: `withPagePressesHeld` at the top of `ProtectedSecrets.open`, which is the guard every path meets.
`answersForUse.ts` and `answersForRows.ts`: `!pagePressAsksDevices()` beside `prompts`, so no "a system prompt is asking" state is drawn.
`approvalCard.ts`: the two lines at the top of `secretStillWaiting`.
`offers.ts`: the two lines after `await running` in `decide`.
`authorityChanges.ts`: `!pagePressAsksDevices()` in `offerRemoval`'s target.
`settingsRecovery.ts`: `pageUpkeepSaid` in `recoveryAction` and `startOver`, before any chooser.
`keyringFromAWindow.ts`: the line in `unlockStorage` before the store's prompt.
`homeMove/secrets.ts`: the line in `ready` before `canConfirm`, which reads `no-approver`.
`placed/homeFseventsd.ts`: `!pagePressAsksDevices()` in `inFrontOf`.
`bring.ts`: `|| pagePressAsksDevices()` on the paired view's refusal in `bringInto`.
`enrollments.ts`: the code card's Confirm raises the card again with the page line for a page's press.
`homeMove/outgoing.ts`: the `secrets-page` gap after the Secrets route; `main/shell.ts`: `!pagePressAsksDevices()` on the window route in `dispatch`; `update/linuxInstall.ts`: the two pkexec guards.
`bringSigned.test.ts` carries one case for that line.
If upstream adds a person check outside `FreshAuthentication`, such as a new system prompt of its own, read it for a page's request too.
The switch's rows sit in the fork's own files, spread into upstream's tables beside the other fork switches; its requests are named `unattended-page-press` so they sort inside the fork's own run of names in the shared contract's test list.
