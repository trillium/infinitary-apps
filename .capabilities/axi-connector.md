# infinitary-axi served as an MCP connector

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162; the abilities and consents ticks, the card answers, the marks, the consents for every button and the admin programs with upstream main e217a3e23 and release v0.8.18 3941e74d6; the resources, asked grants, media content and picks with upstream main a7151cc9a)
- Commits: `cef552639` `c00170783` `449ec8adf` `57d52a71d` `3146be8cc` `aaf10d1d2` `b1600fb97` `21abfa8f3` `46eebe12d` `940ff1ec4` `97511370f` `41091423b` `552b40db8` `d31c74972`
- Upstream change: none
- Lifetime: permanent
- Remove when: upstream ships the same behavior
- Forwarded: no

## What

The app serves infinitary-axi as an MCP connector on this computer, with grants, a card gate and a Settings section for connectors.

In that section, a connected service's abilities and consents are ticks the captain changes at any time without removing the service. A tick sends one change through `inf:connector:allowed`, applied to the lists as they stand, so quick presses do not overwrite each other, and it raises no new connect card. A cleared ability or consent applies on the service's next call; a newly ticked ability's tools appear once the program lists its tools again. A window whose home does not list the `connector-allowed` change shows the lists as words, as before.

A program allowed to answer cards answers them as the window does. `choose` sends what the window's footer click sends (`windowAnswers.ts`): the default button waits for every required answer, a question left out goes as the window sends it, and an option the card does not offer is refused. It answers with the card as it stands after the press, and a card redrawn or closed since the program read it is not pressed: the answer carries the card as it is now. `card` lists each question's options from `questionReadings` in src/shared/cardQuestions.ts, which `recommendedAnswers` in src/core/pi/cardLint.ts reads too, and marks the buttons the program cannot press now; a chat numbers only the options a press accepts. A program without the answer ability or a consent reads which choices are held back and why.

`reply` under a card carries answers only for a program allowed to answer cards, and the card's author reads them as the same reply sent from the window. A program without that ability is not offered answers on `reply`, reads why, and is refused with that reason if it sends them; its words alone still reach the thread.

Every button a press alone can answer opens on a consent the captain ticks for the program. Beside the nine older consents, `standing` opens a yes that also stands for later writes, `spend` a choice of what may be spent, `account` an account's sign-in, token or switch, `install` a panel or a computer's update, `stop` Stop task, `app` the app's other own choices, a run card and the buttons that open a page, which open in the window on the first mate's computer, `secrets` a Secrets approval, and `connector` a connect card's Allow and Not now and the admin's tools below. None is ticked for a program connected before them. Five buttons stay the person's whatever is ticked (`windowOnlyReason` in src/core/connector/grants.ts): two go to Secrets with what the window's own fields hold, and three ask for an administrator's password.

A read says what a press would: `card` marks each button the program cannot press with `needs_grant` and every consent it lacks, or `window_only`; `cards`, `home` and `talk_to_first_mate` name the same marks under `held_back`. The marks and the refusal are one reading (`cardHolds` and `connectorCardGate` in src/core/connector/cardGate.ts), and the refusal names every tick the press still needs.

A program the captain ticked `connector` for is an admin: `programs` lists every program with what it holds, and `allow_program` lets one in with no connect card, gives or takes its abilities and consents in one write, and can make it an admin too. The two tools are served on that consent instead of an ability. A program answered Not now, or limited to one project, is refused to an admin and stays as the captain left it. The captain, or an agent they run in a shell of their own, reads them with `infinitary-axi program` and changes them with `program allow` and `program clear`, which a shell the app started for its crew is refused.

The grants live in `connector/connector.json` in the data folder, and an edit written there while the app runs is adopted before the next read or write, so it holds on the program's next call and the app's own later save keeps it. A file that does not read whole changes nothing until it does, and the app copies such a file beside itself, at start or while it runs, before its own write replaces it; an unknown name is skipped, and a one-project program gains nothing from an edit. A pick kept for one of the newer consents is saved apart, so an earlier build still opens the file. An edit that changes what a connected program holds writes the same Activity line as a change made in the app; one made while the app was closed is told at the next start, against `recorded`, which `store.ts` keeps in the file.

A program finds any task by its key, open, closed at any age or dropped: `tasks` with `search` puts the task with exactly that key first from the key index, then the newest matches of its words, the board's and then the closed work the board leaves out. Every tool that names a task by key reads it from the key index, and `cards` with a task's key lists every card that task showed, open and past, which `card` reads by id. A client of one project reads a past card of its project at any age, and is refused another project's task in the same words as an unknown key.

`cards` takes a JSON `filter`, one search over open and ended cards: status, words in the title or body, task, project, author, dates raised, changed and ended, and and, or and not groups, newest first, a page and a cursor at a time. With no filter it lists open cards as before. The core reads the filter and refuses a field or operator it does not know by name. A client of one project finds only its project's cards and may not search by author or project.

A program allowed to read reads four MCP resources, `infinitary://cards`, `infinitary://conversation`, `infinitary://card/{id}` and `infinitary://task/{key}`, each the JSON its tool answers, and subscribes to them: `ResourceWatch` tells each subscribed session once when one changes, through the launcher's listen. A paused program, one without read and a client of one project hear nothing, and a client is served no resources. `card_media` answers as MCP content: a picture as an image, a whole sound clip as audio, anything else as an embedded resource.

A program asks for abilities and consents with `--abilities` and `--grants` on `infinitary-axi mcp`, which come ticked on its connect card. A press refused for a consent the program does not hold shows on the card in the window: the footer and the button name the program and the button, and only the captain's click presses it.

## Why

Other agent tools on the computer can use the crew's commands through MCP.

Before the ticks, Pause and Remove were a connected service's only changes, so allowing an ability missed on the connect card meant removing the program and connecting it again.

Before the card answers, `choose` sent the answers as the program gave them rather than as the window's footer would, answered without the card as it stood after the press, and every reply under a card that carried answers was refused. Before the marks, a program learned that it lacked a consent only from the refusal of its press. Before the consents for every button, a standing yes, the app's own choices, its open buttons, a Secrets approval and a connect card were refused to every program, whatever the captain ticked for it.

Before the admin programs, only a tick in Settings or a connect card said what a program may do, so the captain could not have one program authorize another, nor have an agent write a grant: the running app wrote over an edit of the file. The app's own choices also shared one consent, so allowing a program to stop a task allowed it to spend and to switch accounts.

Before the press card, a refused press of a program was kept only as a line in Settings, so the captain learned of it by opening Settings and ticking the consent, with no way to say yes for one button or for everything; and a captain who wanted a program to do anything it asked had to tick every consent one by one, with each later consent unticked again.

Before the resources, a program learned of a change to a card or the conversation only by reading again; before the asked grants, every connect card ticked the same abilities whatever the program needed; `card_media` answered JSON text a client could not show; and a refused press showed only as words in Settings and the refusal, not on the card.

Before the task search, `tasks` with `search` read only the closed history the board leaves out, so it missed every live task and every task closed this week, and its 50-row cap could cut a key that newer goals name; a client lost a past card once its task left the board, and `cards` listed no past card at all.

Before the card search, a program reached a past card only by its id or through its task, so it could not ask which cards ended last week or which ones name a word.

## Where it lives

src/core/connector, src/shared/connector.ts, src/renderer/src/settings/ConnectorsSection.tsx, docs/connector.md

The card reads and the consent wording are in src/core/connector/connectorCardViews.ts and src/core/connector/connectorConsentWords.ts, split out of connectorTools.ts.

The ticks add `ConnectorStore.tick` and `connectorTickSchema`, src/renderer/src/settings/integrations.css, src/shared/contract-changes/connector-allowed.md, tests/e2e/connector-ticks.spec.ts, the docs site's Integrations page in every language, and the `inf:connector:allowed` channel (`setConnectorAllowed` in the window's API) beside the fork's pause and remove lines in upstream's src/shared/channels/signIns.ts, src/shared/windowApi.ts, src/preload/api.ts, src/shared/actionCoverage.ts and src/core/dispatcher.ts.

The card answers add src/core/connector/windowAnswers.ts and change src/core/connector/connectorTools.ts and connector.ts; they move `recommendedAnswers`' reading of a card's questions into `questionReadings` in upstream's src/shared/cardQuestions.ts, which src/core/pi/cardLint.ts imports, and add to the docs site's Integrations page in every language. The marks and the consents for every button change src/core/connector/grants.ts, cardGate.ts and homeConnector.ts, add `associatedTaskOf` to upstream's src/core/orchestrator/reviewCard.ts, which src/core/orchestrator/cardActions.ts reads in place of its own lines, and add src/shared/contract-changes/connector-every-button.md, with the older windows' reading in src/core/connection/cardCompatibility.ts and viewHello.ts. A press that opens a page adds the window ask `inf:window:open` beside the fork's `inf:window:run` in src/shared/channels/ownWindow.ts, windowAsks.ts, windowRun.ts, src/main/windowRuns.ts and src/core/windowRunChannels.ts, hands `showsAnother` from src/main/shell.ts through shellHome.ts to view/localWindow.ts so a window showing another first mate refuses it, and moves what upstream's `actOnCard` does with a press's effect into `openEffect` in src/renderer/src/app/cardActions.ts. Their tests are in src/core/connector/connector.test.ts, src/core/orchestrator/cardActions.connector.test.ts and src/main/shell.firstMates.test.ts.

The admin programs change `Connector.grant` and `withdrawCard`'s reason in src/core/connector/connector.ts, `takeEdits` and `settleCards` in store.ts, `served`, `programs` and `allow_program` in connectorTools.ts and `HOST_OP_PLACE` and `lacksToEnd` in grants.ts; they add the `program` command to upstream's src/core/axi/captainCommands.ts, the `{ add, remove }` shape of `connectorTickSchema` in src/shared/connector.ts and src/shared/contract-changes/connector-admin.md, and read `lacksToEnd` in upstream's src/core/orchestrator/hostOps.ts, with the older windows' reading beside the one above. Their tests are in src/core/connector/connector.test.ts, connectorClient.test.ts and grants.test.ts, src/core/orchestrator/cardActions.connector.test.ts, src/core/axi/captainCommands.test.ts and connectorLauncher.test.ts.

The press card adds `askPress` and the ask number in src/core/connector/connector.ts, `PressAsk`, `everything`, `noAsk`, `settlePress` and `addGrants` in store.ts, `ConnectorGrantRefused.words` in grants.ts, the `{ asks }` tick in src/shared/connector.ts, src/shared/contract-changes/connector-ask-on-refusal.md with the older windows' reading in cardCompatibility.ts and viewHello.ts, `readsConnectorButtons` in src/core/connection/taskAllow.ts, the refusal of an older button's id in upstream's src/core/orchestrator/cardActions.ts; the two new file fields `everything` and `noAsk`, and `pressAsk`, are dropped by an older build, and the host operations `connector-allow` and `connector-decline` take the arguments `press:<name>` and `everything:<name>`. Its tests are in src/core/orchestrator/cardActions.connectorAsk.test.ts and src/core/connection/taskAllow.test.ts.

The resources, asked grants, media content and picks add src/core/connector/fork_resourceWatch.ts, fork_resources.ts, fork_mediaContent.ts, fork_toolContent.ts and src/renderer/src/app/stage/fork_connectorPicks.ts, and change src/core/connector/connector.ts, connectorTools.ts and store.ts, src/core/axi/captainCommands.ts, commandDoor.ts and protocol.ts, the window's own door in src/main/windowDoor.ts (which refuses the listen), the infinitary-axi launcher and its copies in resources/axi-bin, and upstream's src/renderer/src/app/stage/StackedCard.tsx (the pick line). src/core/connector/fork_toolLayerShares.ts shares fork_toolContent.ts and fork_resources.ts, so tools reloaded from a checkout still answer media the app reads as media. Their words are in every catalog language, and their tests are in src/core/connector/fork_connectorResources.test.ts, connectorClient.test.ts, fork_resourceWatch.test.ts, src/core/axi/connectorLauncher.test.ts and tests/browser/fork_card-connector-pick.test.tsx.

The task search changes src/core/connector/connectorTools.ts and reads upstream's existing `inf:tasks:keys`, `inf:tasks:board`, `inf:tasks:search` and `inf:tasks:detail` unchanged; its tests are in src/core/axi/connectorLauncher.test.ts and src/core/connector/connectorClient.test.ts.

The card search adds src/shared/cardSearch.ts, src/core/storage/cardFilter.ts and cardSelection.ts, src/core/orchestrator/cardSearch.ts, src/core/connector/cardSearchTool.ts and src/shared/contract-changes/card-search.md, and the `inf:cards:search` channel in upstream's src/shared/channels/cards.ts and src/core/dispatcher.ts. It adds the `cards` read to upstream's src/core/recordReads, the `cards_ended_order` index to upstream's src/core/storage/queryIndexes.ts, `cardSearch` to upstream's services.ts and coreServices.ts, and its two limits files to scripts/limits.ts. It also adds an optional `listed` to upstream's `inf:cards:list` (src/shared/channels/cards.ts, src/core/dispatcher.ts and `EndedCards.stack` in src/core/orchestrator/endedCards.ts), so a program opens a card an automation's run card lists in its place. Its tests are beside those files, in src/core/connector/connector.test.ts and src/core/axi/connectorLauncher.test.ts, and one in upstream's src/core/storage/hotReads.test.ts.

## Checked against upstream

No upstream file serves infinitary-axi as a connector. Upstream's MCP work since the sync point (b79ba621e, f2b8220bc) is about the crew signing in to web MCP servers and limiting loopback MCP addresses, the other direction.

Upstream main e217a3e23 and v0.8.18 still have no src/core/connector, no `inf:connector` channel and no Connected services section on the docs site's Integrations page, so the ticks extend the fork's own connector.

The card answers, the marks and the consents for every button were compared with the same two: neither has src/core/connector or `questionReadings`. Upstream's own way to answer a card from outside the window is `infinitary-axi card act` (docs/axi-commands.md), run from the person's own shell with the window's authority; it has no grants, no marks and no held-back choices, which belong to the fork's connector. Upstream's `recommendedAnswers` in cardLint.ts still reads the questions itself; v0.8.18's one change to cardLint.ts leaves a ready plan's Critique button out of a decision's button count.

The admin programs were compared with upstream main e217a3e23 and v0.8.18: neither has a `program` command, a consent or a saved grant, so nothing there overlaps.

The press card was compared with the same: neither has a card raised for a connected program's refused press, an Allow everything, nor a switch for either.

The task search was compared with upstream main e217a3e23: it has no src/core/connector, and its own `task search` command in src/core/axi/captainCommands.ts already reads the board and the closed history together, which the connector's search now matches and extends with the key index.

The card search was compared with upstream main d89de8d2b: its cardSearchRows.ts finds open cards by their words in the window's command search, which the fork carries too, and nothing there searches ended cards, reads a filter or answers a program outside the window.

Connected services is the first box in Settings, Integrations while any program is recorded. Each connected program with no project limit has an Allow everything switch, one more tick of `inf:connector:allowed` (`{ everything }`) behind the `connector-allow-everything` contract change, classed `consent` in `actionCoverage`, with no tool for the crew or the first mate. On, the single ticks show as covered; off, they count again as they were. Every change of an ability, a consent or the switch, from Settings, an admin program, the command or the press card, writes one Activity line naming the program and the permission (`Connector.tick`). Neither exists upstream, which has no connector.

Upstream main a7151cc9a has no src/core/connector and serves no MCP resources; its StackedCard.tsx draws no line about a connected program.

## For the merge

Keep. Through a conflict in upstream's signIns.ts, windowApi.ts, preload/api.ts, actionCoverage.ts or dispatcher.ts, keep `inf:connector:allowed` and `setConnectorAllowed` beside the fork's `inf:connector:pause` and `inf:connector:remove` and their `pauseConnector` and `removeConnector`, and regenerate docs/contract.json with `scripts/generate-contract.ts` rather than merging it.

v0.8.18 adds `cardFormKey` to src/shared/cardQuestions.ts at the place where the fork adds `questionReadings`: keep both functions. Keep the fork's `recommendedAnswers` reading `questionReadings`, so the connector, the chat and the automatic choice read a card's questions the same way.

A host operation upstream adds to `HOST_OPS` needs a place in `HOST_OP_PLACE`, which the types ask for: name the narrowest consent that fits, and `app` only when none does.

Where upstream changes what `actOnCard` in src/renderer/src/app/cardActions.ts does with a press's effect, make the same change in `openEffect`, which the captain's click and a program's press share.

The connector's Settings requests (`inf:connector:*`) are answered in src/core/dispatcher/connectorHandlers.ts, which dispatcher.ts spreads in one line, and the `program` command lives in src/core/axi/windowProgramCommands.ts, built from captainCommands.ts's own helpers: upstream's size check (`node scripts/file-sizes.ts --headroom`) refuses a change that grows a code file past 1,800 lines, and both upstream files reached it after the merge of upstream's v0.8.20. Add a new connector request or verb there, never back in upstream's files.
