# The rebuild on upstream v0.8.23

The fork was rebuilt from the released upstream tag v0.8.23 (`6808758448`) as one commit per feature of this ledger, the way the rebuild on v0.8.22 (`58944c7bd`) was made, and the features fork main landed while it was built were carried into the same entries.
Fork main joins it through real merge commits: the first records fork main as already carried and keeps the rebuilt tree, and each later one brings in what fork main landed while the rebuild was checked and reviewed. So git knows the fork holds v0.8.23, and the next take starts from it (upstream-sync.md).
Upstream takes land as merge commits, never a squash; upstream-sync.md says how the merge card is made to send one. Feature changes still land as before.

## How the history is laid out

- Each `feat(fork):` commit carries one ledger entry's changes and names the entry and the fork commits it came from: 143 of them on v0.8.23, two of them first rebuilt on their own before the rest.
- Then one commit for what no entry owns, one for generated and translated files, one for the ledger itself, and one naming each entry's rebuilt commits.
- Then the merges with fork main, and the fixes that make fork main's newer features fit v0.8.23.
- The content was checked at the tip. The commits in between are slices for reading history and finding what owns a line; they are not built or tested one by one.

## What changed in shape, to conflict less

The fork's members of `window.infinitary` moved out of upstream's two busiest window files:

- `src/preload/fork_api.ts` holds their code; `src/preload/api.ts` keeps one `...fork.<namespace>` line per namespace.
- `src/shared/fork_windowApi.ts` holds their types; `src/shared/windowApi.ts` intersects each namespace with its part.

A new fork member goes into those two files. By entry:

- axi-connector.md: `pauseConnector`, `removeConnector`, `setConnectorAllowed`
- axi-window-run.md: `answerRun`, `onRunAsked`
- builds-named-by-time.md: `buildContents`
- card-button-words.md: `getCardButtonWords`, `onCardButtonWords`, `reportTalonState`, `setCardButtonWords`
- card-snooze.md: `snooze`
- claude-setup-token-pool.md: `changeClaudeTokens`, `getClaudeTokens`, `mintClaudeToken`
- connector-answer-page.md: `connectorAnswerLink`
- connector-batch.md: `connectorBatch`, `setConnectorBatch`
- connector-screens.md: `onScreenShow`, `screenShown`
- connector-zoom.md: `connectorZoom`, `setConnectorZoom`
- crew-runs-infinitary-axi.md: `commandCrew`, `setCommandCrew`
- cursorless-cheatsheet.md: `getCursorlessCheatsheet`, `onCursorlessCheatsheet`, `setCursorlessCheatsheet`
- cursorless-hats.md: `getCursorlessEngine`, `getHats`, `onCursorlessEngine`, `onHats`, `setCursorlessEngine`, `setHats`
- daily-lock.md: `confirm`, `dailyLock`, `get`, `onChange`, `set`
- early-limit-reset.md: `getEarlyReset`, `setEarlyReset`
- fast-path-press.md: `fastPath`
- first-mate-log-page.md: `changeLogLinks`, `logLinks`
- interaction-trail.md: `begin`, `error`, `export`, `frameDone`, `frameStep`, `kept`, `pressing`, `settle`, `trail`
- line-enders.md: `getLineEnders`, `onLineEnders`, `setLineEnders`
- project-stages.md: `getProjectMap`, `setProjectMap`
- secrets-answer-by-dropped-file.md: `keepFile`, `openDrop`, `pathOf`, `removeCopy`, `saveTemplate`
- simple-work-only.md: `setSimpleOnly`
- talon-door.md: `getTypeAtCursor`, `setTypeAtCursor`
- tool-activity.md: `getToolActivity`, `setToolActivity`
- usage-now.md: `connectorUsage`, `setConnectorUsage`
- use-when-rules.md: `preferEnds`, `recommendationTool`, `setRecommendationTool`, `setUseWhen`, `toolOutcomes`, `useWhen`
- web-view.md: `reach`, `setKeyless`, `setReach`, `webView`
- your-words-act-like-clicks.md: `getWordsAct`, `setWordsAct`

Not restructured, and why:

- `src/core/services.ts`: the fork's lines are wiring spread through upstream's construction order, so one registration call would change what is built when.
- `src/core/dispatcher.ts`: the fork's handlers already sit in their own files; what is left is one import and one spread each.

## What behaves differently

- Snooze card is ⌥⌘Y (was ⌥⌘S): upstream uses ⌥⌘S to hide personal details.
- A failed save of the load holds now recovers by upstream's own code; the fork keeps only the reread of an unreadable holds file.
- Upstream's new change-setting card button can only be pressed by you, never by a connected program.
- A free-limit pause tells the first mate upstream's new wording about waiting or moving the task.
- Translated docs pages keep upstream's text in sections the fork edits; their re-read records were stamped without a new translation.

## Upstream already has

- Keeping `work run` and `run` out of macOS's low-swap pause: v0.8.22 does it in src/main/host/macPauseMark.ts. The fork's work-run-opts-out-of-low-swap-pause.md is kept, since it also covers the `work child` helpers.
- Saving the load holds again after a failed save (upstream issue 1536): load-line-recovers-from-failed-save.md is partly superseded.
- v0.8.23 adds five more: the bundled git 2.56.1 with configured hooks (dugite-git-2-56.md, `fa34d1583`), the task browser's local dials (browser-loopback-relay.md, `3d96fe63e`), a crew port's stop that ends only the listener (crew-port-stop-listener-only.md), a crewmate's replies drawn with bold, code and lists (crewmate-reply-formatting.md, `551211652`), and cards that fill the iPhone's screen while read, taken in place of the fork's receding bars on the captain's choice (phone-bars-recede.md, partly superseded, `a8a9b8e1c`).
- v0.8.23's held Done on an answer beside another open card replaces the Got it guard fork main's morning note digest added (morning-note-digest.md).

## Worth offering upstream

Small fixes that stand alone (chosen by reading titles; no upstream PR or issue was opened):
mac-own-stat-and-mktemp.md, unrunnable-claude-client.md, phone-close-during-upgrade.md, helpers-before-electron-is-ready.md, repository-config-writes-queued.md, moved-task-drops-old-publication.md, update-there-in-the-window-language.md.

## Existing tests that were changed

Each follows a change of upstream's or a fork feature now sitting on v0.8.23.

- The rebuild landed with one case skipped, on the captain's approval: "hears a turn that ended while this Mac was closed" in src/core/placed/placedSignIns.test.ts. Upstream v0.8.23 drops the result of a placed turn that ends while the home is closed, and the same steps fail on plain v0.8.23. The case runs again since the fork took upstream's 9bbbc9bb1 (upstream-catch-up-fixups.md).
- The morning digest's answer-note case in src/core/orchestrator/cardLeave.test.ts reads upstream's held Done instead of Got it.
- The language sweep's ledger (scripts/languageSites.json) drops Settings overflows no Linux run draws, and the fork's screens join it.

From the rebuild on v0.8.22, still so: the tool counts include the fork's two tools, the first mate is given upstream's compact form after a fold, the phone choosers skip comment-only edits, and the Snooze shortcut row expects ⌥⌘Y.

Two fixes to fork code came out of the v0.8.22 rebuild: scripts/saved-data-facts.mjs counts upstream's spread of new migrations, and the eval host reads the fork's project map.

## How fork main's lines were accounted for

- The result was compared three ways: with the rebuild on v0.8.22, with what fork main landed after that rebuild began, and with every line fork main adds to the upstream commit it carried (`205dcebba`).
- The third comparison is the one that finds a line the first rebuild step already lacked. Each line it reports missing was read against the result and is moved, reworded by upstream, superseded or restored. The phone string catalogs are generated and not kept in git, so their lines are not compared.
- It restored: the iPhone's read-aloud buttons, reading strip and turn-over while a card is read (upstream had split the file they sat in); the daily lock's hold on the window's phone layout; the reread of the card button words after a failed cards read; a local server preset's model list when its key field loses focus; a change's number without digit grouping in a client copy; the window Settings parity test's place among the whole-core tests; and the fork's tool counts on docs/axi-commands.md.
- src/core/core.settingsParity.windows.test.ts repeats five cases upstream's own src/core/core.settingsParity.test.ts holds, from when the fork split that file; it is kept, since deleting a test needs the owner's yes.

## Not done by this rebuild

- The merge helper (merge-helper.mjs) did not make the rebuild; its `check` read the result, and every loss it reports was read and recorded as moved, reflowed, superseded or restored. It runs as before for the next take, which starts from v0.8.23.
- scripts/phone-work.json keeps upstream's recorded work for the iPhone's cards-media part (1,643 screen reads); the fork's read-aloud step adds to it, as fork main's 1,869 did, and the new amount has to be taken from a full phone gate's part-work.json. Until then the gate names the growth in a warning line and fails nothing.
- Android journeys were not run: the fork builds and checks the iPhone only.
- On the Mac used, src/core/secrets/settings.cannotConfirm.test.ts's changed-program case fails on plain v0.8.23 too; it passes on Linux.
