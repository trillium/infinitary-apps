# Fork CI and test gate fixes

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162)
- Commits: `81fd22ad2` `4e95ac94e` `5de13f60f` `9f74feec5` `de5951fe4` `1bb475368` `7bba73384` `a52e8fc56` `995920204` `e69a0c98c` `64455da0d` `d0f89c149` `4f2f52db7` `0cdb56f14` `baa85ff1f` `6735a842a` `54c0a13cd` `5d14adba6` `24fe9e2c8` `1ba99113c` `43c34b89f` `01f905e9e` `d5552ec46` `7a16fdf1e` `b0f0c14ac` `d6f5c4ad8` `58729470b` `77263d9c5` `4a36c2ec2` `728b83e29` `e29e6ab93` `53a625488` `0eef3d2fa` `a5abe55a1` `710ca4daa`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no
- Present in the tree: `.github/workflows/ci.yml` `scripts/limits-fork.ts` `tests/helpers/playwrightEngines.ts` `.github/actions/browser-chromium/action.yml` `.github/actions/browser-chromium/fork_bounded.mjs` `tests/fork_browser-chromium-action.test.ts` `scripts/fork_phone-simulator-cap.ts`

## What

When a test job a change reaches, a browser tests group, a requested sweep's unit tests or a journeys job fails, the `cancel-run` job in `ci.yml` cancels the run, and on a pull request also the same version's push run, so the journeys stop instead of running on. It runs on hosted Ubuntu and skips an outside contributor's pull request.

Linux journey jobs install Playwright's headless Chromium, and the Mac-only gate test lists only test files.

`pnpm check:changed` runs its release-notes step again when the branch's commits are not the ones its kept pass read: its pass keeps the commit HEAD was at as a second parent, so a pass that came before the branch's first commit no longer stands for the commit of the same files.

`docs/testing.md`'s latency check names a run by hand on a quiet Mac that draws on its own graphics card as the way to grade it, and says a `journeys.yml` or `verify.yml` request with `perf` on grades it on the wrong machine; the check's skip reason names the same run by hand.

`docs/testing.md`'s browser layer says a browser test file opens one window and its tests run in order in it, sharing its page, as many files hold several tests in one window.

Under a Node that bundles OpenSSL 4 or newer, the test workers start with `--openssl-config` naming `tests/helpers/certificateRequest.cnf`, so a TLS server lists OpenSSL 3.5's client-certificate signature algorithms and a Mac's own curl can join the tests' home. Node 24, which CI runs, gets no argument.

The person-word integration test starts its stand-in copies with Node's default type stripping and no `--experimental-transform-types`, so they run under Node 24 and Node 26 alike.

The release-notes test's fixture sets `GIT_ALLOW_BARE_ADD=1` on the git commands it runs in its scratch repository, so its `git add -A` passes a git guard on the search path that refuses a bare whole-tree add without that variable.

`workingTree` in scripts/rebase-recheck.ts, which `pnpm check:changed` and `pnpm test:repeats` read the working copy's tree through, sets `GIT_ALLOW_BARE_ADD=1` on its one `git add --all`, the add that stages a scratch copy of the index, so such a guard lets that add through and still refuses a bare add on a repository's own index. The rebase-recheck test's fixture sets the same variable on its own git commands, whose commits stage its whole scratch repository.

The fresh-home and phone-scene tests run the git their homes' boots chain at the test run's own priority (`tests/helpers/unclampedQos.ts`), and the fresh-home file waits for a boot that outlived its test before it takes its environment stubs off, so the next test starts with the HOME and Claude client it found.

A test's scratch folder takes the start count an app left beside it (`<folder>.start-attempts`) when the run removes the folder.

The phone journeys' checks that something never comes, panels-files' cancelled Show and homes' notification question asked once, hold their 3 seconds on the wall clock and read every half second (`staysAway` in PhoneWaits.swift).
The rest part's check that a tap on Got it while the reply types leaves the note in place holds its 2 seconds the same way (`phoneStaysUnsatisfied` on the button's absence).

The phone keyboard helper answers a key's readiness only from the app's newest keyboard-focus registration, so once a recreated window context's registration is read, a chord that context dropped fails before it is pressed.
It also reads backboardd's deferring rules for the app: a registration read before the app's newest rules answers only while those rules still route keyboard focus to its context, so a wait that begins after the app comes back to the front holds until the recreated context registers.

Every unit test file that mocks a module runs in `unit-isolated`, and the shared `pure` and `unit` projects refuse `vi.mock` and `vi.doMock`, naming the isolated list.

On a GitHub-hosted Linux runner, a job that passes `webkit: "true"` to `browser-chromium` restores WebKit's browser folder and its Ubuntu packages from one Actions cache keyed by the Playwright version and the runner image, restored before Chromium's install and saved once the WebKit install passed. A hit installs the saved packages without refreshing apt's index. Keep this at an upstream merge: a conflict in `.github/actions/browser-chromium/action.yml` keeps the restore before Chromium and the direct install on a hit.

A job that installs no WebKit on a GitHub-hosted Linux or Mac runner restores and saves Chromium's browser folder in an Actions cache keyed by the runner's system and the pinned Playwright version. Every install in `browser-chromium` is stopped at a limit so a stall fails the step instead of holding the job: Chromium's after 5 minutes, WebKit's and its packages' after 15, through `fork_bounded.mjs`, which signals the install's whole process group, and `sudo timeout` for apt.

The branch check runs `src/core/axi/connectorLauncher.test.ts` as a part of its own, on a machine no other test shares, past the parts the other tests a change reaches take. Each of those parts starts at most two integration files at once.

The three tests that install from a stand-in npm registry start the pinned pnpm itself: `tests/helpers/pinnedPnpm.ts` asks the computer's pnpm, with its own settings, for the file the pinned version runs from.

The installed-update fixtures reach `@electron/asar` through `app-builder-lib`, the package that depends on it, instead of the copy pnpm lifts.

The phone check's dealt jobs are stopped at 360 minutes, where they were 34 and, for job 1 of a check of several, 46: the rest, at least 314, is the wait for the phone Mac's simulator turn behind another project's check job, whose steps' limits add up to 210 minutes at most, and behind crew runs, which have no limit and measured 71 minutes at most. An undealt job keeps 345.
main.yml's `alpha` job runs only in the `infinitary-labs` owner (`github.repository_owner == 'infinitary-labs'`), so a fork main run that passes its checks no longer dispatches upstream's alpha cut through release.yml, which never passed on the fork. release.yml and its fork version gate are unchanged, so it can still be dispatched by hand.

The tall step diagram test installs Chromium's headless shell and WebKit into Playwright's cache before launching them, where they are missing, with the project's own Playwright and without its cleanup of other copies' browsers, and closes only a browser it launched.

`test-times.yml`'s daily run skips its job on the fork; a run started by hand still looks for a passed merge batch. The workflow is also disabled in the fork's Actions settings, and the `if` keeps it quiet if someone re-enables it.

The fork's journeys that start Playwright's Chromium beside the app (the web view, its sign-in, the daily lock, the phone's Update it card, the page screens, tool activity elsewhere, the log page and log on words) start it with TMPDIR at the run's chromium-temp folder (`chromiumLaunchOptions`), which upstream's global setup makes.

A merge batch's confirm installs Playwright's Chromium when one of those journeys, the browser key-file journey (`fork_browser-ask-file-stays.spec.ts`) or the screen moves journey (`fork_screen-moves.spec.ts`) is among the files that failed, as it does for a browser test file.

The phone gate starts no more simulators at once than `INFINITARY_PHONE_SIMULATORS` names, when the Mac's phone runner sets it in its own environment; unset or empty, it starts as many as the Mac holds, as upstream does, and the cap never raises that number. A value that is not a whole number of at least 1 stops the gate with a message naming the variable.

The phone's catch-up check counts the board and card changes only up to the change that first shows every board update and card from while away, so a live update after the catch-up is not counted with it (`PhoneCatchUpTests`).

A phone request that names its parts compares nothing: `phone.yml`'s `request-select` step hands the chooser `HEAD` as its base when `parts` is not empty, as its `release-select` step does, and the run's summary says the named parts run whatever the change reaches. A request that chooses its own parts reads its base as before.

## Why

The fork's CI failed on these without them.

A pass before the first commit skipped the release-notes step, and the run after the commit let that pass stand, so a missing note showed only in the branch check after the push.

On a busy phone runner the load clock counted under 3 seconds in 60, so each of those checks ran to its 60-second wall cap reading the screen hundreds of times, and the gate warned that both parts were past their recorded reads.
The rest part's 2-second check passed the same way, by running out a load-clock wait capped at 40 seconds, and read the screen 33 to 87 times over 2.2 to 5.9 seconds in the runs measured.

In phone run 48783585962 backboardd logged the app's new deferring rules, routing keyboard focus to the recreated context, 0.67 seconds before that context registered, so a wait begun in between still answered from the former context.

A module mock in the shared projects applied or leaked depending on which file its worker ran first: `shellHome.windowRuns.test.ts` beside `shell.localWindow.test.ts` failed in both orders on the fork's main, and 29 other shared files mocked modules too.

The daily refresh of the measured test times reads the newest passed merge batch, and the fork lands none, so all 15 of its daily runs there failed.

On a loaded phone runner a board update the computer sent for the away cards after `away-traffic` answered reached the phone live right after the catch-up, before the check's 25 ms poll saw it, so the check counted two board changes (phone run 49344695598, on the iPhone and the iPad). A Mac copy of the check against a test home whose event loop was busy 30 ms of every 40 counted two in 4 of 10 rounds the old way, and one in all 10 counting up to the change that first showed everything from while away. A catch-up whose board waits on a board read changes the board after the replay reaches the panels, so a count taken at that call read no board change in 8 of 8 such rounds.

The latency check's doc named a `journeys.yml` request with `perf` on as a way to grade it, but that request's Mac job runs on GitHub's `macos-15`: on untouched main 4df0843cc, run 50460322156's trace read a three-core VirtualMac2,1 with its graphics disabled and `--disable-gpu`, and the check missed five of its bar's measures there, among them 15 stalls of 50 ms or more against under one, a key's round trip p95 257 ms against 17, core cost max 65 ms against 5, so anyone sent to that request got a run they could not pass. The fork has no Mac runner that draws on its own graphics card, and lowering the bar would weaken the check.

Node 26 bundles OpenSSL 4, whose TLS server lists 33 client-certificate signature algorithms. A Mac's LibreSSL 3.3.6 curl refuses more than 32 with a decode error, so `cardAdds.test.ts` and about 100 TLS and remote-login tests failed on a Mac under Node 26 while passing under Node 24.

Node 26 refuses `--experimental-transform-types` and exits before running anything, so under a Vitest started by Node 26 every stand-in copy in `personWord.integration.test.ts` ended at once: 10 of its 13 cases failed on a Mac, six reading `unshown` and four waiting for a start that never came, while Node 24 passed them. The source the copy loads needs only type stripping.

The release-notes fixture runs git with only `PATH`, `HOME` and its own git settings, so the app's git launcher, finding no `INFINITARY_GIT_DIR`, steps aside to the next git on the search path; on a Mac where that is a guard refusing a bare `git add -A` unless `GIT_ALLOW_BARE_ADD` is set, all 46 cases failed at `Fixture.commit`. Staging only the files a case writes would not do: `pin` commits the files the CLI's `manifest --write` wrote.

From a shell whose search path puts that guard before the app's git launcher, `pnpm check:changed` and `pnpm test:repeats` both stopped before checking anything: the guard refused `workingTree`'s `git add --all`, though it stages only a scratch copy of the index and leaves the person's staging alone. The variable goes on that one command, as the guard asks, and the guard itself is unchanged.

On a busy Mac, in a run of the tests that read a change, the fresh-home boot spent 12.7 s of 15.5 s seeding the personal workspace, a chain of git the product runs below the UI, so `the fresh home on a computer with Claude Code reads as one without, and never runs it` and `a disposable home publishes the scene facts without device-management data` ran out their 5 s limits. The timed-out boot kept running with its own throwaway HOME, so the file's next test took that HOME as its own and failed too.

`src/core/axi/connectorLauncher.test.ts` runs for minutes, but with no time on record the split into parts weighed it as a typical 4 seconds and put it beside the heaviest integration files. That part lost a hosted runner of 16 GB in three runs of a pull request and in one of two measured rounds of run 51258577925. By itself the file leaves 8.2 GB free there.

The part it left ran as short of memory without it: 653 MiB free with four integration files at once, and 622 MiB with three. `integrationWorkers` counts 2 GiB for each file with its programs, but `recordReader.integration.test.ts` holds 3.6 to 4.3 GB and a child of 1 GB, `placedCallbacks.test.ts` 2.5 to 3.4 GB and `signInResume.test.ts` 2.4 to 2.8 GB. Memory was lowest while those three were at work together.

The fork's Macs carry nixpkgs' pnpm 12.9.0 while the project pins 11.1.2. Pointed at the tests' stand-in registry, that pnpm asked it for pnpm 11.1.2 first and got a 404, so 4 cases of tests/pnpm-action.test.ts, tests/check-installed-packages.test.ts and tests/apply-skipped-patches.test.ts failed on such a Mac, while CI, whose pnpm is the pinned one, passed them.

pnpm 11.1.2 drops the lifted `@electron/asar` link when it installs the 0.8.20 lockfile, which moved the package from 3.4.1 to 4.3.4, over an older install, and no later install brings it back. A clean install, as CI's is, has the link, while tests/installed-update-fixtures.test.ts could not find the package in the fork's older working copies.

The fork's dealt phone jobs ran with 34 and 46 minutes and a job that waited behind another project's 60-minute make check had nothing left for its own checks. That project's check later took a 120-minute make check step, and a dealt job waiting behind it was cancelled at 94 minutes before its own checks began. Crew runs take the same turn: on 2026-12-29 one dealt job waited 39 minutes behind two of them and 55 behind that check, and was cancelled. A second project's check can hold the turn for 210 minutes.

On a Mac whose Playwright cache held no `webkit-2336`, since only CI installs it, both WebKit groups of `tall-diagram-frames.test.ts` failed at launch on untouched main 7c2e9e2857, and the close after them then threw on a browser that never started. Where the cache also lacked Chromium's headless shell, at 43febfb51d, all four groups failed, and the failed WebKit launches left two temporary profiles that the run's end refused. `pnpm test:repeats` selects the file as a direct reader of many changes, so its first round failed before an edited file's rounds ran. Installing on first use keeps every case running, as the demo recorder installs Playwright's FFmpeg, where skipping a missing engine would weaken the test. Playwright's install also deletes each cached browser that no Playwright copy it has seen install still uses, which can be one another working copy launches, so the test's install skips that.

One of the fork's phone runners is on a 20-core, 64 GiB Mac that also runs the first mate and crew work, which keeps 8 cores and 20 GB for its jobs, but the gate's own reading starts one simulator for each 4 cores there, five, which would fill the Mac: a phone check there held 32 GB with two simulators. Its runner sets the cap to 2, so phone checks can share that Mac once the phone queue also points there; the other phone runner's 10-core, 32 GiB Mac reads two without a cap.

A window start counts itself beside its data folder and clears the count once it gets through, so an app a failed journey stopped earlier left the file, and the run's leak check failed the job a second time: at least 14 Linux journey jobs on six branches between 15 and 22 December 2026.

On Linux Playwright starts Chromium with `--disable-dev-shm-usage`, so it makes its shared memory as `.org.chromium.Chromium.*` files in TMPDIR and unlinks each right after; those journeys' Chromium took the run root itself as TMPDIR, so a process that ends between the two can leave a file there that fails the run's leftover scan after every journey passed, as one did in the unit run before FORK-2006.

A fork journey that opens a browser of its own and is missing from the confirm's list fails `tests/batch-confirm-action.test.ts` on main, which the nightly main check reads, and a confirm of it would stop at a missing browser.

Since v0.8.23 git holds none of the phone's generated files, so the phone chooser writes them all for each version it compares, about 175 seconds a version on the fork's Linux runner. In 71 finished requests there from Dec 31 to Jan 1, its step took 8 seconds with no version written, 341 with two and 704 with four. A request that names its parts reads nothing from that comparison (`requestPasses`, `requestDevicePlan` and `requestStopsEarly`): replayed at their own versions with `HEAD` as the base, all 29 such requests dealt the same jobs in about a second each. What is given up: their summary no longer lists what the change reaches, and an unreadable `base` no longer refuses them.

## Where it lives

.github/actions/browser-chromium/action.yml

.github/workflows/main.yml (alpha job's `if`; the push guards on `alpha-wait`, `sort`, `verify` and `startup`)
.github/workflows/fork-main-night.yml, .github/workflows/share-page.yml (`workflow_dispatch`), tests/fork_main-night.test.ts, docs/test-cohorts/fork_main-night.md

.github/workflows/fork_main-night-result.yml, scripts/fork_main-night-result.mjs, tests/fork_main-night-result.integration.test.ts, tests/fixtures/fork_main-night/record.json, scripts/batch-failures.mjs and its declarations (`tell`), tests/ci-job-names.test.ts with tests/helpers/fork_nightJobScenarios.ts, biome.json (the unit-cohort exclusions), docs/testing/fork_main-night-result.md, docs/test-cohorts/fork_main-night-result.md

.github/workflows/source-journeys.yml, scripts/unit-reach.ts, tests/mac-unit-gates.test.ts

scripts/rebase-recheck.ts (recordProof, notesRecheck), scripts/check-changed.ts, tests/rebase-recheck.test.ts, docs/testing.md ("After a rebase")

ios/Infinitary/InfinitaryUITests/PhoneWaits.swift (staysAway, phoneStaysUnsatisfied), PhoneWaitsTests.swift, PhoneJourney+PanelFiles.swift, PhoneJourney+Homes.swift, PhoneJourney+Rest.swift (verifyPastMessageContext), docs/ios.md

tests/helpers/phoneKeyboard.ts (PhoneKeyRegistrations), tests/phone-keyboard.test.ts, docs/ios.md

vitest.config.ts (isolatedUnit, the pure project's exclude), tests/helpers/pureProject.ts, tests/shared-module-mocks.test.ts, docs/test-cohorts.md

tests/helpers/certificateRequest.cnf, vitest.config.ts (`certificateRequest` and `execArgv`), docs/test-cohorts.md, release-notes/changes/test-workers-certificate-request-list.json

docs/testing.md ("The latency check"), tests/e2e/latency.check.spec.ts (its skip reason), release-notes/changes/latency-check-graded-by-hand.json

ios/Infinitary/InfinitaryTests/PhoneCatchUpTests.swift, docs/ios.md, release-notes/changes/phone-catch-up-check-counts-at-catch-up.json

src/main/personWord.integration.test.ts (`NODE_SOURCE`), tests/helpers/sourceImports.preload.mjs, release-notes/changes/person-word-test-node-26.json

.github/workflows/test-times.yml (the `refresh` job's `if`), tests/ci-job-names.test.ts, docs/test-cohorts.md, release-notes/changes/fork-test-times-daily-skip.json

tests/release-notes.test.ts (`Fixture.git`'s environment), release-notes/changes/release-notes-test-bare-add-guard.json

scripts/rebase-recheck.ts (`workingTree`'s `git add --all`), tests/rebase-recheck.test.ts (the bare-add guard case and `repository`'s git environment), release-notes/changes/working-tree-bare-add-guard.json

tests/browser-fresh-home.test.ts (its own `readHome` and `afterEach`), tests/phone-scene-projection.test.ts, docs/test-cohorts.md ("Budgets"), release-notes/changes/boot-tests-busy-mac.json

scripts/reach-own-part.ts, scripts/reach.vitest.config.ts, scripts/unit-repeats.ts (`reachParts`, `sharedParts`, the summary's `ownPartLines` and the `--config` of `reachArgs`), scripts/unit-reach-links.ts (the split owners' row lists tests/reach-own-part.test.ts), tests/reach-own-part.test.ts, tests/unit-repeats.test.ts (the split tests' files leave out `OWN_PART_FILES`), docs/testing.md ("Notes"), docs/test-cohorts.md, release-notes/changes/launcher-test-own-part.json

tests/helpers/pinnedPnpm.ts, tests/helpers/npmRegistryStandIn.ts (`pnpmInstall`), docs/testing.md ("pnpm's own download"), release-notes/changes/stand-in-registry-pinned-pnpm.json

tests/fixtures/installed-updates/readVersion.ts, tests/installed-update-fixtures.test.ts (`asarPath`), release-notes/changes/installed-update-asar-lookup.json

.github/workflows/phone.yml (native-phone's `timeout-minutes`), tests/phone-ci.test.ts, tests/phone-release-dealing.test.ts, release-notes/changes/phone-job-limit-shared-mac-wait.json

tests/helpers/playwrightEngines.ts (installEngines), tests/tall-diagram-frames.test.ts, docs/testing.md ("The browser layer"), docs/test-cohorts.md ("Budgets"), release-notes/changes/tall-diagram-test-installs-engines.json

tests/helpers/scratchDirs.ts (`removeAll`), src/main/reset/startAttempts.test.ts, docs/testing.md ("Test temp directories"), release-notes/changes/journeys-remove-start-count.json

tests/e2e/web-view.spec.ts, tests/e2e/web-view-sign-in.spec.ts, tests/e2e/daily-lock.spec.ts, tests/e2e/phone-update-card.spec.ts, tests/e2e/fork_page-screens.spec.ts, tests/e2e/tool-activity-elsewhere.spec.ts, tests/e2e/log-on-words.spec.ts, tests/e2e/log-page.spec.ts, release-notes/changes/journey-chromium-temp.json

.github/actions/batch-confirm/action.yml (the `browser` step's pattern), release-notes/changes/fork_batch-confirm-browser-journeys.json

scripts/fork_phone-simulator-cap.ts, scripts/test-phone.ts (the `simulators` default), scripts/affected-phone.ts (INPUTS), tests/fork_phone-simulator-cap.test.ts, docs/ios.md, release-notes/changes/fork_phone-simulator-cap-from-runner.json

.github/workflows/phone.yml (`BASE_REF` in the `request-select` step), scripts/affected-phone.ts (the summary's line for named parts), tests/phone-ci.test.ts ("affected request routing"), docs/testing/fork_named-phone-requests.md, docs/testing.md (the link to it in "The phone check on request"), release-notes/changes/fork_named-phone-request-skips-comparison.json

AGENTS.md (the fork-only signing, nightly home install, app replacement and fork-word rules added by `7a16fdf1e`; trimmed to stay under the 1,200-word warning line)

## The fork's nightly main check

Main's full check no longer runs on each push to the fork's main. The push jobs of `main.yml` (`alpha-wait`, `sort`, `verify`, `startup`) start only in infinitary-labs; `alpha-wait` and `sort` read the owner in their own `if`, and `verify` and `startup` also require the sort not to have been skipped.

The fork's night, `.github/workflows/fork-main-night.yml`, runs at 06:17 UTC, which is 10:17 PM Pacific standard time and 11:17 PM daylight time, outside ultra's 1 to 6:30 AM hold. It reads main's head and the newest run of `main.yml` on `main` that finished with a result (`success` or `failure`). If they match, it skips the night and says so. Otherwise it dispatches three runs on `main`:
- `main.yml`, a manual request, which runs the full check's lanes and no alpha cut (the alpha job is infinitary-labs only).
- `share-page.yml`, which `workflow_dispatch` now also starts; it runs the shared card page's browsers job in its own run, not inside `main.yml`.
- `source-journeys.yml` with `suite: full`, which runs every Linux app journey in sixteen jobs. `main.yml` calls `verify.yml` with `part: checks`, which skips them all: upstream's alpha and swept batch run them instead, and the fork's main starts neither, so after the rebuild on upstream v0.8.23, 11 of the 16 groups were red and nothing on main said so until a run by hand 13 hours later. The request names the commit the night read, `fork-main-night` as the task and why it is needed, since the workflow refuses a full suite without them.

A run whose checks all skipped, as a fork push's does, finished nothing and does not count. A red run counts as finished, so the next night runs only once main moves again.

### A red night

`.github/workflows/fork_main-night-result.yml` reads the night once its runs ended, and a red one fails it: its log names each failed test with its job, apart the jobs GitHub never placed on a runner, which ran no test, and what merged since the last green night. Each morning a daily rule has a crewmate read the newest readings with `gh` and update one task. How it reads a night, and the rule's prompt: `docs/testing/fork_main-night-result.md`.

## Checked against upstream

Upstream's source-journeys.yml shares 1 of 7 added lines and unit-reach.ts none; both files changed heavily upstream (7d0baf1fa, 9a9ad14e5).

Upstream main bfa628bf0 has the same check:changed defect: its recordProof keeps only the base and the working copy, and its release-notes step waits before the first commit.

Upstream main 06d97581f has the same two load-clock negative waits (PhoneJourney+PanelFiles.swift from feat(panels) 0289fd0b9, PhoneJourney+Homes.swift from feat(phone) 0111c55cc) and the same recorded reads; the fix can be offered upstream.
Upstream main 4bd512887 has the rest part's load-clock check too (PhoneJourney+Rest.swift from fix(phone) a8830d065).

Upstream main ca8c765a7c still keys key registrations by process and token and answers from any context that holds the chord, so the fork carries the newest-registration fix from 7bba73384 (tests/helpers/phoneKeyboard.ts).
Upstream main e217a3e23 and v0.8.18 3941e74d6 still key them that way and read no deferring rules anywhere, so the fork carries 995920204's hold too.

Upstream main cffdf54592 has no `execArgv` or OpenSSL configuration in its vitest.config.ts and no `tests/helpers/certificateRequest.cnf`; the certificate-request change was not pushed upstream, so it is fork-only.

Upstream main 9a0b34be08 still starts the person-word stand-in copies with `--experimental-transform-types` (src/main/personWord.integration.test.ts, from feat(devices) d579176a72), so that file fails the same way under Node 26; the fix can be offered upstream.

Upstream main 012f7b43ac runs the release-notes fixture's git with the same stripped environment and no `GIT_ALLOW_BARE_ADD` (tests/release-notes.test.ts, `Fixture.git`), so it fails the same way under such a guard; the fix can be offered upstream.

Upstream main a66274774b runs the same `git add --all` in `workingTree` with no `GIT_ALLOW_BARE_ADD` (scripts/rebase-recheck.ts), so its `check:changed` and `test:repeats` stop the same way behind such a guard; the fix can be offered upstream.

Upstream release v0.8.20 (205dcebba) has the same start count and the same scratch cleanup without this removal; the fix can be offered upstream.

Upstream main 529cddca9 has no module-mock refusal: its tests/helpers/pureProject.ts leaves vi.mock alone, and its shared unit project still runs files that call vi.mock, among them three the fork does not have yet: src/core/orchestrator/firstmateAgent.actionAuthority.test.ts, src/core/orchestrator/turnAuthority.bounded.test.ts and tests/note-place-eval.test.ts.

Upstream main bbaf6e999 still names `journeys.yml` and `verify.yml` with `perf` as the latency check's routes, in docs/testing.md and the spec's skip reason; the doc fix can be offered upstream.

Upstream main c6e78e76da still runs the git of tests/browser-fresh-home.test.ts and tests/phone-scene-projection.test.ts below the UI, and the fresh-home file takes its stubs off before a timed-out boot ends; the fix can be offered upstream.

Upstream main 8bc38014de has no `src/core/axi/connectorLauncher.test.ts`, which came with the fork's MCP connector, so the part of its own is fork-only. It has the three files above and the same `integrationWorkers`, so its branch check can run as short of memory on a hosted 16 GB runner.

Upstream main 89478f18fb still starts whichever `pnpm` is on the search path in tests/helpers/npmRegistryStandIn.ts, the same file as v0.8.20's, so the three tests fail the same way on a computer whose pnpm is not the pinned one; the fix can be offered upstream.
The same commit still asks for `@electron/asar` from `electron-builder` in both installed-update files, so that test fails the same way in a working copy installed before its lockfile moved the package; the fix can be offered upstream.

Upstream main c6e78e76da still counts the catch-up's board and card changes at the end of the poll in ios/Infinitary/InfinitaryTests/PhoneCatchUpTests.swift. Upstream issue infinitary-labs/infinitary-apps#2489 reports it. The count it proposes, at the call that hands the panels the replay, reads no board change when the catch-up's board waits on a board read (`boardAwaitsRead` in ReadOnlySession.showHeld, INF-14775), so the fork counts up to the first change that shows everything from while away instead. Drop this piece when upstream's check stops counting a live update after the catch-up.

Upstream v0.8.24 holds `a43ef1026e3`, so tests/e2e/globalSetup.ts and tests/helpers/browserChromiumTemp.ts are upstream's whole; the fork keeps only `chromiumLaunchOptions` in its own eight journeys.

Upstream main a35eea5b7a still starts `phoneLanes`' number of simulators with no cap (scripts/test-phone.ts, the `simulators` default) and its phone.yml passes no `--simulators`; its phone checks run on compute Mac VMs that run nothing else, so the cap is fork-only.

Upstream main a89b6b8ee6 passes the requested base for named parts too (`BASE_REF` in its phone.yml's `request-select` step), so the fix can be offered upstream.

## For the merge

Keep the dealt phone limit at 360 and the wait it counts in phone.yml's comment; upstream's 34 and 46 return otherwise.
Keep `inputs.parts != '' && 'HEAD'` first in the `request-select` step's `BASE_REF` in phone.yml through a conflict there: without it, a request that names its parts waits minutes for a comparison it never reads. Drop this piece when upstream's step skips that comparison itself.
Keep the alpha job's `infinitary-labs` owner condition in .github/workflows/main.yml through an upstream conflict there: without it, a fork main run dispatches release.yml again and fails at its proof step.

Keep the push guards in main.yml (`alpha-wait` and `sort` by `github.repository_owner`; `verify` and `startup` by `needs.sort.result != 'skipped'`) through a conflict there: without them, a fork's push starts the full check again. Keep `workflow_dispatch` in share-page.yml beside its push trigger, which the night uses.

Keep `tell` on `failedTestFiles` (scripts/batch-failures.mjs) through a conflict there: without it, the reading of a red night names no test. Should upstream name failed tests itself, read them from there.

Keep the Chromium cache steps and the `fork_bounded.mjs` calls in `.github/actions/browser-chromium/action.yml` through an upstream conflict there: without them, an install that stalls holds its job again.

Re-check at the merge: upstream's CI regrouping may already cover Chromium.

check:changed's main block changed upstream (its own hold's payload, `say`); keep the release-notes re-check beside those lines.

Keep the newest-registration readiness logic and the deferring-rules hold (`receiveRules`, `focused` and the log predicate's rules line) in tests/helpers/phoneKeyboard.ts; upstream has not changed that helper or tests/phone-keyboard.test.ts since the sync point.

Keep `execArgv: certificateRequest` in vitest.config.ts and tests/helpers/certificateRequest.cnf through a conflict there: without them, a test that fetches a Mac's curl under Node 26 fails again.

Keep `--experimental-transform-types` out of `NODE_SOURCE` in src/main/personWord.integration.test.ts through a conflict there: with it, that file fails again under Node 26.

Keep `GIT_ALLOW_BARE_ADD` in the release-notes fixture's git environment through a conflict in tests/release-notes.test.ts: without it, every case fails again on a Mac whose search path holds that guard.

Keep `GIT_ALLOW_BARE_ADD` on `workingTree`'s `git add --all` through a conflict in scripts/rebase-recheck.ts: without it, `check:changed` and `test:repeats` stop again behind that guard. Keep it in the rebase-recheck fixture's git environment through a conflict in tests/rebase-recheck.test.ts: without it, every case there fails behind that guard.

Keep the start count's removal in `removeAll` (tests/helpers/scratchDirs.ts) through a conflict there: without it, a journey stopped early fails the leak check too.

Keep the refusal in tests/helpers/pureProject.ts, and list in vitest.config.ts's isolatedUnit every upstream test file that calls vi.mock or vi.doMock outside it, those three included; a file the merge misses fails with the refusal's message.

Keep the `if` on test-times.yml's `refresh` job through a conflict there: without it, a re-enabled workflow fails on the fork every day (the workflow is also disabled in the fork's Actions settings).

The fork's own rows of the limits ledger live in scripts/limits-fork.ts, so take upstream's scripts/limits.ts whole and keep only the fork's import, its two spread lines and the `CLIENT_COPY_PAGE_MAX_CHARS` row in upstream's entry for src/shared/work.ts. A new limit in a file upstream's ledger does not name goes in scripts/limits-fork.ts. The file is there because both sides' rows together pass the 1,800-line size line.

Keep the latency check's run by hand in docs/testing.md and its skip reason through a conflict there, unless upstream's change gives the check a Mac runner that draws on its own graphics card.

Keep the `vi.mock` of `utilityQos` in tests/browser-fresh-home.test.ts and tests/phone-scene-projection.test.ts, and the fresh-home `afterEach` that waits for `boot` before `vi.unstubAllEnvs()`, through a conflict there. Keep the helper's `readHome` imported under another name, so every test's `readHome` call, the Chromium test upstream's f1ce1b8766 added included, reaches the file's own `readHome`, whose boot the `afterEach` waits for.

Keep `reachParts` handing its files to `withOwnParts` through a conflict in scripts/unit-repeats.ts, with upstream's own split as the body of `sharedParts`; the list of files stays in scripts/reach-own-part.ts. Keep the `--config` of `reachArgs` too, unless upstream's own limit starts no more than two integration files on a 16 GB runner. Upstream 2885e214a9 (in v0.8.23) deleted its split-owner reader lists and chooses unit tests from the files each test read, so scripts/unit-reach-links.ts keeps no row for tests/reach-own-part.test.ts any more. Keep the split tests' files in tests/unit-repeats.test.ts free of `OWN_PART_FILES`.

Keep `pinnedPnpm` in `pnpmInstall` through a conflict in tests/helpers/npmRegistryStandIn.ts: without it, the three tests fail again on a Mac whose own pnpm is not the pinned version.

Keep the `app-builder-lib` lookup of `@electron/asar` in tests/installed-update-fixtures.test.ts and tests/fixtures/installed-updates/readVersion.ts through a conflict there, unless upstream's version also asks a package that depends on it.

Keep `chromiumLaunchOptions({})` at each fork journey's `chromium.launch`.

Keep the fork's journeys in the `browser` step's pattern in .github/actions/batch-confirm/action.yml through a conflict there; `tests/batch-confirm-action.test.ts` names any that is missing.

Keep the `simulators` default in scripts/test-phone.ts calling `phoneSimulatorPlaces` around upstream's `phoneLanes` reading, and its import, through a conflict there, and keep `scripts/fork_phone-simulator-cap.ts` in affected-phone.ts's INPUTS: without the call, the shared Mac's runner cap is ignored and that Mac starts five simulators.

## Why: cancel-run

A failed fork run kept running about 44 minutes. With `CI_PULL_REQUEST_ONLY` on, the tests run in the pull request's run and the journeys in the push run, so `cancel-journeys` never fires there and a failed test left the journeys running.

## Where it lives: cancel-run

.github/workflows/ci.yml (`cancel-run`), docs/testing.md ("What a task branch requests"), tests/release-workflows-journey-hold.test.ts, tests/release-workflows-pr-checks.test.ts, tests/release-workflows-runners.test.ts, tests/helpers/releaseWorkflows.ts

## Checked against upstream: cancel-run

Upstream main a5f3b9c006 has no such job; its `cancel-journeys` stops journeys only after failed code checks.

## For the merge: cancel-run

Keep the `cancel-run` job in `ci.yml` and its `docs/testing.md` paragraph, which follows the sentence beginning "It runs on every push whose list has no earlier proof", through a conflict. `tests/release-workflows-journey-hold.test.ts` fails when the job loses its permission, runner or name patterns.
