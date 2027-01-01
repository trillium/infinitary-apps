# Secrets says which state its storage is in and what repairs it

- Status: kept (compared with upstream main 260ee2de9 and release v0.8.18 3941e74d6)
- Commits: `de7d2f453` `f652f7d94` `25b3ef1c5` `758436bc6`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/secrets/storageState.ts` `src/core/secrets/commandWords.ts` `src/core/secrets/fork_unlockHere.ts` `src/core/call/fork_callPlace.ts`

## What

A crewmate's Secrets `list` answers a typed storage state beside the list (`open`, `locked`, `key-unreadable` or `opening`; `SecretsStorageState`), with words naming the repair Settings, Secrets offers (`SECRETS_STORAGE_WORDS`) whenever the state is not `open`. `check` and `inject` answer the same state beside `unavailable` when storage is the cause, and `show` answers it in place of a bare `unavailable`. A bring on a locked store raises its card with Unlock; a bring or an ask on a store whose key cannot be read answers the repair, and the ask's card offers Check again and no Save. A command still waiting on the store's opening after 20 seconds (`STORAGE_OPENING_MS`) answers `opening` and begins nothing, and an app service's use, keep or forget, such as the read of a sign-in where projects live, answers as on a store that cannot open then (`ownerWithin`). A bring card's Unlock pressed in a window on another computer or on a phone, on the captain's words typed there, by the command or a connected program, or on a web view page the home's core answers directly, runs no prompt on the home and says only the home's screen opens its store (`unlockRefusedHere`). A call's voice does the same from a paired computer's window: it leaves a Secrets decision button to the first mate's computer (`paired` on the call's listener, `src/core/call/fork_callPlace.ts`) and says so, as a phone call does. A task on a computer that runs work reads the home's state and repair words through the optional `storage` and `storageHelp` of the `inf:work:secrets` answer (contract change `secrets-storage-state`); a home from before it sends neither, and its list then claims no state.

## Why

A locked or unreadable store listed nothing, which read as nothing kept, and a command waiting on the store's opening ran out its minute with no answer. Later, an Unlock pressed on a bring card away from the home left the Keychain's dialog waiting on the home's screen; Secrets never finished opening, and every GitHub read, git push through the app and crew change tool waited on it for two hours.

## Where it lives

src/core/secrets (storageState, commandWords, bring, askToKeep, settings, asks, requests, wiring), src/core/axi/channel.ts and secretsCommands.ts, src/core/helper (toolCallbacks, secretUses, sessionHost), src/core/orchestrator/crewToolHooks.ts, src/core/placed/placedCallbacks.ts, src/shared/secrets.ts and workSecrets.ts, src/shared/contract-changes/secrets-storage-state.md, docs/secrets.md, and the tests storageState.test.ts, secretsStorageList.test.ts, secretsCommandStorage.test.ts, fork_unlockElsewhere.test.ts, fork_appServicesOpening.test.ts, tests/e2e/fork_secrets-unlock-elsewhere.spec.ts, src/core/call/fork_callPlace.ts, fork_callPlace.test.ts and tests/e2e/fork_secrets-voice-unlock-elsewhere.spec.ts, with small hooks in upstream's calls.ts (the listener's `paired` flag), voiceCardActs.ts (the `fromPairedWindow` parameter) and dispatcher.ts (setting `paired` from the request's actor)

## Checked against upstream

Upstream main 260ee2de9 and v0.8.18 have no `storageState.ts`, `key-unreadable` or `secrets-storage-state`; their credential adapters answer `locked` inside the store, but a crewmate's list carries no state. Upstream's commits since the recorded sync point in the same files are 9e9bfe8b4 (bring kept keys and keep receipts on a computer that runs work: bring.ts, secretUses.ts, workSecrets.ts), 7426362de and 60bfb9487 (settings.ts and secrets.ts), d4ad4f403 and ad93d9a04 (secrets.ts), and aaed26178, 1cc6bc21b and a85508599 (channel.ts); none answers a storage state. Upstream main 96c639ed2 still has no bring card Unlock and no opening bound: `SecretAppServices.use` awaits `ready()` with none, and its ask card's Unlock runs the store's prompt with no check of which window pressed it. Upstream v0.8.24's unanswered-storage state (`silent()`) partly overlaps the fork's `storageState` and `withinOpening`; both are kept.

## For the merge

Keep. Through a conflict in bring.ts, secretUses.ts or workSecrets.ts with 9e9bfe8b4, keep upstream's kept-key bring on a computer that runs work and add the optional `storage` and `storageHelp` to its answer beside it.

Upstream v0.8.24 ends a pre-check just before its command is stopped, and its read leaves a stalled store's line then. The storage reading beside the answer takes a turn in the same line, so `storageBefore` in src/core/axi/channel.ts gives it up at the same moment and the answer goes out without a state. Every `storage()` channel.ts reads goes through it.

Upstream v0.8.25's ask card says why a store stays locked after Unlock (`still-locked`, `still-no-recovery`; `SecretsUnlock`). The fork's own `stillLocked` line went for it; the fork's unreadable and recovery states stay beside it in askToKeep.ts.

`withinOpening`, `ownerWithin` and `storageNow` in src/core/secrets/storageState.ts hold the opening wait and the storage read, `unlockRefusedHere` in src/core/secrets/fork_unlockHere.ts holds the bring card's check of where Unlock was pressed, with one call each in settings.ts and bring.ts, and the unreadable warning's words are in src/shared/secretAskUnreadable.ts: upstream's size check (`node scripts/file-sizes.ts --headroom`) refuses a change that grows a code file past 1,800 lines, and src/core/secrets/settings.ts and src/shared/secrets.ts reached it after the merge of upstream's v0.8.20. The two upstream files keep a call to each.

Through a conflict in src/core/call/calls.ts, voiceCardActs.ts or src/core/dispatcher.ts, keep the listener's `paired` flag, the `fromPairedWindow` parameter through `voiceHoldOf`, `voiceCardAct` and its callers, and the dispatcher's `pairedWindowCall` call beside upstream's changes there.
