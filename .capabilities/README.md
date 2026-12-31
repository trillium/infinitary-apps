# What this fork changed from upstream

One file per feature the fork changed, with what it does, why, the fork commits that carry it and whether upstream now replaces it.

Basis: upstream release v0.8.23 6808758448, on which the fork is rebuilt one commit per entry and joined to fork main by merge commits (merge/rebuild-0.8.23.md; upstream-sync.md records the upstream commit the fork carries). An entry whose status names v0.8.23 was checked against it in that rebuild; the rest stand as checked before it, when the fork's main had upstream release v0.8.20 205dcebba merged in, after upstream main a5f3b9c006, upstream's older sync point 5eb7f2a92, and release v0.8.17 df7f49162. The statuses were first checked against upstream main 9eb601623; the 14 upstream commits after it replace nothing. v0.8.17 is an ancestor of upstream main. Every upstream commit in the table below is in upstream main a5f3b9c006, and so in v0.8.20, except 42fea9674, b63a2f111 and 2a8c0616a on the catch-up row, which are only in upstream main a66274774, and fa34d1583 on the dugite-git-2-56 row, which is in release v0.8.23 680875844. The v0.8.20 merge read against upstream's code only the entries its conflicts touched: card-snooze (Share takes Shift-Command-S), busy-link-keeps-up (upstream counts any byte read), your-words-act-like-clicks (upstream marks a reply spoken on a call) and one-readings-loop; every other status stands as checked against a5f3b9c006. Release v0.8.17 holds none of these: 64f3a0a2e on the limit-wait row, 202e491df on the Update it row and 0819078be on the catch-up row, which are in v0.8.18 3941e74d6; 7062dd69e on the catch-up row, which is in v0.8.19 ac237236f; and 9194a0b66 on the catch-up row, e8824c959 on the readings-loop row and d0e8c437d on the config-writes row, which are in no release up to v0.8.19; and 2a8c0616a on the catch-up row, which is in no release up to v0.8.20. The checked-against-upstream notes also name a few that are only in main (0c5730612, 0e7363d73, d3e72fc6e, f931a8f2d, 4ca7505c0, 86238d130, fb92094fc). The phone alpha entry, added after the merge, was checked against upstream main c24fdfca9; its For the merge section names four upstream commits that are only in main.

Git reports 5eb7f2a92 as the merge base, but the fork's squashed catch-up a80307f93 already carries about 160 upstream changes since it, so compare content, not the base: each entry says whether upstream's change is already in the fork.

## Result

No feature the fork still carries is replaced by upstream main or v0.8.17, except the dugite change below that the fork takes from upstream main ahead of the next merge. Two earlier pieces of work were already replaced (the terminal token with a Claude accounts list, and the refused-login fix); their code had left the tree, and the upstream merge removed the leftovers that still sat at the fork's main (a script entry, two docs sections and two evidence folders). The catch-up entry's two drops, the placed-session half of bcf640bd9 and the task card reader move of 5c40db02c, were already made by a80307f93, so no drop is left after the merge. Everything else stays, and each entry's For the merge section says where upstream's changes meet it. Since that merge, upstream's action gate (64f3a0a2e) replaces the Crew actions wait, and its two-minute limit on an update's wait (202e491df) replaces Update now and the let-go card; the maintainer chose upstream's version of both at the a5f3b9c006 merge, so both are gone from the fork (limit-holds-say-their-wait.md, phone-presses-update-it.md). The fork also takes upstream's fa34d1583a ahead of the merge that brings it: dugite 3.3.4 with git 2.56.1 and configured hooks turned off in the app's own git steps, which upstream replaces whole at the next merge (dugite-git-2-56.md).

## Statuses

- kept: upstream has nothing that does what this does; carry it through the merge.
- partly superseded: upstream replaces part of it; the entry says which part to drop.
- superseded: upstream replaces all of it; drop it (or it is already gone).

## Entries

| Entry | Status | Upstream change |
| --- | --- | --- |
| [Claude setup tokens and the pool](claude-setup-token-pool.md) | kept | none |
| [Mint a setup token from a script an agent can run](claude-setup-token-mint.md) | kept | none |
| [Terminal token and a Claude accounts list in Settings (reverted)](claude-terminal-token-and-accounts-settings.md) | superseded | `2198f4f73` `b8266b83c` `66bb79797` `27ae84bbc` |
| [A refused Claude login clears after a sign-in (superseded earlier)](claude-refused-login-clears.md) | superseded | `63df9b21d` `2586070cc` `bf36e392b` |
| [Web view on the tailnet and in a phone's browser](web-view.md) | kept | none |
| [Zen mode takes this computer's window to the whole screen](zen-mode.md) | kept | none |
| [infinitary-axi window run and the spare command process](axi-window-run.md) | kept | none |
| [The captain's typed words run the Settings acts their click runs](your-words-act-like-clicks.md) | kept | none |
| [The captain's typed words run the Settings buttons that were their click alone](words-run-settings-buttons.md) | kept | none |
| [The captain's typed words press a card's button](your-words-press-card-buttons.md) | kept | none |
| [infinitary-axi served as an MCP connector](axi-connector.md) | kept | none |
| [A connected program reads and moves the cards each screen shows](connector-screens.md) | kept | none |
| [A web view page is a screen a program can read and drive](web-view-page-screens.md) | kept | none |
| [Crew and account use, read now](usage-now.md) | kept | none |
| [A connected program zooms Infinitary's window on a computer it names](connector-zoom.md) | kept | none |
| [A connected program reads many cards, or presses Done on many, in one call](connector-batch.md) | kept | none |
| [A connected program starts a new task and its crewmate](connector-new-task.md) | kept | none |
| [A task launches on the account and the computer the captain names](task-own-account.md) | kept | none |
| [A launch names the exact allowance: one account, one computer and one model](usage-lanes.md) | kept | none |
| [A chosen program can force a launch past an account's gates](admin-force.md) | kept | none |
| [A connected program moves a started task onto an account and model the captain names](move-started-task.md) | kept | none |
| [A chosen program can change settings itself](admin-controls.md) | kept | none |
| [A connected program takes a picture of a screen as it is drawn now](connector-screen-pictures.md) | kept | none |
| [A connected program limited to one project's cards](connector-client-project.md) | kept | none |
| [A client's private answer page](connector-answer-page.md) | kept | none |
| [A read-only log page for the first mate](first-mate-log-page.md) | kept | none |
| [Fork versions and builds that take no upstream updates](fork-versions-and-updates-off.md) | kept | none |
| [Fork builds are signed with the owner's Apple team certificate](fork-signs-with-apple-team.md) | kept | none |
| [Set up a Mac over ssh with one script](setup-mac-over-ssh.md) | kept | none |
| [A moved task drops its old repository's publication origin](moved-task-drops-old-publication.md) | kept | none |
| [The first mate goes on past Claude Code's autocompact thrash stop](first-mate-goes-on-past-thrash.md) | kept | none |
| [Read a runbook's files in the app](runbook-viewer.md) | kept | none |
| [Task keys written with the project's name](descriptive-task-keys.md) | kept | none |
| [Client copy export and Glimmervoid diagram layout](client-copy-and-diagram-layout.md) | kept | none |
| [Russian and Vietnamese for the fork's own words](russian-and-vietnamese-for-fork-words.md) | kept | none |
| [The fork's own words are English only](english-only-fork-words.md) | kept | none |
| [A repeating automation paces itself while its runs are quiet](paced-automation.md) | kept | none |
| [Ask on each change as a fork project's Target project](ask-on-each-change-target.md) | kept | none |
| [A task browser's loopback connections held in a relay process](browser-loopback-relay.md) | superseded | `3d96fe63e` |
| [Crewmates stop a server by ending only the program listening on its port](crew-port-stop-listener-only.md) | superseded | `3d96fe63e` |
| [Ollama, llama.cpp and MLX presets in the Custom API form](local-server-presets.md) | kept | none |
| [First mate tool fixes: card-less answer and flat review_of](first-mate-tool-refusals.md) | kept | none |
| [Fork CI and test gate fixes](fork-ci-and-test-gates.md) | kept | none |
| [CodeRabbit's review status messages are off on the fork](coderabbit-review-status-off.md) | kept | none |
| [The phone app built as the fork's own alpha beside the App Store app](phone-alpha-variant.md) | kept | none |
| [Tests that a part of a card's picture lands in its place in the phone's viewer](card-picture-place-tests.md) | kept | none |
| [The iPhone alpha rebuilds and reinstalls itself after a merge](phone-alpha-auto-rebuild.md) | kept | none |
| [An older desktop window keeps its cards when first mate cards name projects](older-desktop-card-projects.md) | kept | none |
| [Going back from a run from source deletes the record files first](source-run-way-back.md) | kept | none |
| [The card list's put-aside line and rows show the keyboard's focus](card-list-put-aside-focus.md) | kept | none |
| [The card list's waiting rows show the keyboard's focus whole](card-list-waiting-rows-focus.md) | kept | none |
| [Use when rules in the one account pick](use-when-rules.md) | kept | none |
| [The app switch keeps a hold and the fixes a Mac must keep](app-switch-hold-and-kept-fixes.md) | kept | none |
| [A fork build open as a view follows its fork home's own copy](view-follows-fork-home.md) | kept | none |
| [A hotfix lane builds a reviewed outage fix onto the running commit](app-hotfix-lane.md) | kept | none |
| [The load line recovers from an unreadable holds file](load-line-recovers-from-failed-save.md) | partly superseded | none |
| [A Claude client file that cannot run reads as an unusable client](unrunnable-claude-client.md) | kept | none |
| [An interaction trail of each press, exported from the Help menu](interaction-trail.md) | kept | none |
| [Upstream catch-up and its fix-ups](upstream-catch-up-fixups.md) | partly superseded | `5722a7047` `9c0f2a891` `9194a0b66` `7062dd69e` `0819078be` `42fea9674` `b63a2f111` `2a8c0616a` |
| [Card ids in the Conversation and card threads open their card](card-id-links.md) | kept | none |
| [Upstream catch-up and its fix-ups](upstream-catch-up-fixups.md) | partly superseded | `5722a7047` `9c0f2a891` `9194a0b66` `7062dd69e` `0819078be` `42fea9674` `b63a2f111` |
| [A custom API check accepts a reply that repeats its one call](custom-api-check-repeated-call.md) | kept | none |
| [A Custom API connection to Ollama runs on native chat with a window that never cuts a prompt](ollama-native-window.md) | kept | none |
| [A narrow tradeoff chart lists its options at the body's size](tradeoff-chart-narrow-list.md) | kept | none |
| [Tradeoff charts drawn as bars, or as the plane and radar](tradeoff-chart-bars.md) | kept | none |
| [The merge helper for the nightly upstream merge](merge-helper.md) | kept | none |
| [The ACP client, tool server and readings shared outside Antigravity](acp-shared-client.md) | kept | none |
| [A reply in the Conversation keeps a tile for each card it acted on](reply-card-tiles.md) | kept | none |
| [Make a setup token on any computer with a pasted code](setup-token-on-any-computer.md) | kept | none |
| [Try a saved Claude setup token before the sign-in card](try-saved-setup-token.md) | kept | none |
| [Set up accounts from the command line and from a connected program](account-commands.md) | kept | none |
| [Snooze a card until a time](card-snooze.md) | kept | none |
| [A VS Code style mini-map on every wide card](card-mini-map.md) | kept | none |
| [Answer a Secrets ask by dropping a credentials file](secrets-answer-by-dropped-file.md) | kept | none |
| [The window asks to update an older Mac in its own language](update-there-in-the-window-language.md) | kept | none |
| [Secrets says which state its storage is in and what repairs it](secrets-storage-states.md) | kept | none |
| [A Mac whose search path finds GNU coreutils first is added and updated with the Mac's own stat and mktemp](mac-own-stat-and-mktemp.md) | kept | none |
| [The phone's Conversation keeps its page when the computer leaves reach](phone-conversation-keeps-page.md) | kept | none |
| [A phone connection attempt closed during its upgrade answer still ends](phone-close-during-upgrade.md) | kept | none |
| [Keep a model to Simple work only](simple-work-only.md) | kept | none |
| [The phone presses a computer's Update it](phone-presses-update-it.md) | partly superseded | `202e491df` |
| [A task a Use when or Use on limit holds waits and says why](limit-holds-say-their-wait.md) | partly superseded | `64f3a0a2e` |
| [Restart the work a limit stopped when it resets early](early-limit-reset.md) | kept | none |
| [Let the crew's programs read and leave notes with infinitary-axi](crew-runs-infinitary-axi.md) | kept | none |
| [Open the newest card with infinitary-axi card open --newest](card-open-newest.md) | kept | none |
| [Agents gather chosen cards onto one page](agents-gather-cards-one-page.md) | kept | none |
| [Command search focuses a project by typing its name](project-search-focus.md) | kept | none |
| [A card body laid out as a pannable canvas in the card frame](card-body-canvas.md) | kept | none |
| [Ambient music journey reads presence from events, not the Mac's state](ambient-music-presence-events.md) | kept | none |
| [Screen bot comments with the decision model](bot-comment-screen.md) | kept | none |
| [Cards that no longer apply end or get a line](stale-card-check.md) | kept | none |
| [One morning note holds the notes that ask nothing, and their tasks close](morning-note-digest.md) | kept | none |
| [The card list groups its rows by project, and a web view page keeps its own project pick](card-list-project-groups.md) | kept | none |
| [The local door answers every action over HTTP](axi-http-commands.md) | kept | none |
| [Tool calls on a display](tool-activity.md) | kept | none |
| [A daily lock until the money visualization is confirmed](daily-lock.md) | kept | none |
| [A push to main names its landed commits in this ledger](landed-commit-naming.md) | kept | none |
| [One script upgrades the fork build on every Mac of the fleet](fleet-upgrade-script.md) | kept | none |
| [A build is named by its upstream version and the time it was built, and lists what landed in it](builds-named-by-time.md) | kept | none |
| ["N new" beside the count of cards opens the new cards](new-opens-cards.md) | kept | none |
| [The card list beside a card shows every card's title](card-list-column-titles.md) | kept | none |
| [A Mac nobody is logged in to copies files and runs task commands](helpers-before-electron-is-ready.md) | kept | none |
| [The work starts upstream's call never reaches opt out of macOS's low-swap pause](work-run-opts-out-of-low-swap-pause.md) | partly superseded | `a62b28b69` |
| [A choice moves to the next card at once and comes back when refused](choice-leaves-at-once.md) | kept | none |
| [A command goes back to the last card you used](card-back.md) | kept | none |
| [The window title names the view, and Next tab steps the view's own tabs](window-title-and-next-tab.md) | kept | none |
| [The app finishes a crewmate's standing merge card call and starts the review it declared ready](crew-finishes-declared.md) | kept | none |
| [Cards name the screen step they need, and the window pages through them](screen-steps-queue.md) | kept | none |
| [Cursorless hats over the window's words, on by default with a switch](cursorless-hats.md) | kept | none |
| [Each project keeps a release goal, gates and results on one shared ladder](project-stages.md) | kept | none |
| [A maximized card's prose body in two balanced columns](magazine-columns.md) | kept | none |
| [A Cursorless cheatsheet page, served over HTTP, lists what the window's spoken commands do](cursorless-cheatsheet.md) | kept | none |
| [Line enders send a dictated message](line-enders.md) | kept | none |
| [Saying a card button's label presses it](card-button-words.md) | kept | none |
| [One loop for the computers' readings, and a limit on what waits for a web view page](one-readings-loop.md) | partly superseded | `e8824c959` |
| [Talon's command client drives Cursorless in the window](talon-door.md) | kept | none |
| [Every app write of a repository's git config waits its turn](repository-config-writes-queued.md) | partly superseded | `d0e8c437d` |
| [A sent message opens the conversation](send-opens-conversation.md) | kept | none |
| [The phone reads a card aloud in the phone's own voice](phone-read-a-card-aloud.md) | kept | none |
| [A phone card draws within an iPhone's main-thread stack](phone-card-fits-iphone-stack.md) | kept | none |
| [A task's record on the phone has the Mac record's pin](phone-record-pin.md) | kept | none |
| [A busy connection keeps up, and a cut send says it may have arrived](busy-link-keeps-up.md) | partly superseded | `fd5fcf102` `7485b56d6` |
| [The size check leaves upstream's files alone and holds the fork's own](size-check-leaves-upstream-files.md) | kept | none |
| [A task branch with a pull request runs the branch check once](ci-pull-request-only.md) | kept | none |
| [The fork runs none of upstream's Android or Windows CI](fork-skips-upstream-ci.md) | kept | none |
| [The fork's own pull request checks may run on its own Linux runner](intake-checks-on-the-fork-runner.md) | kept | none |
| [The shared card page's browsers job may take a Linux kind](share-page-browsers-kind.md) | kept | none |
| [A pull request's version holds until GitHub lists its ci run](fork-ci-listed.md) | kept | none |
| [A test that a kept merge approval held back by a working crewmate merges after the next merge](kept-approval-after-busy-turn.md) | kept | none |
| [A running job and a long heavy-run wait wake a model only when it has something to do](quiet-job-and-line-waits.md) | kept | none |
| [Infinitary Listen, a second app that speaks cards](infinitary-listen.md) | kept | none |
| [Work a load hold starts through pnpm stays in the hold's process group](held-playwright.md) | kept | none |
| [The fork's served text stays under the prompt budgets](served-text-under-budget.md) | kept | none |
| [A crewmate's own words show bold, code and lists](crewmate-reply-formatting.md) | superseded | `551211652` |
| [The app counts its own GitHub calls](github-call-count.md) | kept | none |
| [A panel reads each computer's line of waiting runs](panel-computer-load.md) | kept | none |
| [Generated phone words that change only their words start no iPhone part; generated Android files start no journey](generated-phone-files-skip-phones.md) | kept | none |
| [Just handle it, a fourth Decision cards value](just-handle-it.md) | kept | none |
| [A Fast path press puts a task's waiting heavy runs first](fast-path-press.md) | kept | none |
| [A conversation that never took a turn reopens under its own id](reopen-unused-conversation.md) | kept | none |
| [What's new lists each upstream release's own changes, and each fork build only the fork's](upstream-releases-credit-their-own-notes.md) | kept | none |
| [A self-hosted runner's journeys checkout keeps main's history between jobs](kept-journey-history.md) | kept | none |
| [A nightly script brings the home to fork main's newest build](fork-home-install.md) | kept | none |
| [Cards link the person's computers by their short names, on by default with a switch](computer-short-name-links.md) | kept | none |
| [The Mac window reads a card aloud in the computer's own voice](mac-read-a-card-aloud.md) | kept | none |
| [The bundled git moves to 2.56.1 and configured hooks run for crewmates](dugite-git-2-56.md) | superseded | `fa34d1583` |
| [More room for cards switches the iPhone's full-screen card reading, and the deck shows no peeking edges](phone-bars-recede.md) | partly superseded | `a8a9b8e1c` |
| [The fork's own files take a fork_ prefix, with a tool that renames them and a check on new ones](fork-prefix-names.md) | kept | none |
| [A check that the fork puts back no line upstream deleted, and the lines the v0.8.23 rebuild had put back](fork-put-back-check.md) | kept | none |
| [A check keeps the fork's lines in upstream's files to a small hook, and upstream's files in place](fork-pathway-check.md) | kept | none |
| [A developer's changed connector tools load into the running app with no restart](tool-layer-reload.md) | kept | none |
| [A waiting run moves to the front from a queue view](fast-path-queue-move.md) | kept | none |
| [The project map as a canvas on the task board, stable while it rechecks](project-map-canvas.md) | kept | none |
| [A maximized card opens its thread beside it](chat-beside-wide-cards.md) | kept | none |
| [Live calls go to the person's own voice service](fork_voice-service.md) | kept | none |
| [Work a crew stopped for a standing direction is woken when that direction is retired](held-for-retired-direction.md) | kept | none |
| [A call goes on while the iPhone app is off screen](fork_phone-call-in-background.md) | kept | none |

## How it was checked

For each fork-only commit (the commits reachable from the fork's tip but not from 5eb7f2a92 or upstream main, merges and commits that touch only this folder or the release notes left out; the count is what verify.sh prints) the files it adds or edits were looked up at upstream main; added lines were compared with upstream's file; upstream's commits since the sync point were read for the same areas. A kept mark means no upstream path or commit does the same job. It is not a hunk-by-hunk review: the merge still decides every conflict.

Run `.capabilities/verify.sh` (optionally with a later fork tip as its first argument) to check that every fork commit in the range is in exactly one entry, every hash named resolves, and each entry's absent and present paths match the working tree. It needs upstream's history fetched into the repository. `fork-ledger.yml` runs it on each push to main once the naming job passes, whether or not it pushed, at the commit the naming left main at, and its failure fails that run.

## Keeping it current

Each entry's head also says its `Lifetime` (`temporary` where its For the merge section names what ends it, else `permanent`), `Remove when` and `Forwarded` (the upstream pull request or issue that carries it, or `no`). Its reason is its Why section.


[upstream-sync.md](upstream-sync.md) records the upstream commit the fork carries. An upstream take lands as a real merge commit, never a squash, so that upstream's commit is an ancestor of main and the next merge starts from the right base. Replace its hash when a merge lands.

When the fork changes a feature, add or edit its entry in the same change. A new entry's Commits line reads `none yet (named once it lands on the fork's main)`. A change that edits one existing entry leaves that line alone; one that edits several writes the same words after the names in the one entry it belongs to. When an upstream merge replaces an entry, set its status and name the upstream commit; when it is dropped, delete its file and its row.

Nobody names a landed commit by hand. `.github/workflows/fork-ledger.yml` does it on each push to main: it writes the commit's nine characters over the words above, or after the names in the only entry the commit edited, adds the release-notes exclusion and pushes both to main. A merge that keeps a branch's commits, rather than squashing them, lands many that edit no entry, or several without marking one: each such commit goes in the entry the branch's whole change belongs to, by the same reading the pull request check gave it, and fails when that branch has no one entry or when two merged branches that brought it disagree. A rebase merge or a fast-forward push lands a branch's commits with no merge commit, so the job reads the update of main that landed them, from GitHub's record of main's newest 100 updates, as that one change; a commit pushed in an update of its own, or by a force push, is placed by itself. On a pull request the same workflow fails a change whose entry it could not use, and says what to write; `pnpm check:changed` runs the same check before each push, once the branch has a commit, and `node .capabilities/name-landed.mjs --check origin/main` runs it alone.

After the naming, the same run on main checks the ledger with verify.sh, so an entry that names by hand a commit editing only this folder or the release notes, or a status line verify.sh does not read, fails the run of the push that brought it; when GitHub drops that waiting run for a newer push, the newer run, which checks the whole ledger again, fails instead. A commit that lands on main after the naming push is left to the next run, which names it first.

When the run on main fails, it names the commit it could not place. Run `git fetch origin main`, then `node .capabilities/name-commit.mjs <commit> <entry>` on a branch (`--main <ref>` if the fork's main is not `origin/main`), and land the two files it writes under a `docs(fork): name the landed ... in .capabilities` subject. It refuses, saying why, when the naming is wrong or the line carries wording it does not know.

The release note a change adds is also what people read in Settings under What's in this build: `node .capabilities/contents.mjs` prints the list a build of this checkout would carry, from the entries marked kept here and the changes not named yet.

The scripts' tests: `node --test .capabilities/test/*.test.mjs`.
