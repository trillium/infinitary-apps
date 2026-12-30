# Set up accounts from the command line and from a connected program

- Status: kept (compared with upstream release v0.8.23 6808758448)
- Commits: none yet (named once it lands on the fork's main)
- Upstream change: none

## What

`infinitary-axi account` lists the accounts Settings, Intelligence shows, by the same two requests the window reads, and adds, edits, tests and removes them: a provider's own sign-in for every type the Add account row offers, and a custom connection with its base address, protocol, models, context window and output limit. A key is read from a file or standard input and never from a word of the command line: the launcher sends it as a field of its own, the activity feed never records it, and a line with a word the command does not take shows by its verb alone. A custom connection is checked as Save checks it and saved only when every model passes; a failure names the stage, the model, the owner's closed category, the server's status and reason, and which reply of the check was at fault, such as a tool call written as text (`incompatibleReply`). Checks that outlast one command process run as a job in the app, which the launcher reads on until it ends. A connected program with admin controls and the account consent adds a custom connection on the captain's words through `add_connection`, with no key passed by the program (a server's key is read from the file the captain filed under that server's host name in the data folder's `connection-keys` folder) and no plain http to the public internet. A switch in Settings, Intelligence (Set up accounts from the command and connected programs) turns both off; it ships on.

## Why

The captain set up an Anthropic key and a local Ollama server by hand in Settings and asked for the same from the command line, and for a connected program to add a new endpoint on their word with no step in Settings.

## Where it lives

src/core/axi/fork_accountCommands.ts, src/core/accounts/fork_accountSetup.ts and fork_keyFile.ts, src/core/connector/fork_accountTools.ts, src/core/pi/fork_customReplyFault.ts, src/shared/fork_accountSetup.ts, fork_accountCommandWords.ts, fork_customReplyFault.ts and fork_accountSetupActions.ts, src/renderer/src/settings/fork_AccountSetupRow.tsx, and docs/helper/fork_account-commands.md. The hooks: the `account` command in src/core/axi/captainCommands.ts, the `captain.accounts` operation in src/core/axi/protocol.ts, commandDoor.ts and src/main/windowDoor.ts, the `typed` field in src/core/axi/channel.ts and axiProcess.ts and in the launcher (resources/axi-bin, every copy), the reply fault in src/core/pi/customApiCheck.ts, customApiPolicy.ts, customApiAccounts.ts and src/shared/customApi.ts, the feed's rule in src/core/toolActivity/credentialRequests.ts, the tool in src/core/connector/connectorTools.ts and connector.ts, and the service in src/core/services.ts, coreServices.ts and index.ts. The switch: src/core/storage/settingsStore.ts (key `account-setup`), src/core/settingsChannels.ts and src/shared/channels/settings.ts.

## Checked against upstream

Upstream has no command that adds or changes an account and no tool that lets a connected program add one; its custom connections are set up in Settings alone.

## For the merge

Keep. Through a conflict in the launcher, keep upstream's script and put back the `typed` field and the read-on loop in the person's branch, then copy it to every name. Through a conflict in the connection check, keep upstream's check and the two `incompatibleReply` throws.
