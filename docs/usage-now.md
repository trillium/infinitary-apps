# Crew and account use, read now

One read, `inf:usage:now`, answers from Infinitary's own records how many crewmates work now and, for each inference account, when it was last used and on which model.
The captain asked for "an easily consumable API, like a JSON", that a connected program such as Duet can read.
It is fork code: `src/core/usage/usageNow.ts` builds the answer, `src/core/dispatcher/usageNowHandlers.ts` gathers what it reads, and the shape is `usageNowSchema` in `src/shared/usageNow.ts`.

## What it answers

`at` is the time of the read, ISO 8601 with the home's own offset; every time in the answer is written that way.

- `crew`: `working`, `idle` and `queued` are `crewCounts()`, so they match the window's crew pill.
  `working_now` lists the tasks that tally counts as working (`CrewFacts.workingTasks`): key, title, computer, account (as Settings names it), account id, model and when the task started.
- `first_mate`: whether its turn is running now (`running`), and its newest own call from the ledger, with its account, model and `age_min`; the app's own reply checks, which carry a question, are not its call.
- `accounts`: one row per inference account, newest call first, never-used accounts last.
  Each row has `provider`, `account` (the name), `account_ids`, `last_call`, `age_min`, `model`, `task`, `computer`, `calls_24h`, `working_now`, and `percent_used` with `percent_measured_at` where an allowance reading names the account.

A row's last call is the newest `usage_events` row for the account's id, read through the `usage_events_account_at` index; its task and computer come from the task that made the call, and a blank computer is the home's own, as the first mate's and the app's own calls are.
A crewmate's turn is booked when it ends, so a row's `last_call` can trail a turn still running; `working_now` shows the account is in use.
A call is one ledger row, which is one model's share of one request.
Calls with no account, such as the app's own reply checks, make one row for their provider, named "`<provider>`, no account".
An account that no sign-in holds is listed only when it called in the last 30 days.

## Names and logins

The list holds every account the home's and each computer's sign-ins hold (`ComputerPort.at(...).signIns.now()`), so an account that never called shows with `last_call: null`.
An account is named as Settings shows it: a Claude account's login email, else the name the person gave, else its id.
Claude accounts whose logins are the same by `sameLogin` (the same email, and the same organization when both name one) make one row, listing every id in `account_ids`, with the newest call among them.

## Percent used

`percent_used` is 100 minus each window's percent remaining, from the newest allowance reading of any of the row's ids, keyed by the reading's own window label.
It is as old as that reading, which `percent_measured_at` says.

## The doors

Every door answers from the one read, so they agree.

- The connector tool `usage` (ability `read`, `src/core/connector/usageTool.ts`): a program limited to one project is not served it, because it names every project's tasks.
  The tool is hidden from `tools/list` while the switch is off.
- `infinitary-axi usage`: the terminal's encoding, or `--json` for the read as it is (`src/core/axi/usageCommand.ts`).
- The local door's `POST /command`, which answers any core request of `reach: "views"`.
- `GET /usage.json` on the web view's tailnet address (`docs/web-view.md`, "Usage on the tailnet").

## The switch

Settings, Integrations, Connected services shows Serve crew and account use (`ConnectorUsageRow.tsx`), on by default in every home.
It is kept in `connector/connector.json` as `usageOff`, written only while off, so a file from before it reads as on.
Off, `inf:usage:now` is refused with words naming Settings, Integrations, which every door passes on, the tool is not listed, and `usage.json` answers 403.
Its words are English only (`.capabilities/english-only/messages.txt`).
The first mate may not turn it on or off for a connected program's words (`WORDS_ABOUT_PROGRAMS`).
