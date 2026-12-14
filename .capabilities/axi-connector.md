# infinitary-axi served as an MCP connector

- Status: kept (compared with upstream main 9eb601623 and release v0.8.17 df7f49162; the abilities and consents ticks, the card answers and the window-only refusal reasons with upstream main e217a3e23 and release v0.8.18 3941e74d6; the resources, asked grants, past list, media content and picks with upstream main a7151cc9a)
- Commits: `cef552639` `c00170783` `449ec8adf` `57d52a71d` `3146be8cc` `aaf10d1d2`, and the commit titled feat(connector): resources, asked grants, past cards, media content and picks on cards
- Upstream change: none

## What

The app serves infinitary-axi as an MCP connector on this computer, with grants, a card gate and a Settings section for connectors.

In that section, a connected service's abilities and consents are ticks the captain changes at any time without removing the service. A tick sends one change through `inf:connector:allowed`, applied to the lists as they stand, so quick presses do not overwrite each other, and it raises no new connect card. A cleared ability or consent applies on the service's next call; a newly ticked ability's tools appear once the program lists its tools again. A window whose home does not list the `connector-allowed` change shows the lists as words, as before.

A program allowed to answer cards answers them as the window does. `choose` sends what the window's footer click sends (`windowAnswers.ts`): the default button waits for every required answer, a question left out goes as the window sends it, and an option the card does not offer is refused. It answers with the card as it stands after the press, and a card redrawn or closed since the program read it is not pressed: the answer carries the card as it is now. `card` lists each question's options from `questionReadings` in src/shared/cardQuestions.ts, which `recommendedAnswers` in src/core/pi/cardLint.ts reads too, and marks the buttons only the window presses; a chat numbers only the options a press accepts. A program without the answer ability or a consent reads which choices are held back and why.

`reply` under a card carries answers only for a program allowed to answer cards, and the card's author reads them as the same reply sent from the window. A program without that ability is not offered answers on `reply`, reads why, and is refused with that reason if it sends them; its words alone still reach the thread.

A button only the window presses is refused with the reason for its kind (`windowOnlyReason` in src/core/connector/grants.ts): the connect card's own buttons and the app's choices that spend, install, reach or keep a secret set what a program may do, spend or keep secret; a standing write makes a yes standing for later writes; and an open button, such as Open Settings, opens a window screen only the person at the window opens, so a program's press would close the card with nothing opened. The same buttons are refused as before.

A program finds any task by its key, open, closed at any age or dropped: `tasks` with `search` puts the task with exactly that key first from the key index, then the newest matches of its words, the board's and then the closed work the board leaves out. Every tool that names a task by key reads it from the key index, and `cards` with a task's key lists every card that task showed, open and past, which `card` reads by id. A client of one project reads a past card of its project at any age, and is refused another project's task in the same words as an unknown key.

A program allowed to read reads four MCP resources, `infinitary://cards`, `infinitary://conversation`, `infinitary://card/{id}` and `infinitary://task/{key}`, each the JSON its tool answers, and subscribes to them: `ResourceWatch` tells each subscribed session once when one changes, through the launcher's listen. A paused program, one without read and a client of one project hear nothing, and a client is served no resources. `cards` with `past` lists the cards closed most recently, newest first, with how each ended; a client's list keeps only the cards `pastOf` keeps. `card_media` answers as MCP content: a picture as an image, a whole sound clip as audio, anything else as an embedded resource.

A program asks for abilities and consents with `--abilities` and `--grants` on `infinitary-axi mcp`, which come ticked on its connect card. A press refused for a consent the program does not hold shows on the card in the window: the footer and the button name the program and the button, and only the captain's click presses it.

## Why

Other agent tools on the computer can use the crew's commands through MCP.

Before the ticks, Pause and Remove were a connected service's only changes, so allowing an ability missed on the connect card meant removing the program and connecting it again.

Before the card answers, `choose` sent the answers as the program gave them rather than as the window's footer would, answered without the card as it stood after the press, and every reply under a card that carried answers was refused. Before the refusal reasons, every window-only button gave the setting reason, which is true only of the connect card's buttons and the app's own spending, installing, reaching and secret choices.

Before the resources, a program learned of a change to a card or the conversation only by reading again; before the asked grants, every connect card ticked the same abilities whatever the program needed; `cards` with `past` answered only a note; `card_media` answered JSON text a client could not show; and a refused press showed only as words in Settings and the refusal, not on the card.

Before the task search, `tasks` with `search` read only the closed history the board leaves out, so it missed every live task and every task closed this week, and its 50-row cap could cut a key that newer goals name; a client lost a past card once its task left the board, and `cards` listed no past card at all.

## Where it lives

src/core/connector, src/shared/connector.ts, src/renderer/src/settings/ConnectorsSection.tsx, docs/connector.md

The ticks add `ConnectorStore.tick` and `connectorTickSchema`, src/renderer/src/settings/integrations.css, src/shared/contract-changes/connector-allowed.md, tests/e2e/connector-ticks.spec.ts, the docs site's Integrations page in every language, and the `inf:connector:allowed` channel (`setConnectorAllowed` in the window's API) beside the fork's pause and remove lines in upstream's src/shared/channels/signIns.ts, src/shared/windowApi.ts, src/preload/api.ts, src/shared/actionCoverage.ts and src/core/dispatcher.ts.

The card answers add src/core/connector/windowAnswers.ts and change src/core/connector/connectorTools.ts and connector.ts; they move `recommendedAnswers`' reading of a card's questions into `questionReadings` in upstream's src/shared/cardQuestions.ts, which src/core/pi/cardLint.ts imports, and add to the docs site's Integrations page in every language. The refusal reasons change src/core/connector/grants.ts and cardGate.ts. Their tests are in src/core/connector/connector.test.ts and src/core/orchestrator/cardActions.connector.test.ts.

The resources, asked grants, past list, media content and picks add src/core/connector/resourceWatch.ts and src/renderer/src/app/stage/connectorPicks.ts, and change src/core/connector/connector.ts, connectorTools.ts, store.ts and homeConnector.ts, src/core/axi/captainCommands.ts, commandDoor.ts and protocol.ts, the infinitary-axi launcher and its copies in resources/axi-bin, src/core/storage/cardStore.ts (the cards closed most recently), src/core/services.ts and upstream's src/renderer/src/app/stage/StackedCard.tsx (the pick line). Their words are in every catalog language, and their tests are in src/core/connector/connector.test.ts, connectorClient.test.ts, resourceWatch.test.ts, src/core/axi/connectorLauncher.test.ts and tests/browser/card-connector-pick.test.tsx.

The task search changes src/core/connector/connectorTools.ts and reads upstream's existing `inf:tasks:keys`, `inf:tasks:board`, `inf:tasks:search` and `inf:tasks:detail` unchanged; its tests are in src/core/axi/connectorLauncher.test.ts and src/core/connector/connectorClient.test.ts.

## Checked against upstream

No upstream file serves infinitary-axi as a connector. Upstream's MCP work since the sync point (b79ba621e, f2b8220bc) is about the crew signing in to web MCP servers and limiting loopback MCP addresses, the other direction.

Upstream main e217a3e23 and v0.8.18 still have no src/core/connector, no `inf:connector` channel and no Connected services section on the docs site's Integrations page, so the ticks extend the fork's own connector.

The card answers and the refusal reasons were compared with the same two: neither has src/core/connector or `questionReadings`. Upstream's own way to answer a card from outside the window is `infinitary-axi card act` (docs/axi-commands.md), run from the person's own shell with the window's authority; it has no grants, no held-back choices and no window-only refusals, which belong to the fork's connector. Upstream's `recommendedAnswers` in cardLint.ts still reads the questions itself; v0.8.18's one change to cardLint.ts leaves a ready plan's Critique button out of a decision's button count.

The task search was compared with upstream main e217a3e23: it has no src/core/connector, and its own `task search` command in src/core/axi/captainCommands.ts already reads the board and the closed history together, which the connector's search now matches and extends with the key index.

Upstream main a7151cc9a has no src/core/connector and serves no MCP resources; its StackedCard.tsx draws no line about a connected program.

## For the merge

Keep. Through a conflict in upstream's signIns.ts, windowApi.ts, preload/api.ts, actionCoverage.ts or dispatcher.ts, keep `inf:connector:allowed` and `setConnectorAllowed` beside the fork's `inf:connector:pause` and `inf:connector:remove` and their `pauseConnector` and `removeConnector`, and regenerate docs/contract.json with `scripts/generate-contract.ts` rather than merging it.

v0.8.18 adds `cardFormKey` to src/shared/cardQuestions.ts at the place where the fork adds `questionReadings`: keep both functions. Keep the fork's `recommendedAnswers` reading `questionReadings`, so the connector, the chat and the automatic choice read a card's questions the same way.
