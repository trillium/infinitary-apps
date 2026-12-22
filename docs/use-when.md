# Use when

Every connected account, on this Mac and on each computer that runs work, keeps a saved Use when rule: when it may serve.
The one account pick reads it right after Use on (`AccountSelector.ruleVerdict`, called from `candidatesFor`, `offers`, `servesNow`, `servesRules`, `resumeKeeps`), so every start, review, reopen, run-out move (`runOutTarget`) and switch-card offer (`roomElsewhere`) reads it on every computer alike.
The pure rule is `src/shared/accountUseWhen.ts` (`evaluateUseWhen`); the facts it reads are gathered by the pick.

## The rule

An account is By the rules (`use: "rules"`, the default: with no condition it always serves) or Only when I say (`use: "say"`).
The conditions of a By the rules account must all hold:

- **Hours**: from an hour to an hour on every day, weekdays or weekends, in the first mate's computer's time.
  A stretch past midnight belongs to the day it starts, so weekday nights 10 PM to 6 AM include Saturday's small hours and leave out Monday's.
  Equal start and end hours run 24 hours from that hour.
- **Keep**: more than N% of the account's longest window left (`longestWindowLeft`).
- **Stretch**: at most N points of that window used per stretch of the rule's hours, or per day when it has none, counted from the stretch's first reading.
  The first reading of a stretch is kept at the home (`stretchBaselines`); a window that resets inside a stretch starts the count again.
- **Agents at once**: at most N agents working on the account on every computer, counted from the task record (`UseWhenSource.agentsOn`): an active task bound to the account's key that is not waiting on the captain, this Mac's by its record's account and a computer's by the account that computer reports for it (`CrewMachines.accountOf`), since a Switch or a move leaves the record's own blank.
  A task keeps its slot from its start until it finishes or waits on the captain, idle between turns included, and a pick or reopen for a task never counts that task itself.
- **Nobody here**: nobody at the captain's computers for M minutes (`SomeoneHere.any` and `lastHereAt`).
- **Who**: only crew work, or only the first mate.
- **My tool**: only while the Recommendation tool names the account (`{ k: "tool" }`; "Asking my tool").

A share condition (Keep, Stretch) skips an account with no reading and the record says so.
Work is crew work whenever a task or a crew model is named, and every check made for a pool or a wait is crew work; only a pick for neither (a decision model's) is the first mate's.
The first mate's own account stays the captain's pick: no rule skips it for the first mate's work, and its seat is not counted among the agents.
A sibling move reads the rules (`Flagship.sibling`): a sibling the rules skip for the first mate is not moved to.

## Prefer for crew work

Prefer (`account-prefer`) gains an end: `hour` or `switched` (until switched back, the default).
While it holds, its account serves crew work outside its own Use when rules, but never past pause, spent allowance, a withhold, Use on or its agent cap.
An Only when I say account serves only while it holds.
The end is kept at the home by account key (`account-prefer-ends`).
Clearing the preference drops the ends of that provider's accounts there.
The first mate's `account-use-when` writes an Activity line that names the account by its label, and a computer's account with where that computer is.
An ended Prefer is no longer preferred (`AccountSelector.livePrefer`), and a tick (`endPreferences`) unpins it so the star and the first mate's read stop showing it.
It forgets the end only once the pin is known gone, so a computer that has not reported yet is tried again next tick, and one computer failing never holds back another's.
A one-active provider's pin is its active account, not a Prefer, and never ends.

## Asking my tool

Settings, Intelligence, Subscriptions holds one Recommendation tool: none, an address or a command (`SettingsStore.recommendationTool`, saved by `inf:accounts:recommendation-tool`, shape `src/shared/recommendationTool.ts`).
Before a pick for any provider that spreads work across accounts, even one with a single account, but not a provider with one active account (`AccountSelector.pickForSpawn`, which every start, review, reopen and run-out move reaches), the home asks it (`RecommendationTool.ask`, `src/core/routing/recommendationTool.ts`).
The request is `{ provider, accounts: [{ label, key }], work: "crew" | "firstmate" }`: the accounts every other rule, Use on, a pause and a spent hold allow, and never a credential.
The tool answers a JSON list of account labels or keys, best first, within 2 seconds.
An address gets the request as a POST body and answers in the response body; a redirect is not followed.
A command runs as the person from the path saved, with no shell and no arguments, reads the request on its standard input and answers on its standard output; its environment is `hostEnv()`.
It runs through `runBoundedCommand` (`src/core/jobs/boundedCommand.ts`), which stops the program's whole process group at 2 seconds, so a script whose child keeps running still ends the ask.
On Windows the path must be a program (an .exe file), since a .cmd or .bat file cannot start with no shell.
An answer over 64 KiB, an error status or exit, and anything that is not a list of strings count as failed, an empty answer as silent and a missed 2 seconds as slow; a plain http address with its switch off, or a relative path, is never called (`refused`).
Infinitary asks at most once per provider every 30 seconds: a pick inside them reads the last answer, whatever it was, and every computer's pick reads the same one.
A change to the setting forgets the answers kept for the old one.

The first allowed account in the list wins over the usual ranking (`selectAccount`'s `recommended`), after Prefer for crew work, which still wins, and after every rule, Use on, pause and spent hold, which still apply; the first mate's reserved account stays last.
With a silent, slow or failing tool, or a list naming no allowed account, the usual ranking decides and the pick's reasons say so (`my tool gave no usable answer (slow); the usual ranking decides`).
The condition Only when my tool recommends it allows an account only while a fresh answer names it.
A pick asks first, so with no tool, or a tool that gave no answer, it skips the account, saying `no tool is set` or `it gave no answer`, and a preference passes it as it passes the other conditions.
The router asks the tool before it reads a start, reopen, move or review (`Router.prepare`, `AccountSelector.askConditioned`) for each provider with a conditioned account, as crew work for the task's project (a review asks for its builder's), so the gate and the pick read one answer.
A computer that runs work's pool is built after the same ask for the task being started (`PlacedAccounts.served`, and Automatic placement's pool for the task it compares, `AutomaticPlacement.withPool`), so the pool and the pick there read it too.
Past that, every other read (serving, a hold, a running turn) passes the condition while the tool has no answer under 30 seconds old, and always passes it for a provider with one active account, which is never asked.
A row's tag and Why this account read the last answer however old (`AccountSelector.ruleStates`), and Why this account adds the tool's outcome for the account's provider (`toolOutcomes` in `inf:accounts:use-when:read`).
The setting reads in Settings as the Recommendation tool row (`RecommendationToolRow.tsx`): a select of None, An address or A command, the field, the Allow a plain http address switch, the line saying why a saved value is not used, and Save; Enter in a field saves, and every control is native, so each works from the keyboard.
Only the home's own picks ask: a computer that runs work picks through the home's selectors, and the helper's own pick (`src/core/helper/conversations.ts`) reads no Use when rule either.

## The Fable account

With two Claude logins or more, one login serves Fable and the others serve every other Claude model, and each week Fable moves to the next login, so Fable work and builds on other models draw on separate allowances.
The setting is kept at the home in the settings row `fable-account` (`SettingsStore.fableAccount`, shape and pure rule `src/shared/fableAccount.ts`): `on`, true by default, the `login` that holds Fable and `since`, when it took Fable.
The logins are every Claude account that is on, on this Mac and on each computer that runs work, by the login it is signed in as (`loginKey`: its identity, else its setup token's login, else its label, lowercased), so one login signed in on two computers counts once.
The rule holds while it is on, two logins or more are signed in and the saved login is among them (`fableHolder`); otherwise every account serves every model it lists.

While it holds, a pick for a Fable model (a model whose id has the word `fable`, `isFableModel`) takes only the accounts signed in as the holder, and a pick for any other Claude model takes only the others (`fableAllows`).
Once the holder's own Fable allowance is spent, a Fable-scoped window at 0% with its reset still ahead or a standing model hold on a Fable model (`fableSpentOn` in `src/core/routing/fableAccount.ts`), the holder serves the other models too.
Fable itself stays on the holder while it is spent, so a Fable task waits for the holder's reset rather than spending another login's Fable allowance.
The first mate's own work, a pick that names no model (a decision model's pick) and every other provider are never narrowed.
A switch card offers each waiting task only an account the rule lets serve the model its newest routing named (`AccountSelector.roomElsewhere` with the task), so its click never moves work a turn would let go again.

The pick reads it beside Use on (`AccountSelector.fableAllows`): `candidatesFor` leaves out the accounts it keeps off the model before it reads which accounts list the model, as `servesRules`, `fableHolds` and `ruleHold` do, so an account with no model list yet stands in only when no account the rule allows lists the model and no stand-in crosses it; `servesRules` counts it as a rule, so a model no allowed account serves is passed over as `ruledOut` and the task waits ("When nothing is allowed"); `ruleHold` and `ruleWaitUntil` say that wait without a clock; and the run-out fallback ranks a spent holder by its own reading (`crewAccount`).
On a computer that runs work the pool's levels leave such a model out the same way (`PoolChoice.servesModel`, `computerPool` and `actualComputerPool`).
A task the rule alone holds, every account it keeps off the model serving it by its own rules, waits with the Fable account's own words rather than the Use when wait (`placeFableAccountWait`: `AccountSelector.fableHolds` on this Mac, `RoutingPool.fableRuled` on a computer, and `ruleHold`'s `fable` for a conversation that let go).
A running conversation whose account the rule stops allowing lets go at its next turn (`fableAllowsTask`, read by `selectorsAttachment.rulesAllowTask`).
`AccountSelector.servingState` includes each account's login, whether its Fable allowance is spent and the holder, so a waiting task tries again once Fable moves or the holder's allowance resets.

A clock step once a minute keeps it (`createFableAccount` and `registerFableSwap`, `src/core/routing/fableAccount.ts`; `fableTick`).
With no saved login it gives Fable to the login with the most Fable allowance left, an unread one counting least and a tie going to the first login in sorted order, and saves `since` as now.
Once a whole week has passed since `since`, it moves Fable to the next login in sorted order and moves `since` forward by whole weeks, so the swap keeps its weekday and hour.
A saved login that no computer reports now, such as one on a computer that has not reported since a restart, keeps its week while the rule does not hold, and the step chooses again at the week's end.
The step's first choice and each weekly move to another login write a feed line naming the login that now serves Fable (`feedFableChosen`, `feedFableSwapped`); whole weeks that bring Fable back to the login that held it move `since` with no line, and a change from Settings or the first mate writes none, since it answers the one who made it.
The step also works out the holder, which every pick reads, and keeps it until the next step or change, so a sign-in or sign-out reaches the rule within a minute.

`inf:accounts:fable` takes one change: `{ on }`, `{ login }`, which gives Fable to that login now and starts its week again, or `{ swap: true }`, which moves Fable to the next login now and starts its week again; a login no Claude account is signed in as is refused with the logins there are.
`inf:accounts:fable:read` answers whether it is on, the holder, when Fable moves next and the logins; the first mate reaches both as the asked action `fable-account`.
Settings, Intelligence, Subscriptions draws it as the Fable account row (`FableAccountRow.tsx`): a switch, a line naming the login that serves Fable and when Fable moves next, a Serves Fable select of the logins and Swap now; every control is native, so each works from the keyboard.
The phone shows nothing of it.

## What a pick records

Each pick records which rule skipped each account: a `skipped <label>: its Use when rule (<condition>)` reason and the status `skipped: use when (<condition>)` on the account's candidate fact.

## When nothing is allowed

With no allowed account a provider offers no model, as with Use on (`offers`, `servesRules`).
Routing says why separately: `RouteResult.useWhenOnly`, with `useWhenUntil` when a clock alone decides it (an hours, nobody-here, stretch or share-left condition whose window's reset is read, `ruleWaitUntil`).
Only a model routing could take counts: one pinned in Settings, or one placed at the task's level or a level it falls back to (`fallbackRank`).
So a rule that holds every such model makes the task wait even while a key serves models on no level, or only on a level the task never falls back to, and a held model on no such level never does.
A computer that runs work already leaves the models a limit keeps out of its pool's levels, so each of those counts there; a model it serves is judged by its level as on this Mac, held by its own rule or not.
An Automatic start compares every computer the same way: its pool on each computer that runs work is built for the task (`AutomaticPlacement.withPool`), and when a limit alone keeps the task from every computer that could otherwise take it, it says this wait too, with the soonest moment any such computer's rules allow it (`limitHold`; `docs/helper.md`, "Automatic starts").
The task waits and says until when (`placementUseWhenWait`: a time of day today, a time of day and a day count up to a week away, else "a later day"); a condition no clock decides, such as a full agent cap, says it starts once an account is allowed.
The wait ends when what a pick reads changes, which includes each account's verdict (`AccountSelector.servingState`), so it starts then with no first mate turn.
When Use on also keeps models out, the Use on wait is the one said.

## A task already running

A running task whose account stops being allowed follows the captain's moving answer: it moves at its next turn, as it does when Use on stops allowing it.

## Where it is kept and set

The rules are kept at the home by account key (`accountKeyOn`: the account's id here, `<id>@<deviceId>` for a computer's) in the settings (`SettingsStore.accountUseWhen`), so a computer keeps nothing of them.
`inf:accounts:use-when` saves one and `inf:accounts:use-when:read` reads them all; the first mate sets one with the asked action `account-use-when`, and `account-prefer` carries the end.

## In Settings

Settings, Intelligence, Subscriptions draws a Use when line under every account row, on this Mac and on each computer that runs work (`AccountRow`, `accounts/UseWhenPanel.tsx`, words in `accounts/useWhenWords.ts`).
The line says the rule in a few words and opens an editor under the row: By the rules below or Only when I say, an Add a condition list of the six kinds (a kind already present is disabled), a remove button on each condition, Done, Cancel and Escape.
Done saves through `inf:accounts:use-when`, with the computer's id for a computer's account; a By the rules rule with no condition saves as no rule.
The window reads `inf:accounts:use-when:read` into a store (`useUseWhen` only reads the store; the Subscriptions tab refreshes it with its own ten-second refresh, on each quota push and after each save), which returns the rules, the preference ends and `state`, one `UseWhenState` per account key from `AccountSelector.ruleStates`: the crew verdict's `by`, `until`, `used` and `noReading`, the agents working on the account now, and whether it is preferred.
The row's tag (`stateTag`) says what holds the account, none while its rules allow it; the row says `Agents working: N` while N is above zero.
The row menu's Prefer for crew work holds until switched back and, beside it, a for an hour item ends in an hour (`inf:accounts:pin`'s `preferFor`), a preferred row says its end and offers Switch back to the rules, and Why this account opens a line naming the rule that skipped the account (`whyWords`).
Every control is a native button, select or field, so each works from the keyboard.
The phone reads the rule only: `AccountView.useWhen`, laid on by the home for its own accounts and by `DeviceSignIns.view` for a computer's, becomes a `Use when: …` mark on the row in the Intelligence page (`phonePages.ts`), as Use on is.

## On a model

A model keeps its own Use when rule too, saved at the home by offering key (`provider/id`) in the settings (`SettingsStore.modelUseWhen`, written by `inf:models:use-when`, which the first mate reaches as the asked action `model-use-when`, whose Activity line names the model and says it is used by its rule or always; read with each row of `inf:models:slots` as `useWhen` and `useWhenState`).
Its conditions are the account rules' hours and days, agents at once and nobody here (`MODEL_USE_WHEN_KINDS`, `src/shared/modelUseWhen.ts`); shares stay on accounts, and a model has no Only when I say and no preference.
`ModelRules.verdict` reads it through `evaluateUseWhen`, so a model and an account judge a condition alike.
Agents at once counts the active tasks whose record names the model, across all its accounts and every computer, with the same slot rule as an account's cap (a task waiting on the captain holds none; the task being placed never counts itself).

`Router.inputFor` reads it for every start, review and move, on this Mac's pool and on a computer's, beside Use on and an account's rules: a model whose rule does not hold is left out of the models routing may place and out of the levels' models, so the level steps as it does for a held model.
A model the task names (`override_model_id`) or a Settings pin names still runs whatever its rule says (`named` in `inputFor`).
Each model it leaves out is recorded in the routing reasons (`skipped <provider>/<id>: its Use when rule (<condition>)`) and, as typed facts, in the routing row's `selection.ruledOut` (`provider/id`, the condition, the moment it allows again), saved only for a compared choice (not a named or pinned model) and only over the models routing could take (`pickable`); the reasons prose still names every one.
The task record's Why this model draws them under "Passed over by its Use when rule" (`ModelChoice.ruledOut`, `modelSkippedWords`), in the reader's language; the model's panel in Settings names the rule on its own too.
A task that routed to a model stops keeping it once the model's hours or nobody-here condition stops holding: at its next turn or reopen it routes again, as a task whose model left every level does (`Router.modelRuleStops`, read by `ModelReroutes.mayRouteAgain`, `keepsModel` and `routeAgainIfLeft` at a reopen, and through `ModelReroutes.modelRuleStops` by `CrewTurns.turnInWords`, which lets a live conversation go at its next turn).
The agent cap never moves a running task, which keeps its slot, and a model the task names or Settings pins does not move it either.
When rules (an account's, a model's, or both) leave no model, the result says `useWhenOnly`, with `useWhenUntil` only when every cause names a moment (the later of an account's and a model's moment when one model is held by both, each read from the model's own rule; a full cap names none) and `useWhenCause` naming `models` or `both` when a model's own rule is part of it, so the wait says no model, or no account or model, instead of no account.
A task that names its model reads no moment from other models' rules; a review's preferred model held by a rule says so in `preferPassed`.
`Router.routingState` reads each model's verdict, so a waiting task tries again once a rule holds.

In Settings the model's panel (opened from its pill in Intelligence, Models) carries the same Use when line, tag, agents line, editor and Why this model as an account row; a model set to Try first says its rules are passed over (`settings/ModelUseWhen.tsx`, reusing `UseWhenEditor` with the model's three conditions and no choice of rule).
