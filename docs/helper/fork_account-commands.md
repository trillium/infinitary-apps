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
Off, every job below is refused with words that name the switch, for the command and for a program alike.
`account list`, `show` and `providers` are reads and answer either way.
The first mate turns it on or off on the captain's words (`connector-accounts`, `src/shared/wordsSettingsActions.ts`); words that came through a connected program never do (`WORDS_ABOUT_PROGRAMS`).

## The command

| Verb | What it does |
| --- | --- |
| `list` | Every account, a subscription, a key and a custom connection alike, with its id, provider, name, state and spend priority. |
| `show <account>` | One account whole: a custom connection's address, protocol, key state and each model's sizes and check. |
| `providers` | Each provider type `add` takes and whether it connects with a sign-in or a key. |
| `add custom` | A custom connection: `--name`, `--base-url`, one or more `--model`, `--protocol chat\|responses\|messages`, a key. |
| `add <provider>` | A provider's own sign-in: a key provider's key step is answered from the key, a subscription's link or code is printed. |
| `edit <account>` | `--name`, `--pause` or `--resume`, `--prefer` or `--no-prefer`, `--budget <dollars>/<period>` or `--no-budget`, and for a custom connection its address, protocol, key and models. |
| `test <account>` | A custom connection's checks again for every model, one whose saved check still counts too, changing nothing saved; any other account's free read of its model list. |
| `remove <account>` | Disconnects one account. |
| `wait <job>`, `answer <job>`, `cancel <job>` | Read a running job on, answer a sign-in's step, or stop it. |

An account is named by its id, or by its name when one account alone has it.
A provider is named by its id, its name, or one word of its id, such as `codex`, `claude` or `bedrock`.

`list` reads the same two requests the window draws its rows from, `inf:accounts:list` and `inf:accounts:custom:list`, so the two always show the same accounts.
Spend priority is the allowance signal the account's quota reading carries (`src/shared/quotaSignals.ts`), read and never set: `unmeasured` for an account with no reading.
What steers which account a task spends is `--prefer` and `--budget`.

### A model's sizes

`--model <id>` takes the sizes the server's model list states.
`--model <id>=<context>/<max output>` gives them for that model, and `--context` and `--max-output` give them for every model that names none.
The sizes follow the last `=`, since a model's id may hold a colon or a slash.
A server that states no size for a model, with none given, fails that model at the check with the category `sizes`.

## Keys

A key is read from the file `--key-file` names or, when the command's last word is `-`, from standard input.
No flag takes a key as a word, and the command refuses a line that holds one.
A pasted sign-in code is answered the same way, with `account answer <job> -`.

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
An edit at the same address replaces the connection in place and keeps its saved key when none is given; an edit to another address saves a second connection and says so.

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
An answer for a job that now waits on the person holds back a moment (`SETTLE_MS`), so a link and the step a provider asks right after it print together.

## A connected program

`add_connection` adds and approves a custom connection on the captain's words, with no step in Settings (`src/core/connector/fork_accountTools.ts`).
It is served to a program with admin controls (`docs/helper/fork_admin-controls.md`) and runs only when that program holds the `account` consent.
It takes the name, the base address, the models with their sizes, the protocol and the captain's own words, and starts the same job `account add custom` starts.
An answer whose state is `running` names a job, and a call with that job alone reads on.
Each call that starts a job writes a line in `connector/admin-record.jsonl` with the program, the name, the address and the words.

A program never passes a key and names no file.
A server's key is read from the file the captain filed under that server's own host name,
`<host name>.key` in the `connection-keys` folder of Infinitary's data folder on the first mate's computer,
such as `api.example.com.key`.
A program names the address, so a key it could also choose would go to a server of its choosing; a key filed under one host name is sent to that host alone.
A server with no such file is sent no key, and an answer whose failure is `key-rejected` names the file for the captain to put the key in.

Plain http to the public internet is never sent for a program, whatever it approves: that approval stays the captain's own, in Settings or with the command.
The host cannot check that the words are the captain's: the program passes them.

## Not covered

A token command, extra request headers, a server's own certificates, an address exception and a model's prices are set in Settings; an edit here keeps the ones a connection has.
Use on and Use when are set in Settings.
