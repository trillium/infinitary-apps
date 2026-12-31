# A task's own account

In this fork the captain can also tell the first mate which one account a task runs on,
beside the computer it runs on (`docs/helper.md`,
"A task's own Runs on"):
"launch FORK-9 on one@example.com on ultra" (fable-cw5.53).
The first mate sets it only from the captain's words, never by judging, and only before the task starts.

- **The setting.**
  `WorkShape.account_ask` holds the account's key at the home (`accountKeyOn`): its id on this computer, or `id@deviceId` on a computer that runs work.
  The first mate passes it as `update_task`'s `account`,
  naming the account by its login email,
  its name in Settings or its id,
  with a computer named in `runs_on` in the same call or already the task's own Runs on;
  `any` clears it,
  also on a started task.
  With `start_now` in the same call the edits land first and a refusal starts nothing, so one call launches a task on a named account of a named computer.
  `TaskService.updateFields` writes it with one timeline line and feed line ("updated:
  Account:
  only Max <one@example.com> [id …]"),
  and it is kept on the record,
  never in memory and never as Prefer for crew work,
  so it outlives a restart.
- **What is refused, and what passes** (`taskAccountAsk`, `resolveAccountAsk`).
  No computer named, or Automatic: an account is one computer's own, so the call names the computer too.
  A computer not on the list, one that takes no new work, a task that is not open work or has started: the Runs on rule's own refusal (`TaskPlacement.runsOnRefusal`).
  A computer out of reach, or one that has not said its accounts: it passes once that computer is connected.
  An account no row there names, or a name two rows share: the answer lists that computer's accounts with their ids.
  A paused account,
  a signed-out one,
  one withheld by a missing or outdated client or a standing refusal,
  a one-active provider's account that is not the active one,
  one whose Use on leaves the task's project out,
  one its Use when rule skips now,
  one whose model list lacks the model named for the task,
  and one the account model rules keep from that model (`docs/fork_account-models.md`):
  each names the account,
  says nothing changed and that no other account or computer was chosen,
  and says what passes.
  The checks read the account facts and the selector every pick reads (`AccountSelectors`), so a pause or rule laid on any computer's accounts is read here as it is at a pick.
  A spent allowance is not refused: the answer says the task waits for it there.
- **Never another account or computer.**
  `AccountSelector` reads only the asked account for the task wherever it weighs,
  offers or resumes one (`askAllows`,
  `src/core/computers/fork_accountAsk.ts`):
  a pick,
  the models offered where it runs,
  the account a model is ranked by,
  and a resume's sibling.
  Prefer for crew work is not read for it.
  A start whose account would be any other is refused and the task does not start (`ASKED_ACCOUNT_NOT_SERVING`).
  While its account cannot serve, the task waits as any task with no serving account does, and is tried again as that one is.
- **Moves.**
  A run-out move never takes it (`AccountSelector.runOutTarget` answers none), so it waits on its account's reset where another task would move.
  An account switch, the captain's click and the host's own alike, is refused with "stays on its account: it was asked to run on that one account" (`switchTaskAccount`).
  A move to another computer,
  asked by the captain,
  the first mate or the app's own hours and line moves,
  is refused while the ask stands (`computerMoveLeavesAccountAsk`),
  and so is a change of `runs_on` alone (`runsOnLeavesAccountAsk`);
  `account any` clears the ask first.
  A move to another model picks its account by the same rule, so it binds no other account; a task pinned to one model refuses that move.
- **One model too.**
  A model named beside the account pins the task to both, and so to one allowance (`docs/helper/fork_usage-lanes.md`).
- **What the record keeps.**
  The ask is on the task's shape and in its timeline;
  the account it ran on is the task's `accountId` and each pick's decision row,
  which names the account by its key,
  the computer,
  and the reason "asked for this task:
  only its named account is read".
- **From a connected program** (`docs/connector.md`, "Starting a task").
  A program such as Claude Duet asks the same launch through the connector:
  `new_task` with `account` and `computer` for work not filed yet,
  checked before a task is recorded (`newTaskAccountAsk`, `commissionAccountAsk`),
  and `start_task` with `task`,
  `account` and `computer` for a task filed and not started (`launchTaskOn`).
  Both run the checks above and answer the same refusals;
  a repeated `start_task` answers `already` and starts nothing again.
- **Started work, from a connected program** (`docs/connector.md`, "Moving a started task").
  `move_task` asks a task that has started onto one account of the computer it runs on,
  by the same checks with the Runs on rule left out (`TaskPlacement.accountNamed`),
  and then runs the engine's own account switch or model move,
  which the ask lets through because it names that account.
  The first mate's `update_task` still sets an account only before a task starts.
- **Not covered.**
  `spawn_crewmate` has no such field: the first mate files new work with `create_task`, then launches it with `update_task`.
  A computer removed from the list forgets the task's Runs on and keeps its account ask, so the task waits until the first mate names its account again or clears it.
