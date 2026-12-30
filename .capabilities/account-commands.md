# Set up accounts from the command line and from a connected program

- Status: kept (compared with upstream release v0.8.23 6808758448)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none

## What

`infinitary-axi account` lists the accounts Settings, Intelligence shows, by the same two requests the window reads, and adds, edits, tests and removes them: a provider's own sign-in for every type the Add account row offers, and a custom connection with its base address, protocol, models, context window and output limit. A key is read from a file or standard input and never from a word of the command line: the launcher sends what it read as the value of a flag it alone sends and refuses when typed, the activity feed shows the line without it, and a line with a word the command does not take shows by its verb alone. A custom connection is checked as Save checks it and saved only when every model passes; a failure names the stage, the model, the owner's closed category, the server's status and reason, and which reply of the check was at fault, such as a tool call written as text (`incompatibleReply`). Checks that outlast one command process run as a job in the app, asked through one request of the contract (`inf:connector:account-setup`), which the launcher reads on until it ends. A connected program with admin controls and the account consent adds a custom connection on the captain's words through `add_connection`, with no key passed by the program (a server's key is read from the file the captain filed under that server's host name in the data folder's `connection-keys` folder) and no plain http to the public internet. The Set up accounts switch in the Infinitary command's box of Settings, Integrations turns both off; it ships on, and the first mate turns it on the captain's words.

## Why

The captain set up an Anthropic key and a local Ollama server by hand in Settings and asked for the same from the command line, and for a connected program to add a new endpoint on their word with no step in Settings.

## Where it lives

src/core/axi/fork_accountCommands.ts, src/core/accounts/fork_accountSetup.ts and fork_keyFile.ts, src/core/connector/fork_accountTools.ts and fork_startBindings.ts, src/core/pi/fork_customReplyFault.ts, src/shared/fork_accountSetup.ts, fork_accountCommandWords.ts, fork_actionExceptions.ts, fork_customReplyFault.ts, fork_customOllamaIssue.ts, fork_connectorSwitchPanels.ts and fork_ipcTestChannels.ts, src/shared/channels/fork_connectorSwitches.ts, src/renderer/src/settings/fork_AccountSetupRow.tsx and fork_InboxRows.tsx, and docs/helper/fork_account-commands.md. In the fork's own unprefixed files: the command's registration in src/core/axi/windowProgramCommands.ts, the jobs' owner, the tool and the switch in src/core/connector/connector.ts, connectorTools.ts and store.ts, the three requests' handlers in src/core/dispatcher/connectorHandlers.ts, the feed's rule in src/core/toolActivity/credentialRequests.ts, the first mate's line in src/shared/wordsSettingsActions.ts and wordsAuthority.ts, the job request's place among the requests no window control sends in src/shared/uiActionsNot.ts, the two modules the tool imports among those a reloaded tool layer takes from the running app in src/core/connector/fork_toolLayerShares.ts, and the launcher (resources/axi-bin, every copy). No upstream file grows: each hook replaces fork lines already there with one line that reaches a fork file (src/core/axi/captainCommands.ts, src/core/index.ts, src/core/pi/customApiCheck.ts and customApiAccounts.ts, src/shared/customApi.ts, src/shared/channels/signIns.ts, src/shared/panelChanges.ts, panelSettings.ts, actionCoverage.ts and ipc.test.ts, src/renderer/src/settings/IntegrationInbox.tsx), and src/core/pi/customApiPolicy.ts gains the error's one field.

## Checked against upstream

Upstream has no command that adds or changes an account and no tool that lets a connected program add one; its custom connections are set up in Settings alone.

## For the merge

Keep. Each hook in an upstream file is one line that reaches a fork file, so a conflict there keeps upstream's lines and puts that one line back: `...forkCommands.own(cwd)` in the captain's commands, `startConnectorBindings(...)` in the core's start, `requireCheckCall(...)` and the `incompatibleReply` throw in the connection check, `...faults(failure)` in the owner's view, `...connectorSwitchChannels` in the sign-in channels, the two `...CONNECTOR_SWITCH_*` spreads, `...COMMAND_ACTION_EXCEPTIONS` in the requests the action catalog leaves out, `...CONNECTOR_VIEW_CHANNELS` in the contract test and `<ForkInboxRows>` in the command's box. Through a conflict in the launcher, keep upstream's script and put back the `--key-stdin` branch and the read-on loop in the person's branch, then copy it to every name.
