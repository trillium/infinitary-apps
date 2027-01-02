# Rebuilding the local app without losing setup

`scripts/rebuild.sh` rebuilds and installs the local app and proves the person's setup survived it.
It is run by the person, never by a crewmate: it builds with `pnpm package:mac`, which signs with this Mac's real material (`docs/local-code-signing.md`).

## The command

```
scripts/rebuild.sh [--profile dev|release] [--dry-run] [--seed-dev-from-release] [--app <bundle>] [--skip-build]
scripts/rebuild.sh --profile dev --verify <snapshot folder>
```

`--profile dev` (the default) builds `Infinitary Dev.app` and installs it to `/Applications`.
`--profile release` never builds: the release is packaged by the release workflow, so it takes the bundle to install through `--app`.
`--install-dir`, `--app-support` and `--backup-root` move the three places for a rehearsal on a scratch home; `tests/rebuild.test.ts` does exactly that.

In order:

1. It refuses while the app is open on the profile (Chromium's `SingletonLock` names a live process), so a database is never copied mid-write.
2. It snapshots the profile's config with `ditto` into `~/infinitary-backups/<profile>/<time>/config`, mode 700, and writes `manifest.sha256` there (a hash and a path per file, mode 600).
   It copies file by file, leaving out Chromium's `Singleton*` entries (they vanish while an app runs and make a whole-folder copy abort), then hashes every file of the copy against its source and stops with exit status 4, naming each file that differs or is missing, before anything is built.
3. With `--seed-dev-from-release` it seeds the dev profile (below).
4. It builds, then installs the bundle through a staged copy, keeping the old one as `<App>.app.bak-<time>` beside it.
5. It checks every file in the manifest against the profile.
   A file that is missing, or a setting (below) that changed, stops the run with exit status 3 and prints one `ditto` command per such file, which puts that file back from the snapshot.
   It never prints a command that puts back the whole folder, which would also roll back the app's own records, such as a sign-in it renewed.
   Nothing is deleted, the snapshot included.
6. `--verify <snapshot folder>` repeats that check later, after the app has been opened once.
   The running app's own writes since the snapshot are listed as such and never stop it.

`--dry-run` prints the plan, including what the seed would copy, and writes nothing.
The script prints paths and counts, never a file's contents.

## What counts as config

`accounts`, `auth`, `devices` (keys, certificates, host trust), `secrets`, `forges`, `integrations`, `knowledge`, `phone-door`, `firstmate.db` with its write-ahead log, `saved-data-format.json`, `start-at-login.json`, `key-reminders.json`, `update-channel.json` and `web-view.json` (`CONFIG_ITEMS` in the script).
Caches, locks, logs, sockets and the git working copies stay out.

Of those files, only the settings stop the run when they change (`SETTINGS` in the script): the home's key and certificate, the paired list, the names and source-build choices for it, the inbox's key, `start-at-login.json` and `update-channel.json`.
Only setup or the person's own choice writes them.
Every other file is a record the running app rewrites on its own, such as an account's last use, the devices' seen times, a sign-in it renews, an appended log, a Secrets record or a database: a change there is noted, never fatal, and a stop never offers to put it back.
A renewed sign-in put back from the snapshot carries a key its service already replaced, and an older Secrets rules record reads as tampered.

A file that goes missing stops the run, except the ones the app removes itself (`APP_REMOVES`), which are noted and never put back.
These are a database's `-wal` and `-shm` files, which SQLite drops on a clean close, and the phone door's files and the inbox's address, which go when the app closes.
They also include the MCP servers' no-resources mark, another version's builds for other computers (`devices/builds/`), Google's earlier key file once Secrets holds its key (`integrations/secrets/`), and Secrets' run folders (`secrets/runs/`).

## Seeding the dev profile

The release and dev bundles keep separate folders, `infinitary` and `infinitary-dev` (`src/shared/userDataFolders.ts`), and nothing copies between them, so a new dev bundle starts on the welcome screen with no computers or accounts.
`--seed-dev-from-release` copies `devices/`, `accounts/` and `auth/` from the release folder into the dev folder, each only when the dev folder has none of its own, and says which it kept.
It never overwrites.
To take the release's copies over a dev folder that has its own, add `--seed-replace`: the dev folder's own entry is moved into the snapshot's `displaced/` folder first, so nothing is deleted and it can be moved back.
On this Mac the dev profile already has `accounts/` and `auth/`, so `--seed-dev-from-release --seed-replace` is what brings the release's accounts over.
The dev app then holds the same first-mate key and sign-ins as the release app, and the two share that identity.

## What can reset a profile

Reading the build and start paths found one thing that deletes a profile's saved data: Reset Infinitary (`docs/reset.md`), which only the window's page can start and which asks the system's own confirmation first.
The rest does not:

- `electron-builder*.yml` and the afterPack and signing hooks name no data folder, and the Windows uninstaller sets `deleteAppDataOnUninstall: false`; `tests/rebuild.test.ts` holds both.
- The one-time move copies a Firstmate 3000 folder into the new one and marks the older one retired, never removing it (`docs/saved-data-compatibility.md`).
- `runFlavor` decides which folder a bundle opens from its stamped `package.json`, and an unreadable stamp reads as the release, so a bundle can open the wrong folder but never clears one.
- The Infinitary could not start screen resets only when the person chooses it.

So an empty dev profile after a rebuild is the folders being separate, which the seed above answers; nothing in the build clears it.

## Switching between two builds

`scripts/rebuild.sh` installs into `/Applications` for a person and refuses while the app is open.
A Mac that runs a fork build from a folder under `~/Library/Application Support/infinitary/work` (the run agent and the work agent launched from a build kept there) never replaces it that way:
a `mv` or `ditto` onto a running bundle crashes the run agent at its next helper launch,
because Electron aborts when a utility process starts from a path that moved,
and leaves a partial bundle (FORK-168).
`scripts/app-switch.sh` keeps the builds side by side instead,
each in a folder of its own,
v1 the running one and v2 the new one,
one running at a time on the same data folder,
and switches by folder:
it writes v2's folder into the run and work jobs' files as the program they start.
No bundle is renamed,
written or deleted by a switch,
so whatever still runs from v1's folder,
such as a load run or a git cleanup,
goes on there,
and a helper it starts later comes from its own build.
Both bundles always stay: `app-switch.sh` never deletes a bundle, a snapshot or a log, and removing an old one waits for the captain's word, which the nightly home install has (below).
The builds live in a side folder,
`app-side` beside the app folder,
never in the app folder:
the run agent deletes every other `.app` beside the recorded copy each time it starts (`retireStrays` in `src/core/helper/background.ts`),
and a bundle kept there would be gone at the next start.
That clean-up leaves a bundle alone while a process runs from it, which is one whose command line names a path inside it (`folderRuns`, `src/core/helper/fork_runsFrom.ts`).
`Infinitary.app` in the app folder is the build a Mac ran before its first switch by folder; it stays there like any other build and is a way back.

```
scripts/app-switch.sh install <bundle.app>
scripts/app-switch.sh verify <bundle.app>
scripts/app-switch.sh facts <bundle.app>
scripts/app-switch.sh switch <bundle.app> [--detach] [--dry-run] [--min-gap <duration>] [--force] [--wait-hold]
scripts/app-switch.sh rollback [--detach] [--wait-hold]
scripts/app-switch.sh live
scripts/app-switch.sh status
scripts/app-switch.sh hold set <from> <to> <zone> | show | clear
scripts/app-switch.sh fix add <name> <commit>... | remove <name> | list
```

`--repo` is resolved to its physical path, so a linked checkout runs `verify-local-codesign.mjs` and `saved-data-facts.mjs` as a real one does: both helpers compare real paths before running their main, and `verify` fails a signing helper that exits without printing a result for the bundle, since a check that ran nothing proves nothing (FORK-658).
`--app-dir`,
`--side-dir`,
`--data-dir` and `--repo` name the folder holding the switch's records and `Infinitary.app`,
the folder holding every other bundle,
the data folder and the checkout whose scripts verify a bundle;
they default to this Mac's real ones.
The other options (`--run-label`, `--work-label`, `--launchctl`, `--open`, `--codesign`, `--verify-codesign`, `--facts`, `--probe` and the timeouts) exist for a rehearsal on stand-ins, which is how `tests/app-switch.test.ts` runs it, under a scratch home with stand-in agent labels.
`--rehearse-timeout <seconds>` is how long the new bundle's data rehearsal may take ("The data rehearsal" below), 300 unless named.
Every switch stops the running app,
so `switch` is for one batch of work at a time,
not every build:
`install` and `verify` touch nothing that runs and can run as often as needed,
while `switch` is refused within `--min-gap` of the last switch ("The gap between switches").

### Which build is live

The live build is the one the jobs start from, and `live` prints its folder alone, for a script to read.
It is the folder launchd starts the run job from,
else the work job,
when that program is the main program of a build in the app or side folder;
else the folder the last switch pointed the jobs at,
which `.switch/live` in the app folder links to;
else `Infinitary.app` in the app folder.
The script asks launchd first because the app writes a job's file without this script:
when its home updates a computer that runs work,
the copy it keeps goes to `Infinitary.app` in the app folder and the work job starts from there (`docs/helper.md`).
`scripts/fork-home-install.sh` and `scripts/app-hotfix.sh` read the running build through `live`.
`scripts/fleet-upgrade.sh` repeats the rule in the part it sends to each Mac, where no checkout's scripts are chosen yet, and the app repeats it for a window, since a packaged build carries no script.
A program outside the app can read the live build's files through `.switch/live`, which each switch replaces in one step.

A window writes the run job's file anew when it starts the run itself, naming the program it is (`docs/run.md`, "The window starts it").
On a Mac where a switch has run,
a window that is another build's names the live build's program instead (`startsLiveBuild`,
`src/core/helper/fork_liveBuild.ts`),
so a window opened from an older folder does not point the job back at that older build.
It reads the live build before each start and each change of Start at login, since a switch can run while the window is open.
It shows that older build's window beside the live run; `switch` quits every build's window before it stops the agents and reopens the live build's.
A build from before this rule has no such check: its window, opened while no run is going, points the run job at its own folder, which `live` then reports and the next `switch` puts right.

### What the other Macs are sent

A home sends its own app to the Macs that run work for it,
when they update and when one is added,
and it packs the folder it runs from,
which after a switch is `Infinitary-<version>.app`.
It sends that folder as `Infinitary.app` all the same (`sentUnderAppName`,
`src/core/devices/fork_sentAppName.ts`),
over the connection and over SSH alike,
since a Mac keeps only an app of the name it kept before (`docs/helper.md`, "Updated by its home"),
and the script an SSH update or add runs there starts the program the folder is named after.
A folder that already carries an app's own name, such as `Infinitary Dev.app`, is sent as it is called.
Only the top folder's name changes on the way:
every file and link inside goes as it is,
so the signature holds.
The name is changed by the home,
so a Mac still on an older build takes the update too.
A home on a build from before this rule,
once switched to a versioned folder,
is refused by every Mac with "The home sent another app than the one kept here, so nothing changed.",
until it runs a newer build.

### Install

`install` verifies the source, copies it with `ditto` to a hidden `.Infinitary-<version>.app.incoming-<time>` in the side folder, verifies the copy, then renames it to `Infinitary-<version>.app` there (`-2`, `-3` when that name is taken) in one step, so a bundle under its own name is always complete.
`<version>` is the full build version from the bundle's `self-map.json` (`0.8.19+20261218.1430`), or Info.plist's numeric one without it.
It never writes into a bundle that is there or into the app folder, and refuses to install the running bundle onto itself.

### Verify

`verify` checks, and `install` and `switch` refuse a bundle that fails any of:

- `Contents/Info.plist` is a valid property list naming an executable that exists, a version and a build.
- `Electron Framework.framework` holds its binary and its `Info.plist`: the shape a copy that stopped half way lacks.
- Every `*Helper*.app` in `Contents/Frameworks` (and at least one) has its executable and the same build as the app, each printed with its version.
- `codesign --verify --deep --strict` passes.
- `scripts/verify-local-codesign.mjs --packaged <bundle>` passes: the bundle carries this Mac's local code identity or its Apple team's (`docs/local-code-signing.md`).

### What it says about saved data

`facts` (and `install` and `switch`) say in one sentence whether the bundle being switched to changes the saved data, naming it and the running bundle by role and version.
`scripts/saved-data-facts.mjs` reads the new bundle's embedded database and knowledge-collection migration counts and its `PERSISTED_FORMAT_REVISION` from the source commit named in the bundle's `Resources/self-map.json`, through the checkout's git history, since a built bundle holds no readable list; it reads the record's own `schema_migrations` from a private copy of each database and the `saved-data-format.json` marker.
It compares it with the running bundle's own build the same way, and writes nothing in the data folder (`docs/saved-data-compatibility.md`).
The verdict is one of:

- `same`: the running bundle can still open the data after the new one has run.
- `changes`:
  the new bundle migrates the database or advances the format,
  so once it has run,
  the running bundle refuses to open the data;
  going back then means restoring the copy the switch takes first (see Switch),
  not just pointing the jobs back at the old bundle.
- `refuses`: the record is already newer than the bundle reads (a rollback after v2 migrated, say); `switch` refuses and prints why.
- `unknown`: a commit is not in the checkout or a database is unreadable; `switch` refuses unless `--accept-unknown-format`.

### Switch

`switch <bundle>` runs, in order:

1. It refuses a bundle that is not in the side folder (`Infinitary.app` in the app folder is the one other target),
   and refuses unless every loaded agent's `program` (from `launchctl print`) is the main program of a build in the app or side folder.
   A `switch` or `rollback` inside the hold ("The hold" below), and a `switch` within `--min-gap` of the last finished one, are refused next, before anything is verified, so a `--dry-run` there is refused too; `--force` skips the gap check and never the hold ("The gap between switches" below).
   Then it verifies the bundle, refuses one that lacks a fix the Mac keeps ("Fixes the Mac must keep" below; `rollback` is exempt and names the fix that goes away), and prints the saved-data sentence and the plan (`--dry-run` stops here).
2. It refuses to run inside the app's own process tree, which it stops: a shell that descends from a process of any bundle in the app or side folder exits with status 2.
   Every switch and rollback then runs as its own one-shot launchd job, `com.getinfinitary.infinitary.app-switch.<time>-<pid>`, from a copy of the script, with this shell's `PATH`, so it outlives the shell that asked.
   Run by hand,
   the command follows the job's log until `result.json` appears under `<app-dir>/.switch/<time>-<pid>/`,
   waits for the job to let go of its lock and unload itself,
   prints the rest of the log and the path of the result file,
   and exits with the result's status:
   0 `switched`,
   3 `rolled-back`,
   2 `refused`,
   1 `failed`.
   A refusal before the job starts exits 1 for an agent that starts a program outside the two folders,
   a bundle that fails verification or a `refuses` or `unknown` saved-data verdict,
   1 for a bundle that lacks a kept fix,
   and 2 for a wrong target,
   a switch or rollback inside the hold,
   a switch within `--min-gap`,
   a shell inside the app or a bad option,
   such as a `--min-gap` that is not a duration.
   From a shell inside the app, `--detach` starts the job, prints where `switch.log` and `result.json` will be and returns with status 0, so a refusal inside the job reaches that shell only through `result.json`.
   The job writes its result for a refusal too, and unloads itself as its last act.
3. Before it stops anything, and after the hold has ended when `--wait-hold` waited for it ("The hold" below), the job reads the hold again.
   A load run never holds a switch back:
   an `infinitary-load-run` or `infinitary-load-supervisor` process started from the running build's folder,
   as every declared heavy run is (`docs/heavy-runs.md`),
   outlives the agents' stop and goes on running from that folder,
   which no step below touches.
   `--wait-idle <seconds>`, which once waited for such runs to end, is still accepted and waits for nothing.
   `--hold-runs 0` is still accepted too:
   no switch waits for a run,
   so none asks a load line to start no new one (`docs/heavy-runs.md`,
   "An app switch").
4. Still before it stops anything, the bundle being switched to opens and migrates a private copy of the record with its own code ("The data rehearsal" below).
   A bundle that cannot, or whose rehearsal does not end in time, ends the job `refused`, exit status 2, with nothing stopped and the reason in `result.json`.
5. It quits the window of every build in the two folders (`SIGTERM`,
   which the app turns into its normal quit),
   `launchctl bootout`s the run and work agents,
   remembering each one's plist,
   and waits until the app's own programs have left the running build's folder:
   every process whose command line starts inside it,
   except a load run and its supervisor and the two leftovers below.
   Once those programs are gone it settles what the agents left there, and goes on:
   - Electron's crash reporter (`chrome_crashpad_handler`),
     which stays alive as long as any program that inherited its crash port does,
     such as a server a task left running:
     the script ends it, with `SIGTERM` and after 5 seconds `SIGKILL`.
     The program that held it goes on.
   - Git's cleanup of a repository,
     `git maintenance run` as the app or a commit starts it, and the `gc`, `repack`, `prune` and other git commands under it:
     the script leaves it running from that folder until it finishes.
     A git stopped part way can leave a lock that fails later cleanups (`src/core/workspace/gitLeftOverLocks.ts`),
     and git's own locks keep the next build's cleanup of the same repository out meanwhile.

   `switch.log` names the process ids of both.
   Any other git command of the app's is waited for like the rest of its programs.
   A window that will not quit within the quit timeout,
   or one of the app's own programs that outlives the stop timeout,
   stops the switch before any job's file is written and puts back what it stopped in the order below:
   the agents first,
   then,
   once v1 answers,
   the window if it had quit.
6. When the verdict is `changes`,
   it first copies `firstmate.db` with its write-ahead log,
   the `knowledge` folder and `saved-data-format.json` into `data-backup` in the switch's run folder,
   with the app stopped and before any job's file is written,
   as a clone where the volume allows;
   a copy that fails stops the switch there and puts back what it stopped the same way.
   `result.json` names the copy in `dataBackup`; restoring it is the person's step.
   In the data folder the script writes only the run job's own file, `run-agent.plist`, as the next lines say.
   It writes v2's own program, `<v2's folder>/Contents/MacOS/<its executable>`, into each job's file in the place of v1's: the first entry of `ProgramArguments` (and `Program`, where a file has one).
   Every other key stays as the app wrote it,
   the environment keys,
   the arguments,
   the log and the keep-alive rule among them,
   and a copy of each file as the switch found it is kept in `jobs/` in the run folder,
   readable by this user alone.
   The files are the one each loaded job came from,
   the run and work jobs' files in `~/Library/LaunchAgents`,
   which launchd reads at login,
   and `run-agent.plist` in the data folder:
   one that is not loaded is written too,
   so the next login does not start the build the switch left.
   A file whose program is not a build in the two folders is left alone.
   It then links `.switch/live` to v2's folder.
7. It starts the agents again (`launchctl bootstrap` of the same plists,
   which now name v2's folder) and waits for v2 to answer:
   `<v2's folder>/Contents/MacOS/Infinitary status --json` reporting `"running":true` twice in a row,
   within `--answer-timeout` (120 seconds).
   The `bootout` of step 5 and this `bootstrap` load each job anew,
   so launchd holds no code requirement made from the build an earlier load found at the job's program,
   the pin a login leaves on an agent it loads.
8. Only once v2 answers does it reopen the window,
   from v2's folder,
   and only if a window was open:
   a window opened while the run agent still starts takes over the home and leaves the run agent unloaded.
9. If an agent does not start from v2,
   or v2 does not answer,
   it runs the same switch the other way,
   once,
   in the same order (v1's agents,
   v1's answer,
   then the window),
   putting each job's file back byte for byte from its copy,
   and reports `rolled-back` with exit status 3.
   When v1 does not answer either, the window stays closed and the result's note says v1 did not answer.
   The reverse never reverses.
   When the reverse itself cannot stop v2 or write a job's file, the state is `failed` and says the jobs still start from v2's folder.

The result file records `state` (`switched`,
`rolled-back`,
`failed` or `refused`),
the reason,
both bundles (`from` and `to`),
the folder the jobs start from when it ends (`liveBundle`),
the saved-data sentence,
how the data rehearsal went with the time it took (`dataRehearsal`) and whether the window was open.
A rolled-back result also says if v1 now refuses the data because v2 changed it before it stopped answering.
`status` prints the last result.
`rollback` reads every run's `result.json` under `.switch/` and goes back to the bundle replaced by the newest run that left its new bundle live (`replacedBundle`,
the folder that build ran from):
a `switched` one,
or a `failed` one whose switch back could not stop v2 or write a job's file,
which records in `answered` that v2 did not answer.
Any other run in between (`refused`, `rolled-back`, or `failed` with v1 still live) replaced nothing, so it never hides what `rollback` undoes.
When that bundle is no longer where the run recorded it, `rollback` refuses with exit status 1 and names it, and never falls back to an older one.
A run whose folder has a `switch.log` and no `result.json` was cut off, perhaps after it pointed the jobs at v2, so the build it replaced is not recorded.
When such a run is newer than the one `rollback` would undo,
or no run is recorded,
`rollback` refuses with exit status 1,
names the run's folder,
quotes the last line of its log that says where it pointed the jobs and says how to go back by name.
A switch still under way has no `result.json` either: `rollback` then refuses with exit status 2 and says to wait for it.
An older run that was cut off changes nothing, so `rollback` works again after the next switch that leaves its new bundle live.
A record from before switches went by folder reads the same way: its `replacedBundle` is the side-folder name v1 was renamed to, which is the folder that build still has.

### The data rehearsal

Before a switch or a rollback stops anything,
the bundle being switched to opens and migrates a private copy of the record with its own code,
so a build that cannot open or migrate the data is refused while the running build still serves.
The one-shot job runs it once it has read the hold, through `scripts/fork_data-rehearsal.sh`.
The job carries its own copy of that script beside its copy of `app-switch.sh`, taken when the job was made, so a checkout that moves while the job waits out the hold changes neither.

The script makes `data-rehearsal` in the switch's run folder and copies into it `firstmate.db` with its write-ahead log,
the knowledge collection (`knowledge/knowledge.db` with its log) and `saved-data-format.json`,
as clones where the volume allows,
so a database of gigabytes costs milliseconds and no space until a migration rewrites it.
It removes that folder when the rehearsal ends, however it ends.
The running app keeps writing meanwhile, and nothing is locked or stopped for the copy.
SQLite writes a database's own file only when it folds its log in,
and the log only grows between folds,
so a copy during which the database's file was written is taken again,
up to five times,
and the copy is otherwise whole up to the log's last full commit.

It then starts the bundle's own program on the copy, with Chromium's own files and the program's temporary files inside the scratch folder too:

```
<bundle>/Contents/MacOS/Infinitary --user-data-dir=<scratch>/profile status --fork-rehearse-data <scratch>/copy
```

That start (`src/main/fork_rehearseData.ts`) runs the saved-data check,
opens the database as a start opens it,
with every pending migration,
then opens the knowledge collection,
and prints one JSON line:
the newest migration each store recorded before and after,
or the step that failed (`copy`,
`format`,
`history`,
`database` or `knowledge`) and why.
It is the open alone.
A full start on a copy is refused as a design: the record names real project folders, working copies and sign-ins, so a core started on a copy would act on them.
The mode builds no service, so it starts no scheduler, boot recovery, workspace sweep, connection or session and reads no sign-in, and Electron never becomes ready.
It never opens the real data folder or takes its lock:
it opens only a folder that holds the script's mark (`fork-data-rehearsal.json`) and nothing but a record's files,
each a plain file with one name,
and refuses the data folder its own start would open.
The word rides `status` because that command already runs from the Mac app's background file,
and a build from before the rehearsal answers a `status` option it does not know with its usage and ends,
where any other first word would open that build's window.

What the switch does with the answer:

- **Passed:**
  the switch goes on,
  and `dataRehearsal` in `result.json` says so with the time and each store's migrations,
  such as `passed in 2.4s: the new build opened and migrated a copy of the record; the database went from 412 to 415 migrations and the knowledge collection stayed at 9 migrations`.
- **Not rehearsed:**
  a bundle built before the rehearsal existed,
  one whose `Resources/self-source` lacks `src/main/fork_rehearseData.ts`,
  is never started,
  and the switch goes on as it did before;
  this is what lets a rollback return to such a build.
- **Failed:** the build said which step failed, ended with no answer, or did not end within `--rehearse-timeout` (300 seconds unless named), after which its process is ended.
  The job ends `refused`, exit status 2, with nothing stopped, and `reason` and `dataRehearsal` say why.
- **Could not be made:** a copy that failed, or a checkout without the script, refuses the switch the same way.

The saved-data verdict ("What it says about saved data") and the copy a `changes` switch takes (step 6) are as they were:
the verdict still decides whether a copy is kept for going back,
and that copy is still taken with the app stopped.
The automatic switch back inside a running switch never rehearses.

The time the rehearsal adds is in `dataRehearsal` and in `switch.log` for every run.
On a 1.9 GB record with one pending migration it takes about a second,
0.7 to 1.6 seconds on an M1 Mac Studio:
the copy is a clone and takes under a tenth of a second,
and the rest is the program's start and the open.
A migration that rewrites a large table adds its own time, which that run's `dataRehearsal` names.

`tests/app-switch.test.ts` runs the cases of `tests/helpers/fork_dataRehearsalCases.ts`:
the switch with stand-in builds,
one that cannot migrate the copy,
one that can,
one from before the rehearsal and one that never ends,
and the script itself on a record a running app holds open,
with the build's own open as the program.
`src/main/fork_rehearseData.test.ts` holds the mode's own steps and the folders it refuses.

### The gap between switches

`switch` refuses within `--min-gap` of the last finished switch, with exit status 2 and a message naming the gap and `--force`.
The gap is two hours unless `--min-gap` names another: a number of seconds, or a number followed by `s`, `m` or `h` (`90s`, `30m`, `2h`); `0` turns it off.
It counts from `.switch/last-finished` in the app folder, which every switch or rollback job touches when it ends `switched`, `rolled-back` or `failed`; a `refused` one, which stopped nothing, leaves it alone.
`--force` skips the gap, for a hotfix.
`rollback` is never held back by the gap, but `switch Infinitary-<older version>.app` is (below).

### Rolling back by hand

The switch is symmetric:
`switch Infinitary-<older version>.app` points the jobs back,
and `rollback` names the bundle the last switch replaced for you,
also when that switch ended `failed` with v2 still live.
Both go through the same verification, saved-data check, hold and data rehearsal, so a rollback after v2 changed the format is refused with the reason, not started.
Only `rollback` skips the gap and the kept fixes: `switch` back to the older bundle within `--min-gap` of the last switch needs `--force`, and is refused when the older build lacks a kept fix.
A `failed` switch that left v2 live prints `rollback` as the way back, which is exempt from the kept fixes; a `rollback` refused for a run that was cut off prints `switch ... --force` by name and says to take a kept fix that build lacks off first with `fix remove <name>`.
When a switch ends `failed` with v2 still live,
first end by process id what still runs from v2's folder (that run's `switch.log` lists what did not stop);
otherwise `switch` and `rollback` wait for the same processes again and end `failed` with no job's file written.
Leave the run and work agents loaded: launchd restarts an agent whose process is ended, both commands stop the loaded agents themselves, and neither starts an agent it did not find loaded, so after a `launchctl bootout` by hand the older build never answers.

### The hold

`.switch/hold` in the app folder holds the daily hours in which no switch starts and the time zone they are read in; no file means no hold.
`hold set <from> <to> <zone>` writes it (`hold set 01:00 06:30 America/Los_Angeles`; the zone must be one the Mac knows), `hold show` prints it and `hold clear` removes it.
A `switch` or a `rollback` started by hand is refused with exit status 2 from 5 minutes before the hold's start until its end, naming the hours and how long is left.
`--wait-hold` waits for the end instead and starts then: after the shell's own checks pass, the one-shot job does the waiting, so it survives the shell that asked and a crewmate's shell inside the home.
`--force` never skips the hold: it skips only the gap between switches.
The one-shot job reads the hold itself before it stops anything:
inside it,
it ends `refused` with nothing stopped,
or with `--wait-hold` waits for the end;
the automatic switch back inside a running switch never reads it,
so a switch that started outside the hold always returns to v1 when v2 does not answer.
Hours that leave less than 5 minutes of the day free are refused, since the hold would wrap onto itself.
A hold file that cannot be read refuses the switch rather than letting it by.
`--now <epoch>` sets the clock the hold reads, advancing in real time from there, and is handed on to the job, for a rehearsal.

### Fixes the Mac must keep

`.switch/fixes` lists each fix the Mac must keep, one line `<name>: <commit> <commit>...`, written by `fix add <name> <commit>...` (a name already kept gains the commits, which is how the squash commit on fork main joins the hotfix build's commit once the fix merges), `fix remove <name>` and `fix list`; a name holds letters, digits, dashes and underscores only, since it is matched in the file as text.
`switch` reads the commit named in the bundle's `Resources/self-map.json` and refuses, with exit status 1 and the fix's name, a bundle whose commit descends from none of a fix's commits (`git merge-base --is-ancestor` in the checkout, equal counting as descended).
A commit of a fix that the checkout does not know is skipped, so a squash commit recorded before it was fetched never refuses a bundle that carries the fix by another commit.
A bundle's own commit that the checkout does not know, or a bundle that names none, is refused too, since it cannot be shown to carry the fixes; fetch the commit into `--repo` first.
With no fix kept there is no check.
`--force` does not skip it.
`rollback` is exempt, and says which fix goes away with the bundle it returns to.
Going back to an older bundle by name with `switch` is not exempt.

### Restoring the copy

The copy is a restore point for the person to use; the script never restores it.
Copying its files back as they stand is unsafe while an agent is loaded, because launchd can reopen the database mid-copy, and a `-wal` file that v2 left beside a database the copy lacks one for is replayed onto the restored database, bringing back the migration the older bundle refuses.
So a restore is: boot out both agents; delete the data folder's `firstmate.db`, `firstmate.db-wal` and `firstmate.db-shm`, then copy in `firstmate.db` and whichever of its `-wal` and `-shm` the copy holds; do the same for `knowledge/` (delete the folder's `knowledge.db`, `knowledge.db-wal` and `knowledge.db-shm`, then copy in the copy's); replace `saved-data-format.json`; then bootstrap the agents.
A `-wal` or `-shm` left from v2 beside a restored database is the hazard: SQLite would replay v2's log onto it.

### What a crewmate does

A crewmate runs inside the app being replaced, so the script refuses its plain `switch`: it installs with `install` (which touches nothing running) and starts the switch with `--detach`, then reads `result.json` on a later turn.
Every task's declared heavy runs are load runs in the running build's folder,
which go on through the switch;
a switch within `--min-gap` of the last one,
or inside the hold unless `--wait-hold` leaves the wait to the job,
is refused at once,
before any job starts.
Replacing the running app on a Mac still follows the captain's direction for that Mac; this script is the only procedure it permits.
Once `result.json` reads switched, it publishes the build's release ("Publishing a fork build's release").

## A fork build's release

A fork build gets a release on the fork's own GitHub repository when a switch makes it a Mac's running build, so its number can be looked up there.
The release number is the build's full version (docs/alpha.md, "Fork versions"): the tag is `v` and that version (`v0.8.20+20261221.2350`), at the commit the bundle's `self-map.json` names, and the notes list what the build adds to upstream.

```
node scripts/fork-release.mjs <bundle.app> [--db <firstmate.db>] [--project <key>]
```

prints the body of GitHub's create-release request, read from the bundle itself; send it to the fork's `POST /repos/{owner}/{repo}/releases`, for example by piping it to `gh api repos/{owner}/{repo}/releases --input -`.
It reads the version from the packaged `package.json`, as the app does, and refuses a bundle that is not a fork build by the release gate's rules (`scripts/verify-fork-release.mjs`), printing each reason and no request.
`scripts/fork-publish-release.mjs` sends it ("Publishing a fork build's release"); a crewmate runs it once a switch reads switched.
Nothing runs it on its own, so a build switched in without this step has no release until someone sends it.
An older pinned tag cut by `fork-home-install.sh --branch <tag>` is never switched in;
its bundle in the side folder gets its release from `node scripts/fork-publish-release.mjs <that bundle>`,
a line the script prints.
Every Mac that builds one version builds it from the same commit ("Upgrading the whole fleet"), so a version gets one release, and GitHub refuses a second release for a tag that has one.
A tag that already exists without a release keeps its own commit whatever the request names, so read the release's tag back to check its commit.
GitHub also refuses a commit the fork's repository does not hold, such as a hotfix commit that was never pushed: push it first.
The release carries no download, since a fork build is signed by the Mac that builds it.
The release's title names the fork project's release stage when the home's project map holds one (`Infinitary fork 0.8.23+20261230.1218 (Alpha 1)`):
both release scripts read the saved map read-only through `scripts/fork_release-stage.ts` (`docs/project-stages.md`, "The stage"),
and the title stays plain,
with no error,
while no stage is reached, the Project map setting is off or the map cannot be read.
The stage is computed, never typed: `--db` and `--project` point the scripts at another home or project (default: this Mac's home and the project key `FORK`).

### Publishing a fork build's release

```
node scripts/fork-publish-release.mjs <bundle.app> [--repo <checkout>] [--remote <name>] [--fork <owner/repo>] [--phone-record <file>] [--db <firstmate.db>] [--project <key>]
```

is one idempotent step,
run in a crewmate's shell (it needs the task's `infinitary-forge-axi`) once a switch's `result.json` reads `switched`,
on the running bundle (the folder `scripts/app-switch.sh live` prints),
or on a pinned tag's bundle in the side folder that was installed beside and never switched to.
It reads the bundle's `self-map.json` through `fork-release.mjs`, then asks the fork (`trillium/infinitary-apps` unless `--fork` names another) for the release `v<version>`:

1. **A release exists:** it prints so and exits 0, sending and pushing nothing.
2. **No release, and the tag names another commit** than the bundle's (an annotated tag is followed to its commit): it exits 1 naming both commits, and sends nothing.
3. **No release and no tag:** if the fork lacks the build's commit (a hotfix's, never pushed), it pushes the commit from the checkout as the branch `release-build/<version>`; a commit neither the fork nor the checkout holds is refused.
   The app's git endpoint refuses every crewmate push to `refs/tags/`, so the tag is never pushed.
4. **Then** it sends `fork-release.mjs`'s create-release request, which makes the tag at the build's commit, and reads the tag back to check its commit.
   A `422` because a concurrent run made the release first counts as present; any other answer, including a write the app holds for the captain's click, is refused with the forge tool's own words.

The notes gain an "iPhone alpha" line naming the alpha the iPhone job installed last when `.switch/phone-install.json` in the app folder (or `--phone-record`) holds a JSON record with a `version` (and optionally `commit` and `installedAt`); no record or an unreadable one adds no line.
The job that rebuilds the alpha writes that record after each install (`docs/ios.md`, "The alpha rebuilds itself after a merge").

GitHub is reached only through the running crew task's own sign-in: the reads, the release and the branch push go through `infinitary-forge-axi` and the checkout's own remote (`--forge` names another forge command, which is how `tests/fork-publish-release.test.ts` answers with stand-in GitHub answers on a scratch repository that refuses tag pushes), so no token is stored on the Mac.
The captain's approval of publishing these releases on the public fork covers each send, with no card.
`--allowance` names a kept yes for the forge write when one is needed.

## The hotfix lane

A reviewed fix for a live outage reaches the affected Mac in about 45 minutes by building the running bundle's own commit plus the fix, not fork main.
This is a rule for the fork's own Macs, not an app change.
It exists because main can sit behind the Mac's saved data: a build with fewer migrations than the data holds refuses it, so a build from main may not open the Mac's data at all, while the running commit plus the fix stays at the data's own count.
Main's checks can also fail for hours, and a live proof waiting for a yes holds the merge.

### What counts as a live outage

The first mate names it, and only when a home or a work computer is freezing, crashing or out of reach because of the defect the fix removes.
A slow feature, a wrong word or a defect with a workaround is not one: it follows the ordinary lane and the switch for the next batch.

### The lane

1. **At review pass** three things start together, with no wait between them: the pull request, rebased on main, opened with its live proof pending; `scripts/app-hotfix.sh --name <fix> <commit>...` under `infinitary-load-axi run`, which builds the running commit plus the fix and installs it beside ("The script" below); and the live proof, in separate copies of the app built from that hotfix build's code, on test data, with no sign-in, no plan allowance and no cost.
   The proof runs on the hotfix build, not on the main-based pull request, because the hotfix build is the code the Mac gets.
   The standing yes covers that proof for a live outage on the fork, so no card asks again.
   If the app refuses a pull request whose proof is pending, push at review pass so the checks run, and open the pull request once the proof is accepted.
2. **The reviewer also reads the difference** between the pull request's fix and the hotfix build's version of it, which differ when a conflict was resolved by hand.
3. **No merge before the proof is accepted.**
   The pull request merges at green after that, never before.
4. **The switch** starts once the proof is accepted, with the command the script printed.
   `--detach` runs it from a crewmate's shell, `--wait-hold` starts it at 6:30 AM when it falls in the hold, and `--force` skips the gap between switches.
   Nothing here switches by itself, and a switch that was refused or rolled back leaves the Mac on its running build with the fix installed beside.
   Work computers need no separate install: the app sends them the home's newer build.
5. **If the proof rejects the build,** the fix is already on the kept list, where `switch` would accept that build and refuse every other build without it, the nightly install included.
   Run `fix remove <fix>` (the script prints the line), then build again under the same name once the fix is repaired.
6. **After the merge** the squash commit on main joins the fix: `scripts/app-switch.sh fix add <fix> <merge commit>`.
   Until then only the hotfix tree's commit counts, so a later build from main that lacks the fix is refused by `switch` ("Fixes the Mac must keep"); once the merge commit is added, main's builds carry it and pass.
   `fix remove <fix>` retires it when the Mac no longer needs the guard.
7. **Answers on record.**
   The proof's standing yes is for live outages on the fork only and is limited to separate copies, test data, no sign-ins, no plan allowance and no cost.
   If the home stops answering during the hold, a ready fix switches in at 6:30 AM, when the hold ends, not before.
   The nightly install's switch starts at 6:30 AM, outside the hold, not at 2:00 AM; its build may start earlier ("The nightly home install").

The packaging run signs with this Mac's real material (`docs/local-code-signing.md`), so whoever runs the script, the script itself checks nothing here, runs it only where the captain's standing direction for that Mac covers fork builds and installs, and asks first elsewhere.

### The script

```
scripts/app-hotfix.sh --name <fix> <commit>... [--version <X.Y.Z+YYYYMMDD.HHMM>]
```

It reads the running bundle's commit and version from `Contents/Resources/self-map.json` in the folder `app-switch.sh live` prints,
makes a temporary worktree at that commit and cherry-picks each named commit onto it (`-x`,
in the order given).
A commit that does not apply cleanly stops it with exit status 3 and the conflicting files named, and the worktree is removed: the builder resolves it by hand, the reviewer compares the resolution with the approved fix, and the resolved commits go back in by running the script again with them named.
A commit already in the running bundle's history, or a merge commit, is refused, and any other failure of git stops it with git's own message.

It then asks `scripts/app-switch.sh facts` (which runs `scripts/saved-data-facts.mjs`) about the result before it builds, and again about the built bundle, and goes on only for `same`.
Any other verdict stops it with exit status 4 and says the captain must be asked: a fix that changes saved data is not built by this lane.

It names the build `X.Y.Z+YYYYMMDD.HHMM`, the running bundle's upstream version and this computer's date and 24-hour time (`docs/alpha.md`, "Fork versions"; `--version` names one), and refuses a name that would not be newer than a build of that upstream version already in the app or side folder.
It builds it with the steps in the header of `electron-builder.fork.yml` and the fork's sign hook, stopping at the first step that fails, runs `scripts/verify-fork-release.mjs artifact` on the packaged bundle, and installs it with `scripts/app-switch.sh install`.
If the header at the running commit no longer names the packaging step, it stops and the build is followed by hand.
The tree's last commit is then added to the Mac's kept list under `--name`: a bundle carries the fix only when it descends from that commit, and the commit sits under `refs/hotfix/<fix>-<version>` in the checkout so the switch can read it.
Last it prints the switch command, the `fix remove` line for a rejected proof and the `fix add` line for after the merge, each quoted to run as printed with every folder named, and exits; it never switches.

Exit status: 0 built and installed, 1 failed, 2 bad usage, 3 a commit did not apply, 4 the saved data would change.
`--app-dir`, `--side-dir`, `--data-dir` and `--repo` move the folders; `--build`, `--verify-release` and `--app-switch` stand in the build, the release check and the install for a rehearsal, which is how `tests/app-hotfix.test.ts` runs it on a scratch repository and home.

## The nightly home install

`scripts/fork-home-install.sh` brings the home's running build to fork main's newest commit, so each fork build reaches the home first and the app's own update carries it to every work computer.
It is a fork's tool, not the app's, and the first mate runs it as a recurring job on the home after the nightly upstream merge, under the captain's standing direction `d:fork-always-sign-and-install`: the signing with the local code-signing keychain through the fork's sign hook and the install by `app-switch.sh` need no consent card.

```
scripts/fork-home-install.sh [--check] [--accept-data-change]
```

In order, it:

1. reads the running bundle's source commit and version from `Contents/Resources/self-map.json` in the folder `app-switch.sh live` prints;
2. fetches the branch (`--remote` and `--branch`,
   default `origin main`;
   `--branch` may instead name a tag on the remote,
   a pinned release such as `pre-merge-2026-12-27`,
   whose commit is fetched) and compares:
   when the running commit already holds main,
   it prints one line saying the home runs fork main and exits 0,
   so the job stays quiet;
   a fetch that fails exits 1,
   never reads as current;
   `--check` stops here,
   deletes nothing and exits 10 when main is newer;
   a pinned tag is switched to only when it descends from the running commit:
   an older tag,
   or one on another line of history such as a hotfix's,
   is built,
   installed beside and left unswitched (the saved-data gate is skipped,
   since nothing opens the data,
   and the build is named by the upstream version in the tag's own `ios/Infinitary/UpstreamRelease.xcconfig`),
   and the script prints the `fork-publish-release.mjs` line and the `app-switch.sh switch` line for it;
   a tag at the running commit exits as current;
   a failed `ls-remote` exits 1;
3. asks `app-switch.sh facts` about main's saved data and goes on only for `same`; any other verdict exits 4: `changes` leaves the running build unable to open the data, and `--accept-data-change` is the yes for a later run, which the switch then backs up first, while `refuses` (the data is newer than main reads) and `unknown` (a fact could not be read) name their reason and are not helped by it;
4. builds main in a temporary worktree with the steps in the header of `electron-builder.fork.yml`, named `X.Y.Z+YYYYMMDD.HHMM` after the larger of the running version's and main's newest `v` tag's upstream version (`--core` and `--version` name another), runs `scripts/verify-fork-release.mjs artifact`, and installs it beside the running bundle with `app-switch.sh install`, which runs `codesign --verify --deep --strict` on the bundle and its copy; a bundle of main's commit already in the side folder is used without building again, so a switch that was refused is repeated by running the script again;
5. starts `app-switch.sh switch --detach --wait-hold`.

The replace,
the backup and the rollback are the switch's own ("Switch"):
the running bundle is never copied onto or renamed,
the old one stays in its folder as the backup,
only the program is written into the run agent's plist (so its environment keys stay,
and the script prints their names,
never their values),
the agents restart on the new build,
and they are pointed back at the old bundle when the new one does not answer within the answer timeout (120 seconds by default).
The switch runs as its own one-shot launchd job and stops the app that started the script, so the script returns once the job starts; read the outcome on a later turn with `app-switch.sh status`.
After a switch that answered, each run deletes the side-folder builds older than the one that switch replaced, as the captain chose on the review of this script: the backup, every newer build and any bundle whose commit a kept fix names stay, since each build is about 1.2 GB and one arrives each night main moves.
The running build stays whatever its age,
since a rollback leaves an older build running from the side folder,
and so does a build a process still runs from,
such as a load run started before the switch,
which the script names and a later night removes.
`Infinitary.app` in the app folder is never deleted by it.
`--wait-idle <seconds>` is still accepted from an older job line and waits for nothing.
The script itself never writes into the data folder (the switch it starts writes only the program into `run-agent.plist` there),
and it names a change to the saved data before anything installs.
The build is heavy: run it under `infinitary-load-axi run`.

### The job

The first mate sets the recurring job on the home, after the nightly upstream merge.
It follows the captain's window answer on FORK-159's card, run at 2:00 AM when the hold covers that time, and the captain's answer on the hotfix lane's card (6:30 AM, when the hold ends), so the build starts at 2:00 AM and the switch, which `--wait-hold` leaves to the one-shot job, starts at 6:30 AM, outside the hold.

Run the script from a working copy at fork main's newest commit: it builds main but checks and installs the result with its own checkout's scripts, so an older checkout can refuse a good build after the full build.
The script itself stays quiet when the home already runs fork main, so the job needs no check of its own first.
Each run starts by printing how the last switch ended when it was not `switched`, which the job reports: the switch outlives the script, and a rolled-back build of main's commit would otherwise be tried again every night unseen.
Exit status:
0 current or the switch started,
1 failed,
2 bad usage,
4 the saved data would change or cannot be read,
10 (`--check`) main is newer;
a pinned tag that is not newer exits 0 once its bundle is installed beside (`--check` exits 0 before building).
`--app-dir`, `--side-dir`, `--data-dir` and `--repo` move the folders; `--build`, `--verify-release` and `--app-switch` stand in the build, the release check and the switch for a rehearsal, which is how `tests/fork-home-install.test.ts` runs it on a scratch repository and home.
`scripts/app-hotfix.sh` and this script share one build chain, `scripts/fork-build-chain.sh`.

## Upgrading the whole fleet

`scripts/fleet-upgrade.sh` brings every Mac that runs a fork build to the newest fork version, or one Mac, with the two scripts above.
It is a fork's tool and part of how this fork's Macs are run, not of the app.
Running it is the consent for the signing, the build and the switch on every machine it names: it asks nothing, so a crewmate never runs it for real (the signing rule in `docs/local-code-signing.md`), and the person runs it from a shell outside `Infinitary.app`.

```
scripts/fleet-upgrade.sh --all [--version <fork version or commit>] [--dry-run]
scripts/fleet-upgrade.sh <machine> [--version <fork version or commit>] [--dry-run]
```

`<machine>` is a Tailscale short name, tailnet name or IP, found through `tailscale status`.
`--all` is every online Mac of the same Tailscale user, this one included, whose app folder holds a fork build; a Mac that cannot be reached, is offline or runs no fork build is reported and skipped, never a failure of the others.
`--dry-run` reads each machine and prints what it would do, and writes nothing.
`--checkout`,
`--remote` and `--user` name the source checkout on each Mac (default `$HOME/infinitary-apps`),
the git remote a missing commit is fetched from (default `origin`) and the ssh user;
`--force` goes to `app-switch.sh switch` ("The gap between switches"),
and `--wait-idle` is still accepted and passed on,
though a switch no longer waits for load runs.
The rehearsal options (`--ssh`,
`--tailscale`,
`--build-cmd`,
`--stamp-cmd`,
`--go`,
`--app-switch`) put stand-ins in the place of the real ones,
and `FLEET_UPGRADE_LAUNCHCTL` names a stand-in launchd,
which is how `tests/fleet-upgrade.test.ts` runs it.

The target is the newest fork build any Mac of the fleet runs,
the highest upstream version and then the latest built,
read from each live bundle's `Contents/Resources/self-map.json` (its version and the commit it was built from,
never Info.plist's);
the live bundle is the one in the folder the Mac's jobs start from ("Which build is live").
`--version` names another: a fork version a machine holds, or a commit, which takes `--as <version>` when no machine holds a bundle of it.
A Mac already on the target is skipped.
Every Mac that builds the target keeps its one name, so the same name is the same commit on each.

On each Mac that is not, the script sends itself over ssh and runs there, in order:

1. It makes the target commit a detached git worktree of the checkout under `~/infinitary-builds/<version>/src`, fetching the commit first when the checkout lacks it.
   The checkout's own files are left alone; a folder already there at another commit stops that Mac, and nothing is overwritten.
2. It builds with the chain in the header of `electron-builder.fork.yml` (`pnpm install`, the bundled Tailscale helper, `electron-vite build`, the self-source, `electron-builder` and `verify-local-codesign.mjs --packaged`), `INFINITARY_RELEASE_VERSION` set to the target version.
   The signing is the build's own, with that Mac's local identity: a bundle built elsewhere is never copied in.
   A Mac without the Go toolchain is given a built helper from another Mac that has one, found by the hash of the helper's sources (`sourceStamp` in `scripts/build-tailscale.ts`) and copied over ssh, so it needs no Go of its own; when no Mac holds one, that Mac is reported with the two ways out.
3. It checks the built bundle's `self-map.json` names the target version and commit, then `app-switch.sh install` and `app-switch.sh switch`, from that commit's own scripts and with the worktree as `--repo`.
   Nothing is written into a bundle or the app folder except by `app-switch.sh`, and no bundle is deleted: the replaced one stays in its folder.
   A build installed by an earlier run is switched to without building again, so a switch refused by the gap is repeated later by running the script again.

It prints one line per machine, `<machine>: <version before> -> <version after>: <result>`, with the versions read from `self-map.json` before and after.
A machine that fails prints why and where its full log is (`~/infinitary-builds/fleet-upgrade-logs/<time>/<machine>.log`), and the rest go on; the exit status is 1 when any failed, 0 otherwise.
A fork commit that no remote holds cannot be fetched by another Mac: push it to the fork's remote first.
