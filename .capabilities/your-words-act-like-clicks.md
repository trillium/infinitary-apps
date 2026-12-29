# The captain's typed words run the Settings acts their click runs

- Status: kept (compared with upstream release v0.8.20 205dcebba, upstream main a5f3b9c006 and release v0.8.19 ac237236f, which have no words tier in the action catalog)
- Commits: `e8d718ea1` `cd9deab33` `38c07fc96` `f72b0693e`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

`app_change` takes `from`: the captain's turn, a card's id, `crewmate-tab`, or `standing` with a task. The host checks the citation with the rule `heardDirection` uses and reads the cited message's `through` mark: a window, a paired view or the phone and the `command` door pass; `connector:<name>` passes only for a service that holds every consent kind the act's click needs (`app`, `danger` for a destructive or permanent act, and the act's own kind such as `integration` or `install`). A passing citation runs the lines the catalog marks `hands` and `yours` that are the captain's to run. Without one, a `hands` line still offers its card and a `yours` line refuses naming `from`. A card's close, a merge, plugin consent and recovery stay the captain's click. Words spoken on a call (upstream's live voice) are a transcript, so citing that turn runs nothing and says to offer the card.

On the `direction` line, `app_change`'s own `from` and `task` are the direction's citation as `value.from` and `value.task` are (`fork_directionCitation.ts`): a direction cited beside its value is heard there or refused with nothing saved, and a citation in both places that disagrees is refused naming `value.from`.

A sign-in, key or joining link never goes through the first mate: its card's own arrival opens in the window, the provider's page or the exact field, and so does any hands line with no change of its own. An act marked destructive or permanent first returns host-written readback words and an id; it runs only on a later call that cites a typed message newer than the readback.

Each such act is one operation and one Activity line marked "On your words", keeping the words, the ask id, the screen, the values that changed and the reverse value; `undo` restores the value the act replaced. A page or window an arrival opened counts for the captain's message as an applied `app_change` does, and the answer retry upstream serves names what took effect instead of saying nothing did. Settings > General has a switch, Your words act like your clicks, on by default; words turn it on or off, and a program's words never widen its own ticks or turn it on.

## Why

The captain uses voice and finds a screen of controls hard to work: what they say in the panel should carry the authority their click has.

## Where it lives

src/shared/wordsAuthority.ts, src/shared/handoverPlaces.ts (the offers of the sign-in, key and address lines), src/core/windowRunChannels.ts (`openWindowOn`), src/shared/channels/ownWindow.ts, src/core/orchestrator/arriveOnWords.ts (the arrival on words), src/core/logLinks/openLog.ts (`open-log`, whose arrival is a browser page), src/shared/actions.ts (`ActionActor.words`, the `words-act-like-clicks` line, `ActionLine.reverse`), src/core/orchestrator/captainOverrides.ts (`citedWordsForAct`, `typedWordsFor`), src/core/orchestrator/firstmateTools.ts, src/core/orchestrator/firstmateTurn.ts, src/core/pi/appTools.ts, src/core/pi/fork_directionCitation.ts (a direction's citation beside its value), src/core/dispatcher/actionTrail.ts, src/core/dispatcher/catalogDispatch.ts, src/core/connector (`holds`), src/core/storage/settingsStore.ts, src/renderer/src/settings/GeneralTab.tsx, src/renderer/src/settings/DecisionsGroup.tsx, src/renderer/src/settings/IntegrationsTab.tsx, src/renderer/src/accounts/ConnectChips.tsx (the key and address boxes an arrival opens), src/shared/contract-changes/words-act-switch.md, primitives/app-actions.md ("Your words"), docs/orchestrator-contract.md, docs/devices.md, docs/connector.md

It edits files shared with upstream: src/shared/holds.ts (`HoldOverride.origin`), src/shared/actions.ts, src/core/pi/appTools.ts, src/core/dispatcher/catalogDispatch.ts, src/core/dispatcher/actionTrail.ts, src/core/dispatcher.ts, src/preload/api.ts, src/renderer/src/settings/GeneralTab.tsx, src/renderer/src/settings/DecisionsGroup.tsx, src/renderer/src/settings/IntegrationsTab.tsx, src/renderer/src/accounts/ConnectChips.tsx, and for the answer retry src/core/orchestrator/captainWakes.ts (`ANSWER_MISSING_OPENING`, `renderAnswerMissing`), src/core/orchestrator/answerDelivery.ts (`toolsThatTookEffect`), src/core/orchestrator/answerDeliveryCheck.ts, src/core/orchestrator/firstmateAgent.ts and src/core/orchestrator/firstmateTools.ts (`appActionRecorded` on the tool host).

## Checked against upstream

Upstream main a5f3b9c006 and release v0.8.19 have tiers `asked`, `own-words`, `hands`, `yours` and `judgment` and no citation of a captain message by a crewmate or first mate for a `hands` or `yours` line.

## For the merge

Keep. Upstream reads who asked at each action (`authority()` on the first mate's tools) rather than once for the turn; `citedWordsForAct` takes that reading, and only what the citation itself needs (`throughs`, `askId`, `place`, `servedPlace`, `seq`) stays on the turn. In `actionRefusal` keep upstream's tiers and the fork's `actor.words` branch; a line upstream adds as `hands` or `yours` takes words with no further edit unless it is a credential, link or key (add it to `WORDS_ARRIVAL_ONLY`) or a consent only the click gives (`WORDS_STAY_YOURS`).

Upstream's v0.8.20 marks a reply spoken on a call `voice` (`MarkedThrough`). `typedWordsFor` in captainOverrides.ts refuses a cited card reply so marked (`WORDS_WHY.spokenReply`), and `originOfCited` gives it no origin, so words heard on a call run nothing a click runs, under a card as in a call's own turn.

Upstream's v0.8.23 check `node scripts/timeline-readers.ts` wants each key a reader takes from a timeline on a kept list. Keep `through: "steered"` (read off the Crewmate tab's `steered` line by `typedWordsFor` and `originOfCited`) and `onWords: "status"` (read off an operation's `status` line by `latestWordsAct`) in its `LASTING_KEYS`: neither kind folds.

The General row `words-act-like-clicks` has its place in `src/shared/settingsPlaces.ts`, which upstream's tests/settings-place-coverage.test.ts asks of every Settings row.
