# Admin force: a launch past an account's gates

In this fork the captain can let one connected program launch a task with `admin_force`,
past the gates of the one account that launch names.

## Giving it

Set `"adminForce": true` on that program's service in `connector/connector.json` in the data folder (`docs/connector.md`, "What is kept").
No ability, consent or Allow everything holds it, `allow_program` cannot set it, and a client of one project never has it.
Removing the line takes it back.
It follows the program's name, so anything that connects under that name has it.

## Asking

`new_task`, `start_task` and `move_task` take `admin_force: true`, off unless passed.
The call names `account`, `computer` (this computer), `model` and `words`, the captain's own words that asked for it.
`move_task` takes it for work that has started: the force is written beside the ask before the task reopens on the account.

It goes past the account's pause, its Use on, and every condition of its Use when, Only when I say and agent caps included.
A signed-out, needs-sign-in or withheld account is refused as before,
a model's own Use when rule still holds, and a spent allowance is still waited for;
`move_task` refuses a spent allowance instead, since a move binds its account at once.
The account model rules are hard limits it does not pass: a forced launch or move onto an account its rules keep from the named model is refused (`docs/fork_account-models.md`).

## What it changes

No account setting.
The task's record keeps `shape.account_force`, the account's key, beside `account_ask`,
and its timeline says who asked and in what words.
It counts for that task alone, for as long as the task is asked onto that account:
later turns, resumes and reopens keep it, so no rule stops it later.
Asking the task onto another account, or `account any`, drops it.
