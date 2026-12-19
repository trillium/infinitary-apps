# Setting up a Mac over ssh

`scripts/setup-remote.sh` sets Infinitary up on a Mac you can already reach with ssh, such as one on your tailnet: it installs a build, keeps a pool of Claude setup tokens for it, starts it and checks that it runs.
It is a repo rule for how we set up our own machines, not an app change; it adds nothing to what users see.

## Use

```sh
scripts/setup-remote.sh --tokens ~/friend-tokens.txt friend-mac
scripts/setup-remote.sh --dry-run --app dist/mac-arm64/Infinitary.app friend-mac
```

`HOST` is a tailnet name or `user@name`, reached with the ssh keys this computer already has; the script never asks for a password.

- `--app PATH`: the build, an Infinitary `.app` folder or a `.zip` of one.
  With none, the newest build in this checkout's `dist/` for the target's architecture.
- `--tokens FILE`: Claude setup tokens, one `name token` per line, `#` for a comment.
  A name holds letters, digits, dot, dash and underscore.
- `--apps-dir DIR`: where the app goes on the target (default `/Applications`).
- `--config-dir DIR`: where the tokens and the run's settings file go on the target (default `~/.infinitary-setup`).
- `--no-launch`: install and configure without starting the app.
- `--quit-running`: quit a running copy before replacing it; without it a running copy stops the install.
- `--ssh-option OPT`: an extra `ssh -o` option.
  A value holding a space keeps ssh's own quotes, such as `--ssh-option 'IdentityFile="/path/key folder/id"'`.
  `ConnectTimeout` and `ServerAliveInterval` replace the script's own 10 and 15 seconds, such as `--ssh-option ConnectTimeout=30` for a slow link; `BatchMode` stays `yes`: no `--ssh-option` turns it off.
- `--dry-run`: print each step and change nothing; it contacts no computer.

Exit codes: 0 done, 1 refused or failed with the reason printed (a start-at-boot that fails included), 2 usage, 3 installed but the app's process is not running yet.

## What it does, in order

1. Reaches the target over ssh and refuses, with the reason, if it cannot, or if it does not run macOS on arm64 or x86_64.
2. Chooses the build and refuses a build that lacks the target's architecture.
3. Copies it to the config folder's `incoming/` over ssh (`rsync`, or a pipe for a zip).
   The remote path is quoted for the target's shell, so a space in the config folder's path, the target's home or the bundle's name breaks nothing, with macOS's own rsync (openrsync) or rsync 3.
   The copy's rsync runs ssh through a small program the script writes to a private folder under `/tmp` and removes when it ends, so it gets the same ssh options as every other step, an `--ssh-option` value holding a space included.
4. Installs it into the apps folder.
   A copy that is already the same build (same `Info.plist` and `app.asar`) is left alone, so a second run changes nothing.
   Otherwise the existing bundle becomes `<name>.app.bak`, replacing an older `.bak`.
   It uses no sudo: a folder the target's user cannot write is a refusal.
5. Removes `com.apple.quarantine` from the installed bundle, so Gatekeeper does not block an unsigned local build, and says whether it found the mark.
6. With `--tokens`, writes each token to `<config>/tokens/<name>` (mode 600, folder 700) and `<config>/run-settings.json`, a run settings file whose `claudeTokenPool` names those files (`docs/run.md`, "A settings file"; `docs/claude-client.md`, "A pool of setup tokens").
   A token reaches the target only on ssh's standard input: never in a command line, a file here, the output or the script's own messages, and a bad line in the tokens file is named by number, never shown.
   Without `--tokens` an earlier run settings file is kept only when the target answers that it is there.
7. Starts the app: `<app> start-at-boot --settings <run settings file>` when there is a pool (the same login agent the app writes itself, `docs/run.md`, "Starting at boot"), else `open`.
   When start-at-boot fails, the script shows the app's words and stops with exit 1.
8. Verifies: reads the installed version and waits up to twenty seconds for the app's process.

Each check that decides what the script reports (the run settings file, start-at-boot's result, the running process) reads an answer line the target prints, never ssh's exit status alone, and a check that gets no answer stops the script with exit 1.

The process checks, before the install and in step 8, read the target's process list with `ps`, never `pgrep` or `pkill`.
Those ask macOS's sysmond daemon for the list, which a shell in launchd's system domain (one a launchd daemon started, such as a test run's) cannot reach, and their "Cannot get process list" would read as no process.
A process counts when its command line holds the installed app's `Contents/MacOS/` folder, as `pgrep -f` matched it; the checking shell, its ancestors and its children never count, though the shell's script names that folder.
`--quit-running` sends each counted process `TERM` and waits up to twenty seconds for none to be left.

## What it never touches

It writes only inside the apps folder and its own config folder.
It never reads or writes the app's own data folder, so accounts a person added in Settings, saved sessions and settings stay as the app keeps them.
A re-run rewrites the token files and run settings file only where they differ, and keeps tokens for names that are no longer in the file (it never deletes one).
The run settings file lists the tokens in the file you pass last; a name left out stops being in the pool.

## Limits

The pool needs a Claude Code client on the target: the script warns when it finds none in the usual folders, and does not install one.
The app's login agent starts only in a logged-in session; where nobody is logged in the process check reports exit 3 and the app starts at the next login.
A token pool in a run settings file comes before that computer's folder of setup tokens, which Settings then says is not used (`docs/claude-client.md`, "A folder of setup tokens" and "The Settings section").

`scripts/setup-remote.sh --dry-run` and `shellcheck` need no target.
`tests/setup-remote.test.ts` runs the real steps on a Mac as their own target, through a stand-in ssh and a stand-in app bundle in scratch folders, over a transport whose exit status is ssh's own and one whose exit status always reads 0, with a config folder whose path holds a space, with an `--ssh-option` value holding a space, with `--ssh-option` values for `ConnectTimeout`, `ServerAliveInterval` and `BatchMode`, read back for every call through `ssh -G`, and with a `pgrep` and `pkill` that cannot get the process list, where it still finds the app, refuses to replace a running copy and quits one with `--quit-running`.
An app whose process never starts reads as not running, with exit 3.
