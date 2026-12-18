# Card export

One card, open or closed, as a single self-contained web page (`infinitary-card-axi export`, the `export_card` tool, `src/core/clientCopy/cardExport.ts`).
It shares the client copy's renderer (`docs/client-copy.md`) and its refusals; it is the host's own export, never a plugin read.

## The command

`infinitary-card-axi export <card id> --out <file>.html` writes the page and answers `Wrote card <id> as one page to <path>.` The first mate has the same thing as the `export_card` tool, whose form has no `folder` and writes only inside its own folder; that file stays there until a crewmate is handed its path, since the first mate cannot open, attach or move it.
Every crewmate except an unsafe data reader has it, on this Mac and on a computer that runs work ("On a computer that runs work" below); a reader reads no card and writes no file (`docs/agents-reach.md`).
The command resolves a relative `--out` against the folder its shell is in and sends that folder with it (a crewmate's tool form has an optional `folder`, set by the command, which the registry names as the verb's `shellFolder`), so the file is bounded by the shell's folder, as the client copy's is, and the host never has to learn it.
A crewmate's tool form with no `folder` bounds the file by its working folder; the first mate's form takes none, so a page it writes never leaves its own folder.
`export_card`'s description is the one home of the rules the agent reads, and names no display product or setup.

## The setting

Settings, General has a switch, Let agents export a card as a page, on by default (`CardExportRow`, `src/renderer/src/settings/CardExportRow.tsx`).
The home keeps it (`inf:settings:card-export:get` and `:set`), so every window of every computer, and the first mate's `app_change` line (`card-export`, `src/shared/cardExportActions.ts`), read and change the one switch; the home reads no look of a computer that controls it.
While it is off the home refuses every export, naming Settings, General.
It is kept in a row of its own, `card-export`, written only while off, so an unset home reads on.

## What the page holds

| Part | Source |
| --- | --- |
| Heading | the card's title |
| Sender line | the card's author as catalog words: a crewmate or the first mate |
| Body | drawn by the client copy's renderer (`src/core/clientCopy/render.ts`) in a sandboxed frame that runs nothing, with the app's own look (`HostCapabilities.clientCopyStyle`) |
| Pictures | inlined as `data:` addresses (`inlinePictures`, `src/core/clientCopy/projection.ts`) |
| Diagrams | the stored drawings, as they are |
| Buttons | each label, the card's default marked and a catalog line saying to answer in Infinitary; no press does anything |

A closed card is drawn as the captain last saw it (`CardStore.past`).
Only a card the first mate or a crewmate wrote is exported: a card the host raised (a secret, account, integration or forge approval) carries paths, account labels and call inputs, so it is refused, as the client copy leaves host cards out (`CLIENT_COPY_AUTHORS`).
The page is one strict schema (`exportedCardSchema`, `src/core/clientCopy/cardPage.ts`): a field it does not name cannot be in it.
It never holds the thread, the captain's typed answers, paths, models, places or accounts, and which button was chosen is not marked.
The page carries the app's font faces as `data:` addresses (`HostCapabilities.clientCopyFonts`, `src/main/host/clientCopyFonts.ts`), follows the display's light or dark scheme with no script (`followDisplayScheme`), and loads nothing: its policy names only `data:` pictures and faces, inline styles and the one pinned script that sizes the frame.

## Refusals

The file lands inside the folder the shell was in, with the client copy's refusals (`targetOf`, `src/core/clientCopy/export.ts`): a name that is not `.html`, a path out of the folder or through a link out of it, a missing folder, and a target that is not a plain file.
These are checked before the home is asked and again when the page is written, through the client copy's own write (`writeClientCopyFile`), since the ask can be a long wait for a remote home.
The refusal says the folder the shell is in for the command, and the working folder for a tool call with no `folder` (`targetOf`'s `where`).
An unknown card id is refused by id, and a page over `CLIENT_COPY_PAGE_MAX_CHARS` (`src/shared/work.ts`) is refused at the home.

## On a computer that runs work

The work request `inf:work:export-card` (`WORK_TOOL_REQUESTS`, `src/shared/workTools.ts`; the contract change `card-export`) carries only the card's id; the home draws the page and the computer writes it into the crewmate's folder.
A home without the change leaves the tool unserved there.
Any card id the home holds, except a host card, can be exported by a task that has the tool.

## Tests

- `src/core/clientCopy/cardExport.test.ts`: the never-list on open and closed cards with a path, an account label, a file path and a step seeded in real fields, the strict schema, sender words, the refusal of a host card, a stored diagram, pictures, the page's policy, the refusals, a link swapped in during the ask, the tool's two bounds, the served words naming no display product or setup, the first mate's own-folder bound, the home setting turned off and on through its channel, and what the work request carries.
- `src/main/host/cardExportScheme.test.ts`: the scheme rewrite on the app's real look.
- `src/main/host/fontFacesAsData.test.ts`: every face of the design system's stylesheet comes out as a `data:` address.
- `src/core/axi/appToolPositional.test.ts`: the export verb's argument, the file resolved against the shell's folder, and that folder sent as the bound.
- `src/core/orchestrator/crewToolHooks.test.ts`: a crewmate has the tool and an unsafe data reader does not.
- `tests/browser/card-export-row.test.tsx` and `card-export-row-older-home.test.tsx`: Settings → General's row shows the home's value and turns it off, and is left out for a home that refuses the read.
- `tests/browser/card-export-page.test.ts`: the page drawn 1436 px wide in light and in dark, with its typefaces loaded, its default marked, and the policies of the page and of its frame refusing a remote picture and a remote typeface.
