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

## What a pick records

Each pick records which rule skipped each account: a `skipped <label>: its Use when rule (<condition>)` reason and the status `skipped: use when (<condition>)` on the account's candidate fact.

## When nothing is allowed

With no allowed account a provider offers no model, as with Use on (`offers`, `servesRules`).
Routing says why separately: `RouteResult.useWhenOnly`, with `useWhenUntil` when a clock alone decides it (an hours, nobody-here, stretch or share-left condition whose window's reset is read, `ruleWaitUntil`).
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
