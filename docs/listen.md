# Infinitary Listen

Infinitary Listen is a second, smaller app on the same first mate: it shows a card's charts and pictures, and speaks the rest.
It is for a person who looks at the figures and listens, instead of reading.
The agents write their cards as they always do; Listen builds its spoken version from each card itself.
The main window is unchanged and still shows every card whole.

## How it is built

Listen is its own Electron app in `src/listen/`, built by `electron.vite.listen.config.ts` into `out/listen/`.
It reaches the first mate through the local door (`docs/connection.md`, "The local door"), with the same `LocalWindow` link Infinitary's own window uses, so it acts as the captain's own window.
Its hello lists every contract change the window lists but `window-asks`, `home-move-reach-devices`, `screen-pictures` and `connector-every-button` (`LISTEN_CHANGES`, `src/listen/main/link.ts`).
The first mate sends an ask meant for this computer's window to the newest connection listing those (`docs/view.md`, "What the first mate asks of a window"), and Listen answers none, so the main window is still the one asked however late Listen connects.
It therefore runs on the computer where the first mate lives, and reaches no other computer's first mate.
It reads the window's card stack (`inf:cards:list` and the `inf:cards` push), each card's pictures (`inf:cards:picture`) and the captain's look (`inf:settings:appearance:get` and the `inf:shell:preferences` push).
It presses a button with `inf:cards:act`, and a note's own button with `inf:cards:note-done`, the same requests the window sends.
It reads only the cards the window's stack shows: ready, on the stage, not put away and not answered (`stageCards`).

Its main process alone speaks to the first mate (`src/listen/main/`).
Its window holds no card's body: it asks the main process for one card's figures, spoken points and choices over the channels in `src/listen/shared/view.ts`.
A press is read against `listenActSchema` and the card as it was read before anything is sent on (`ListenHome.act`).

Listen keeps its own folder, `<app data>/infinitary-listen`, which holds its kept summaries and nothing of the first mate's.
`INFINITARY_LISTEN_HOME` names another first mate's folder, and `INFINITARY_LISTEN_DATA` another folder of Listen's own, as its journey does.

## What the window shows

The window shows one card at a time: a line with the card's place in the stack and its title, its figures, and the field the person's dictation types into.
A figure is a `<figure>`, a drawing or picture outside one, or a tradeoff table the app draws as a chart, captioned with its question (`figuresOf`).
A merge card's risk chart, which the main window's card chrome draws from the card's risk and never its body (`docs/card-authoring.md`, "The risk chart"), comes first, drawn from the same geometry (`riskRadarGeometry`) with rings twice as large and labels the main window's size, with every axis named and the caption "How risky this change is".
A figure folded in a `<details>` stays away, as the rest of what a card folds is for reading.
The card's paragraphs, headings, questions and buttons are never drawn.
A card with no figure shows the quiet line "This card has no charts."
Figures taller than the window scroll: the Down and Up arrow keys, or the words down and up, bring the next or the previous stretch into view, and each card opens at its top.

The figures are drawn in a frame that runs no script and loads nothing from outside (`figureDocument`).
A figure's scripts, event handlers, links and controls are taken out before it is drawn.
A card's own pictures are inlined from the first mate by their minted names; a picture from anywhere else is left out.
The window and its figures follow the captain's light or dark look as the main window's appearance setting changes; a color theme stays the main window's.

## What it says

When a card comes to the front, Listen says "Card 2 of 5" and its title, then the card's main points, then its questions and its choices.
The points come from the Claude client on the same computer, which condenses the card into a few short spoken sentences, its answer first (`claudeCondense`).
The client runs headless with a small fast model, no tools, no saved session and nothing but the card's words on its input.
It reads none of the person's own Claude settings, hooks or memory, as the app's own Claude sessions read none (`--setting-sources=` with no source, and `CLAUDE_SESSION_ENV`).
One card is condensed at a time, and the card shown now goes next: a card paged past before its turn is condensed when it is shown again, so paging through cards starts no client per card.
The words it reads are the card's title and the card's own words, the reading the task record keeps (`cardWords`), with its buttons named so it leaves them out (`modelText`).
A card is condensed once: Listen keeps its points in `summaries.json` in its own folder, keyed by the card's title, body and language, and keeps the newest 300 cards.
A folder Listen cannot write keeps the points for that run only, and the card is still spoken.
A card whose words change is condensed again.

With no Claude client, or one that fails, answers in another shape or takes longer than 30 seconds, Listen speaks the card's outline instead: its lead sentence and each section's first sentence (`outlinePoints`).
A card the client failed on is spoken from its outline until Listen starts again.

Listen speaks through the computer's own voice in the language the main window uses.
A new say stops whatever is still being said, so two things are never heard at once.
A new card arriving while Listen is open is announced by its title, and a card answered in the main window leaves Listen's stack without a restart.

## Answering by voice

Listen hears words, never sound: the person's own dictation types into its field, which keeps the focus, and Enter sends them.
A number, an ordinal or the words of one offered label picks that option or choice; words that name nothing, or name two labels, pick nothing and Listen says what it heard.
A card's questions come first, one at a time, each with its options by number; an optional one can be skipped, which keeps the card's own answer.
A button that needs a question answered first says so and asks it.
Every press waits for a spoken yes, except a note's Got it, which is sent at once.
A button only the main window presses, one that opens a screen or page of the window or goes with what is typed in its fields, is named as such and never pressed.
A button that grants a consent, such as allowing a cost, is pressed after the same spoken yes, as the first mate presses it on the captain's typed words.
After a press, Listen says what it sent and moves to the next card; a refusal, or an error such as the first mate out of reach, is said with its reason, and the choices are offered again.

These words work at any time: repeat (the question or choices again), summary (the whole card from its title), choices, next, back, stop, down and up; skip passes an optional question.
Escape stops speaking, Page Down and Page Up move to the next and the previous card, and the Down and Up arrows scroll the figures.
The words Listen hears are in the catalog (`src/shared/i18n/messages/en/listen.json`), in English only: every other language shows them in English (`.capabilities/english-only/messages.txt`, `docs/i18n.md`, "Translating").

## Running it

`pnpm listen` builds Listen from a working copy and opens it; `pnpm listen build` only builds it.
Run it on the computer where Infinitary's first mate lives, while Infinitary is running.
It takes the terminal's environment, as `pnpm dev` does.
Listen is not packaged or signed; it runs from source beside the installed app.

## Which Claude account it uses

The Claude client signs in as the terminal's own Claude login.
`INFINITARY_LISTEN_CLAUDE_CONFIG` names another Claude configuration folder to sign in from.
`INFINITARY_CLAUDE_CLI` names the client to run, as it does for the main app.
Each condensing is one call to a small model, which counts against that account's plan.

## Tests

`tests/e2e/listen.spec.ts` launches the main app on an isolated folder and Listen on its local door, with a stand-in Claude client that counts its calls and a recorder in place of the computer's voice.
With Listen open, it also asks the first mate for the window's commands and reads the main window's answer.
The unit tests beside each file in `src/listen/` own what each part decides: which figures are drawn, the outline, the words heard, the spoken exchange, kept summaries and refused presses.
