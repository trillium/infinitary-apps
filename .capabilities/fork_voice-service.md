# Live calls go to the person's own voice service

- Status: kept (compared with upstream release v0.8.23 6808758448)
- Commits: `e0600bb43` `47817a5e6`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `src/core/call/fork_voiceService.ts` `src/core/call/fork_liveVoiceModels.ts` `src/shared/fork_voiceService.ts` `src/renderer/src/call/fork_callMicrophone.ts` `src/renderer/src/settings/fork_VoiceServiceRow.tsx` `docs/fork_voice-service.md` `tests/e2e/fork_voice-service-call.spec.ts` `tests/e2e/fork_voice-service-live.check.spec.ts` `tests/e2e/fork_voiceServiceStandIn.ts` `tests/e2e/scenarios/fork_spokenAnswer.ts`

## What

A setting sends the home's live calls to a WebSocket address of the person's own, in place of a live voice model. The app passes sound both ways, shows the words the service heard and said, turns the service's requests into the call's own first mate requests and returns their answers. The service can ask for the window's microphone without its echo, noise and loudness filters, and a choice in Settings overrides it.

## Why

The captain has a voice service with their own commands, clicks and drafts, and asked for a connector that "just goes to my service and follows my service's rules", so that those rules are not copied into the app.

## Where it lives

The files above, src/core/dispatcher/fork_handlers.ts (the two channels' handlers), src/shared/fork_windowApi.ts and src/preload/fork_api.ts (`voiceService`), src/shared/i18n/messages/en/fork.json, src/shared/fork_settingsPlaces.ts, src/shared/contract-changes/voice-service.md, src/core/call/fork_voiceService.test.ts. A journey holds a whole call in the window against a stand-in service, and a check on request holds one against a service that is really running (docs/fork_voice-service.md, "The journey" and "The check against a running service"); tests/e2e/fork_desktop-suites.ts names both in the serial lane

## Checked against upstream

Upstream's calls open only voice models it lists (`LiveVoiceModels`), at its own addresses or a stand-in's in development, and its window always filters a call's microphone.

## For the merge

Keep. Upstream files take only the lines that plug it in: homeCalls.ts builds `ForkLiveVoiceModels`, a subclass that overrides `open` and `view`; calls.ts passes upstream's `closedEnd` through `callEndOf`, which refines it; dispatcher.ts spreads `forkHandlers`; channels/call.ts spreads `voiceServiceChannels`; callAudio.ts passes its constraints through `callMicrophone`; LiveVoiceGroup.tsx draws `ForkVoiceServiceRow`; uiActions.ts lists the changing channel, actionCoverage.ts spreads `FORK_ACTION_EXCEPTIONS`, ipc.test.ts spreads the lists in `fork_ipcTestLists.ts`, and wordsSettingsActions.test.ts names the channel. settingsPlaces.ts spreads `FORK_SETTINGS_PLACES`, which holds the two rows' places beside the fork's other subscriptions rows, and phase0-guardrails.spec.ts names `voiceService` among the window's methods.
