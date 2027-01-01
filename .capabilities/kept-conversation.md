# A Claude crewmate keeps its conversation when an update changes its guidance

- Status: kept (compared with upstream release v0.8.24 4bba6f4b7)
- Commits: `ee9b50ad9` `81fa1ed93` `e08c6b6a9` `21f8df599`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream resumes a crewmate's Claude conversation across a build that changed its prompt or tools, or the fork's crew stops running on Claude
- Forwarded: no
- Present in the tree: `src/core/claude/fork_keptConversation.ts` `src/core/claude/fork_keptWords.ts` `src/core/claude/fork_keptSwitch.ts` `src/core/claude/fork_keptConversation.test.ts` `src/core/claude/fork_servedTools.ts` `src/core/storage/fork_keptRecord.ts` `src/core/storage/fork_updateKeepsCrew.ts` `src/core/orchestrator/fork_crewSettings.ts` `src/renderer/src/settings/fork_UpdateKeepsCrewRow.tsx` `src/shared/contract-changes/update-keeps-crew.md` `tests/e2e/fork_kept-conversation.spec.ts` `tests/e2e/scenarios/fork_keptConversation.ts`

## What

With "Update without stopping the crew" on (Settings, General; on by default), a crewmate's recorded Claude conversation that a newer build reopens resumes under its own session id, where upstream starts it over because the build's prompt, tool list or a tool's words changed.
Its next prompt carries one note: the two builds, where the new build's whole crewmate guidance is saved to read, and the tools whose words changed, went or came, read from the per-tool shas of the two contract stamps.
The app keeps answering every tool the conversation's client recorded: one that became a command in the crewmate's shell, or that a build renamed, runs what took its place and says so, and one removed answers with what to use instead.
A change a kept conversation cannot live with adds a row to `UNLIVABLE_CHANGES`, and conversations from before it start over as upstream's do.
Every other renewal stands: words or tools that moved under one build, a changed personal skill, a moved task, a folded context, a conversation recorded with no contract, and the first mate's seat.
A conversation on a computer that runs work still starts over, since only the home binds the switch.

## Why

The captain asked for updates that disturb no agent.
In the seven days to December 29 the home's record held 763 notes "It moved to a new conversation, because the app was updated" across 593 tasks, each a crewmate that began again from its task's record.

## Where it lives

src/core/claude/fork_keptConversation.ts (the decision, the saved guidance, the recorded tools), src/core/claude/fork_keptWords.ts (the note and the tools' answers), src/core/claude/fork_keptSwitch.ts (the switch as the session code reads it), src/core/claude/fork_servedTools.ts, src/core/storage/fork_keptRecord.ts (the sidecar line), src/core/storage/fork_updateKeepsCrew.ts and src/core/orchestrator/fork_crewSettings.ts (the switch and where the home binds it), src/core/fork_settingsHandlers.ts, src/shared/channels/fork_settings.ts, src/shared/fork_updateKeepsCrewActions.ts, src/renderer/src/settings/fork_UpdateKeepsCrewRow.tsx, docs/claude-client.md ("A conversation kept across an update")

## Checked against upstream

Upstream v0.8.24 starts such a conversation over at every build (`ClaudeSessionRecord.changedSinceStart`, `docs/claude-client.md`), and has no switch for it.
Since v0.8.24 no build serves a crewmate the app's tools as typed tools, and the setting that turned them on for a test is gone, so the journey writes an earlier build's `report` tool into the conversation's record and the client's own test opens its first session with the tools typed.

## For the merge

Keep four hooks in upstream's Claude files.
`claudeSessionRecord.ts`: the `keptAcrossUpdate` line in `changedSinceStart`, after the started contract is read and before anything is compared, and the `attachKept` method.
`claudeRollingSession.ts`: the `this.record.attachKept(...)` line in `attach`, after the options are built and before the query starts.
`claudeTaskTools.ts`: the `servedTools.set(...)` line in `claudeToolServer`.
`sessionRecordStore.ts`: `KeptRecord` in `SessionSidecarRecord`.
If upstream changes what a resumed client is served, or stamps more than the prompt and tools, read `keptAcrossUpdate` and `sameGuidance` against the new comparison.
The switch's rows sit in the fork's own files, spread into upstream's tables beside the saved-token-first rows.
`src/core/.architecture.json`: the reasons of the links `orchestrator` to `claude` and `claude` to `axi` each end with this use; keep those endings on upstream's wording.
