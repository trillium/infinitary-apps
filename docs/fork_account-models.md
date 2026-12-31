# Account model rules

In this fork the captain ties models to Claude accounts with two rules.

- **An account's models.**
  An account with a list runs only the models the list names.
- **A model's accounts.**
  A model kept to some accounts runs on no other account, on any computer.

Both are hard limits.
A preference, a named model, a task's own account, a move and an admin force (`docs/helper/fork_admin-force.md`) all obey them.
An account with no list runs every model it serves, and a model kept to no account runs anywhere.

The captain's first use: one account runs Fable and nothing else, and no other account runs Fable.
That is one rule of each kind, both naming the family `claude-fable-*`.

## What a rule names

A rule names an account by its key at the home (`accountKeyOn`): this computer's account by its id, an account on a computer that runs work by `id@deviceId`.
Each computer's sign-in of the same login is its own account, as it is for Use when, so a rule covers the row it names and no other.
A model kept to this computer's account alone therefore runs on no computer that runs work.

A rule names a model by its served key, `provider/id`.
An id may end in `*` to name a family, such as `anthropic-claude/claude-fable-*`, so the rule still holds when the provider serves the family's next generation.

The rules cover Claude accounts: a request naming another provider's account is refused.

## Where they are kept

The rules live at the home in two settings rows, `fork-account-models:rules` and `fork-account-models:on`.
`AccountModelLimits` (`src/core/routing/fork_accountModelLimits.ts`) is their one owner: it alone reads and writes the rows, and every reader asks it.
A computer that runs work keeps no rule; the home reads the rules over what that computer says.

The switch is on in every home until turned off.
Off, the saved rules stay and nothing reads them.

## How work obeys them

One rule on every computer picks the account a model runs on (`AccountSelector`).
In this fork every computer's selector is a `RuledAccountSelector` (`src/core/routing/fork_ruledAccountSelector.ts`), which reads the rules in that one place.

- An account lists only the models its rules let it run, so the code that already handles an account that does not list a model handles a rule the same way.
- A pick for a model passes over every account the rules keep from it, whatever asked for that account: a preference, a task's own account or an admin force.
- An account with no list, or an unread one, never stands in for a model the rules keep from it.
- A resume never keeps such an account: it binds an allowed one or waits.

The pools routing ranks are narrowed too, so a model no account may run is not chosen in the first place.
This computer's pool drops a model when every account that lists it is kept from it (`AccountModelLimits.pool`).
A task set to run on a computer that runs work routes among that computer's report as the rules leave it (`reportUnderRules`).

Upstream's files reach all of this through one line each, as `docs/testing/fork_pathway-check.md` asks.

What follows from that:

- **Routing and starts.**
  A model binds only an account that may run it.
  When a rule passes an account over, the pick's record says so: its list names other models, or the model is kept to another account.
- **A spent account.**
  When the only accounts that may run a model are spent, the model reads as spent.
  A task then routes to another model its level allows, or waits for the reset, as it does for any spent model; it never starts on an account the rules keep from that model.
- **Running work.**
  A rule saved while a conversation is open takes hold at its next turn.
  The conversation lets go of an account that may no longer run its model, and reopens on one that may.
  With none, it waits and says "Waiting: no account allowed to run … can take this now.", and a changed rule is read as a change, so the wait ends when the rule does.
- **Launches that name an account.**
  `resolveAccountAsk` refuses a task's own account, a usage lane and an admin force when the rules keep that account from the model named, in words that name the rule and say what passes.
- **Moves.**
  The run-out move leaves out an account that may not run the task's model, and a move the captain asks for is refused for one (`switchLimit`).
- **A start.**
  A start whose account the rules keep from its model opens nothing and says why (`startLimit`).
  A start on a computer that runs work that names no account leaves the choice to that computer, which reads no rule, so it is refused while a rule could keep one of its accounts from the model.
- **The first mate's seat.**
  The seat takes only an account the rules let run the first mate's model (`seatRules`): the captain's pick of another is refused, and a seat on one moves to an allowed account.
  A rule that would forbid the account and model the first mate answers on now is refused when it is saved, and so is turning the switch on over such a rule.

## Setting the rules

The rules are set by asking the first mate, or by a connected program with admin controls, through three lines of the action catalog (`src/shared/fork_accountModelsActions.ts`).

| Action | Sends | Does |
| --- | --- | --- |
| `allowed-models` | `{account, models, deviceId?}` | Sets the models one account may run; `models: null` lets it run every model again. |
| `model-only-on` | `{model, accounts: [{account, deviceId?}]}` | Keeps one model to the accounts named; `accounts: null` lets every account run it again. |
| `model-account-rules` | `{enabled}` | Turns the rules on or off. |

An account is named by its id, its name in Settings or its login email, with `deviceId` for an account on a computer that runs work.
The accounts are read through the computer port (`ComputerPort.at`), the first mate's own computer as any other.
A model is named by its id, its `provider/id` key, its name, a family such as `claude-fable-*`, or one family word such as `fable`, which is saved as the family.
`AccountModelRuleChanges` (`src/core/routing/fork_accountModelRules.ts`) resolves the names.
Every refusal saves nothing and says what passes:
an unknown or ambiguous account,
an account of another provider,
a model nobody serves,
a word naming more than one family,
a computer that has not said which accounts it has.
A rule left for an account no computer lists any more is cleared by its saved key.

Reading the actions' current value lists each Claude account with its rule, the models only it runs, and the models the rules keep from it now.

## In Settings

Settings, Intelligence shows the switch, "Account model rules", among the subscription settings.
Under the switch, each Claude account a rule touches has a line saying what the rules leave it: "Runs only", "The only account that runs" and, for an account with no list of its own, "Never runs".
No line is drawn for an account no rule touches, and none while the switch is off.
Settings changes only the switch; the rules themselves are set by asking.
A panel's code may neither read nor change the rules.

## Known edges

- A computer too old to say which models its accounts serve gives the home no list to narrow.
  The home still binds no forbidden account there, and a conversation that computer opened on one is let go when it is read.
- Automatic placement weighs each computer by what it says it serves, before the rules are read.
  It may choose a computer whose accounts are all kept from the task's model; the start there is then refused, and never runs on such an account.
- A first mate whose model is chosen for it names no model for the seat to read, so the rules do not reach its seat.
- Choosing a model for the first mate that no account may run leaves the seat with no account, as choosing a model no account serves does.
- Inside one turn, the Claude client may answer on a fallback model of its own choosing.
  The rules are read for the model the task runs on, at each turn's start.
- The card that offers to move work off a spent account names an account by the project alone.
  A move it offers is refused, task by task, where the rules keep that account from the task's model.
