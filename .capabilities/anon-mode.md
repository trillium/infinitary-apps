# Anon mode draws account names, addresses and people's names as stand-ins

- Status: kept (compared with upstream release v0.8.20 205dcebba)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none
- Present in the tree: `src/shared/fork_anonMask.ts` `src/renderer/src/fork_anon/` `src/shared/plugins/fork_frameAnonScript.ts` `docs/fork_anon-mode.md` `src/shared/contract-changes/anon-mode.md` `tests/e2e/fork_anonOff.ts` `tests/e2e/fork_settingOff.ts` `tests/e2e/fork_anon-mode.spec.ts` `tests/browser/fork_card-overlay-anon.test.tsx`

## What

Settings → Appearance has an Anon mode switch, on by default as the fork ships each feature. While it is on, the window, every card, every panel and the card overlay draw account names, sign-in addresses and people's names as stand-ins: a Claude account by the "Account N" name the panels already give it, every other account by the next number, an address no account has as `•••@•••`, and a project host's login, a commit's name, an integration's account, a computer's user and a home folder's user as `•••`. The window masks its own text nodes and attributes in place with a mutation observer (`startWindowAnon`); a card's or panel's page hands its texts to the window through the bridge's `anon-text` and `anon-mark` messages and never receives the names (`FRAME_ANON_SCRIPT`, `FrameAnon`). What a person types stays as written, and the bridge's Copy copies a block's real words; a hat's take, bring and copy, visual mode's `y` and a ⌘C selection read the drawn text and take the stand-ins. It is part of the look (`anonMode`, the `anon-mode` row, written only while off), turned from its switch, the `anon.toggle` command or the first mate's `anon-mode` line; a journey's launch and each browser test's home save it off (`seedAnonOff`, `SettingsStore.setAnonMode`).

## Why

The captain asked for an anon mode that hides account names and email addresses in the panels and the window, so a screenshot can be shared without them.

## Where it lives

src/shared/fork_anonMask.ts, src/renderer/src/fork_anon/ (anonNames, anonState, useAnonMode, anonWindow, frameAnon, anonWaiting), src/renderer/src/settings/fork_AnonModeRow.tsx, src/shared/plugins/fork_frameAnonScript.ts with its hooks in frameScript.ts, frameCopyScript.ts and bridge.ts, src/renderer/src/plugins/frames/frameController.ts and FrameMount.tsx (`onAnonWaiting`), src/renderer/src/app/App.tsx and src/renderer/src/overlay/OverlayRoot.tsx (`useAnonMode`), src/renderer/src/app/appearance.ts and src/renderer/src/settings/AppearanceTab.tsx (`anonMode`), src/shared/preferences.ts, src/shared/settingValues.ts, src/core/storage/settingsStore.ts, src/core/connection/cardCompatibility.ts and viewHello.ts (`ANON_MODE`), src/shared/fork_anonActions.ts and appearanceActions.ts, src/shared/fork_anonCommands.ts and keyboardCommands.ts, src/renderer/src/app/shellCommands.ts and commandRefusals.ts, src/shared/panelSettings.ts, panelChanges.ts, panelChangePlace.ts and personal/contracts.ts, docs/fork_anon-mode.md, docs/saved-data-compatibility.md ("Anon mode"), tests/e2e/fork_anonOff.ts and the shared seed tests/e2e/fork_settingOff.ts with their calls in launch.ts and commandRun.ts, tests/helpers/browserFreshHome.ts, and the tests fork_anonMask.test.ts, anonNames.test.ts, settingsStore.test.ts, core.settingsParity.forkSwitches.test.ts, tests/fork_e2e-anon-off.test.ts, tests/browser/fork_anon-mode.test.ts, tests/browser/fork_card-overlay-anon.test.tsx with its home tests/helpers/browserHomes/fork_card-overlay-anon.ts, and tests/e2e/fork_anon-mode.spec.ts

## Checked against upstream

Upstream release v0.8.20 writes a Claude sign-in email as "Account N" only in what it hands a panel or a published view (`panelNamer`, `panelSignInNames`); the window, the cards and Settings draw names as written, and no setting hides them.

## For the merge

Keep. If upstream changes the frame bridge, keep `${FRAME_ANON_SCRIPT}` in `FRAME_BRIDGE_SCRIPT`, its two message cases and `anonPlainText` in Copy, and re-pin `FRAME_BRIDGE_SHA256`; if it renames `panelSignInNames` or the "Account N" words, `anonRules` follows them.
