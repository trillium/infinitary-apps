# Accounts from the command line and from a connected program

`infinitary-axi account` lists,
adds,
edits,
tests and removes the accounts of Settings → Intelligence from a terminal,
and a connected program the captain chose adds a custom connection on the captain's word.
Fork only.

## The switch

Settings → Integrations has the switch Set up accounts in the Infinitary command's box, under Let the crew run it, on by default (`inf:connector:account-setup:get` and `:set`).
It is kept with the connector's other switches in `connector/connector.json`, written only while it is off (`ConnectorStore`, `src/core/connector/store.ts`).
Off, `add`, `edit`, `test`, `remove` and `answer` are refused with words that name the switch, and so is a program's `add_connection`.
The command reads the switch before each of those verbs,
since an edit's rename,
pause,
preference and budget,
a remove and a subscription's test are the window's own requests,
which the switch leaves on for the window (`SWITCHED_VERBS`,
`src/core/axi/fork_accountCommands.ts`);
the job request refuses a start and an answer itself (`AccountSetup.handle`).
`account list`, `show` and `providers` are reads and answer either way, and so do `wait` and `cancel`, so a job that was running when the switch went off can still be read and stopped.
The first mate turns it on or off on the captain's words (`connector-accounts`, `src/shared/wordsSettingsActions.ts`); words that came through a connected program never do (`WORDS_ABOUT_PROGRAMS`).

## The command

| Verb | What it does |
| --- | --- |
| `list` | Every account, a subscription, a key and a custom connection alike, with its id, provider, name, state and spend priority, and the computer it is on when that is another one. |
| `show <account>` | One account whole: a custom connection's address, protocol, key state and each model's sizes and check. |
| `providers` | Each provider type `add` takes and whether it connects with a sign-in or a key. |
| `add custom` | A custom connection: `--name`, `--base-url`, one or more `--model`, `--protocol chat\|responses\|messages`, a key. |
| `add <provider>` | A provider's own sign-in: a key provider's key step is answered from the key, a subscription's link or code is printed. |
| `edit <account>` | `--name`, `--pause` or `--resume`, `--prefer` or `--no-prefer`, `--budget <dollars>/<period>` or `--no-budget`, and for a custom connection its address, protocol, key and models. |
| `test <account>` | A custom connection's checks again for every model, one whose saved check still counts too, changing nothing saved; any other account's free read of its model list. |
| `remove <account>` | Disconnects one account. |
| `wait <job>`, `answer <job>`, `cancel <job>` | Read a running job on, answer a sign-in's step, or stop it. |

An account is named by its id, or by its name when one account alone has it.
A name is looked for on the computer where the first mate lives before the other computers, since a sign-in often has the same name on each.
A provider is named by its id, its name, or one word of its id, such as `codex`, `claude` or `bedrock`.

`list` reads the three requests the window draws its rows from:
`inf:accounts:list` and `inf:accounts:custom:list` for the computer where the first mate lives,
and `inf:devices:sign-ins` for each other computer's own accounts as that computer last said them (`ComputerAccountGroups`,
`src/renderer/src/settings/DeviceSignIns.tsx`).
So the two show the same accounts.
An account on another computer is listed with the name its tab has in the window under `computer` (`signInPlace`:
another Mac by its own name, another user on the first mate's Mac as Running as that user) and an id that ends in `@` and that computer's id,
as the app keys it (`accountKeyOn`);
the column is left out while no account is on another computer.
A computer that is not in reach is named under `computers_away`,
with the word the window's tab has for it, such as out of reach or connecting,
and how old what it said of its accounts is,
or that it has said nothing since Infinitary started, when none of its accounts can be listed (`awayOf`).
`show` says the same of an account there, as `computer_away`.
`show` reads such an account; `edit`, `test` and `remove` refuse it in words that name that computer's tab in Settings → Intelligence, where its accounts are changed.
Spend priority is the allowance signal the account's quota reading carries (`src/shared/quotaSignals.ts`), read and never set: `unmeasured` for an account with no reading.
What steers which account a task spends is `--prefer` and `--budget`.

### An account's own settings

`--pause` or `--resume`,
`--prefer` or `--no-prefer` and `--budget` or `--no-budget` send the requests the row's menu sends (`applySetupSettings`,
`src/core/accounts/fork_accountSettings.ts`),
and go no further than the menu does (`setupPreferRefusal`,
`src/shared/fork_accountSetup.ts`):

- `--no-prefer` clears the preference only from the account that holds it.
  Named on another account it is refused and changes nothing, since a provider has one preference and clearing it would take it off the account that holds it.
- A provider that runs one account at a time (`isOneActiveProvider`, such as Antigravity) has an active account in place of a preference.
  There `--prefer` makes the account the active one,
  which moves the first mate and the running tasks on that provider's other accounts to it,
  and the answer says so;
  it is refused for a paused account,
  unless the same line resumes it.
  `--no-prefer` is always refused there, since it would leave the provider with no account that can take work.

Each setting of an edit, its new name among them, is a request of its own, sent in the order name, pause, preference, budget.
One refused after others were set ends the edit there, and the refusal names what was set before it.

Given beside a connection change, these settings travel in the job's ask and are set after its save, on the account that save returned.
So they are set however long the checks took, and on the new connection when the address changed; the answer lists them under `changed`.
A failed check saves nothing and sets none of them.
A setting refused after the save ends the job as failed at the stage `save`, with `saved: yes`, what was set before it and why.

### A model's sizes

`--model <id>` takes the sizes the server's model list states.
`--model <id>=<context>/<max output>` gives them for that model, and `--context` and `--max-output` give them for every model that names none.
The sizes follow the last `=`, since a model's id may hold a colon or a slash.
A server that states no size for a model, with none given, fails that model at the check with the category `sizes`.

## Keys

A key is read from the file `--key-file` names or, when the command's last word is `-`, from standard input.
No flag takes a key as a word, and the command refuses a line that holds one.
A pasted sign-in code is answered the same way, with `account answer <job> -`.
`account answer <job> --value <words>` answers a step that asks for plain words or a choice;
while the job waits on a key or a pasted code it is refused,
naming `--key-file` and a last `-`,
and the step keeps waiting.

The launcher sends what it read from standard input as the value of `--key-stdin`, a flag it alone sends (`resources/axi-bin/infinitary-axi`).
Typed on a command line, the launcher refuses that flag before the app hears the line, so its value is never a word someone typed.
At a terminal it turns the terminal's echo off while the key is pasted.
The activity feed, which records a command's arguments, shows such a line without the flag and its value, with `[key hidden]` in their place, and never what the command printed.
The feed shows an `account` line whole only when every word is one the command takes;
a line with any other word,
which may be a key typed where none belongs,
and every `account answer` line show as the verb with `[arguments hidden]` (`hiddenAccountWords`).
The request that starts a job carries the key, so the feed shows it by name alone (`CREDENTIAL_ARGUMENTS`, `src/core/toolActivity/credentialRequests.ts`).
No answer of the command prints a key, and a refusal about a key's file never repeats what the file held (`src/core/accounts/fork_keyFile.ts`).

## A job that runs on

`add`, `edit` of a connection and `test` of a connection are jobs the app runs itself (`AccountSetup`, `src/core/accounts/fork_accountSetup.ts`).
The command asks for them through one request of the published contract,
`inf:connector:account-setup`,
which starts a job,
reads it on,
answers a sign-in's step or stops it (`Connector.accountsAsked`,
`src/core/connector/connector.ts`).
A custom connection's job sends the requests the form's Save sends,
in the same order:
the address read,
the connect with its model list,
each model's check through the shared pool,
then the save (`docs/custom-api.md`).
So a connection it saves passed exactly what Save checks, and one failed check saves nothing.
A failure of one model's own leaves the other models checking, and one of the address, the key or the server starts no further check,
by the one rule Save reads too (`customCheckStops`, `src/shared/fork_customCheckStops.ts`).
An edit at the same address replaces the connection in place and keeps its saved key when none is given; an edit to another address saves a second connection and says so.
A saved key is never sent to another address,
so an edit that moves a connection with a saved key and gives none fails at the stage `address` before anything is sent,
in words that name that address whole, since it may differ in its path alone,
`--key-file`,
a last `-` and `--no-key`.
A connection that sends a secret request header fails the same way, naming Settings, since the command sets no header.

A check can take minutes, longer than one command process lives.
The job runs to its end whatever becomes of the command, and its view is kept for half an hour after it ends.
While it runs,
the command answers exit code 75 with a first line `continue: wait <job> --after <revision>`,
and the launcher asks again with those words until the job ends,
printing only the last answer.
Control-C stops the waiting and not the job; `account wait <job>` reads it on and `account cancel <job>` stops it.
A job's view never holds a key.

Plain http needs `--allow-http`, which approves it for that address as the form's own tick does; without it the job fails at the address with the category `plain-http` before anything is sent.

At a computer whose window controls a first mate elsewhere, the command's requests are relayed to the first mate's computer as its other requests are, and the job runs there.
A program of the crew is refused every job, as it is every change through `infinitary-axi` (`docs/axi-commands.md`, "The crew's programs").
The captain's command has a launcher for macOS and Linux shells only, as every `infinitary-axi` verb does.

## Where a test failed

A failed job names the stage,
`address`,
`model-list`,
`model-check`,
`save` or `sign-in`,
the model when the failure is one model's,
the closed category the connection's owner gave it (`customApiFailureCategorySchema`),
a model check's HTTP status and the server's own reason where it answered with them,
and one sentence in words.
A refused address or model list is named by its category alone, which is all the connection's owner says of it.

A check's `incompatible` category also says where the model's reply was at fault (`incompatibleReply` on a model of `CustomApiView`, `src/core/pi/fork_customReplyFault.ts`):

| Found | In | What the reply did |
| --- | --- | --- |
| `tool-call-as-text` | first reply | Wrote its tool call as text: a chat template's tags, such as `<tool_call>`, or the tool's name in words. |
| `no-tool-call` | first reply | Answered in words and called no tool. |
| `another-call` | first reply | Called a tool the check did not ask for, or with other arguments. |
| `tool-call-again` | second reply | Called the tool again instead of answering with its result. |
| `other-words` | second reply | Did not repeat the tool's result. |

A model served through Ollama's `/v1` route that prints `<tool_call>` text fails as `tool-call-as-text` in its first reply.

## A provider's sign-in

`add <provider>` starts the provider's own sign-in with `inf:accounts:add`, as the Add account row does.
The job answers a secret step from the key, once, and each text or choice step from the `--answer` values in order, a choice by its id or its label.
A step it has no answer for, and a code to paste, leaves the job `waiting` with the step's message; `account answer <job>` gives the answer.
A subscription's link and code are printed with the job's revision, and `account wait <job> --after <revision>`, the line that answer's help gives, reads on until the sign-in ends.
`account wait <job>` alone prints the link and code again.
Two sign-ins of one provider can run at once, one of them started in the window too:
a job hears only the steps its own request led to (`AccountSetup.heard`),
so its key and answers go to no other sign-in.
An answer for a job that now waits on the person holds back a moment (`SETTLE_MS`), so a link and the step a provider asks right after it print together.

## A connected program

`add_connection` adds and approves a custom connection on the captain's words, with no step in Settings (`src/core/connector/fork_accountTools.ts`).
It is served to a program with admin controls (`docs/helper/fork_admin-controls.md`) and runs only when that program holds the `account` consent.
It takes the name, the base address, the models with their sizes, the protocol and the captain's own words, and starts the same job `account add custom` starts.
An answer whose state is `running` names a job, and a call with that job alone reads on.
Each call that starts a job writes a line in `connector/admin-record.jsonl` with the program, the name, the address and the words.

A program never passes a key and names no file.
It calls without one, and when the server answers that it needs a key the app asks the captain for it:

1. Infinitary raises Secrets' own ask card for `<host> key`, where the captain pastes it ("Asking to keep a secret", `docs/secrets.md`).
   One card waits for a program and a server, however often the program calls.
2. Once it is kept, the same call answers the key's reference under `give`, with the place `custom-api` and the connection's fields as `give_secret` takes them.
3. The program calls `give_secret` with them.
   The card it raises names the address, and the captain's Allow checks every model with the key and adds the connection ("The other places a key goes", `docs/secrets.md`).

The ask needs the `app` and `secrets` consents, which `give_secret` needs.
Without them,
or for a connection a hand-over cannot carry (plain http beyond this computer, or models whose sizes differ),
the answer names the key's file instead.

A key can also be filed by hand, and a filed one is sent on the first call, with no card.
It is read from the file the captain filed under that server's own host name,
`<host name>.key` in the `connection-keys` folder of Infinitary's data folder on the first mate's computer,
such as `api.example.com.key`.
A program names the address, so a key it could also choose would go to a server of its choosing; a key filed under one host name is sent to that host alone.
A server with no such file is sent no key, and one that refuses the filed key is answered with the file to put right.

Plain http to the public internet is never sent for a program, whatever it approves: that approval stays the captain's own, in Settings or with the command.
The host cannot check that the words are the captain's: the program passes them.

## Not covered

A token command,
extra request headers,
a server's own certificates,
an address exception and a model's prices are set in Settings;
an edit here keeps the ones a connection has,
and cannot move a connection that sends a secret header to another address.
Use on and Use when are set in Settings.
An account on another computer is added, changed, tested and removed in Settings, under that computer's tab; the command lists and shows it.
