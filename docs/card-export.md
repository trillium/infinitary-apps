# Card export

One card, open or closed, as a single self-contained web page (`infinitary-card-axi export`, the `export_card` tool, `src/core/clientCopy/cardExport.ts`).
It shares the client copy's renderer (`docs/client-copy.md`) and its refusals; it is the host's own export, never a plugin read.

## The command

`infinitary-card-axi export <card id> --out <file>.html` writes the page and answers `Wrote card <id> as one page to <path>.` The first mate has the same thing as the `export_card` tool, writing inside its own folder.
Every crewmate has it, on this Mac and on a computer that runs work ("On a computer that runs work" below).
The command resolves a relative `--out` against the folder its shell is in, so the tool receives an absolute path; the host never learns the shell's folder.
`export_card`'s description is the one home of the rules the agent reads, and names no display product or setup.

## What the page holds

| Part | Source |
| --- | --- |
| Heading | the card's title |
| Sender line | the card's author as catalog words: a crewmate, the first mate or Infinitary |
| Body | drawn by the client copy's renderer (`src/core/clientCopy/render.ts`) in a sandboxed frame that runs nothing, with the app's own look (`HostCapabilities.clientCopyStyle`) |
| Pictures | inlined as `data:` addresses (`inlinePictures`, `src/core/clientCopy/projection.ts`) |
| Diagrams | the stored drawings, as they are |
| Buttons | each label, the card's default marked and a catalog line saying to answer in Infinitary; no press does anything |

A closed card is drawn as the captain last saw it (`CardStore.past`).
The page is one strict schema (`exportedCardSchema`, `src/core/clientCopy/cardPage.ts`): a field it does not name cannot be in it.
It never holds the thread, the captain's typed answers, paths, models, places or accounts, and which button was chosen is not marked.
The page carries the app's font faces as `data:` addresses (`HostCapabilities.clientCopyFonts`, `src/main/host/clientCopyFonts.ts`), follows the display's light or dark scheme with no script (`followDisplayScheme`), and loads nothing: its policy names only `data:` pictures and faces, inline styles and the one pinned script that sizes the frame.

## Refusals

The file lands inside the folder the shell was in, with the client copy's refusals (`targetOf`, `src/core/clientCopy/export.ts`): a name that is not `.html`, a path out of the folder or through a link out of it, a missing folder, and a target that is not a plain file.
These are checked before the home is asked.
An unknown card id is refused by id, and a page over `CARD_EXPORT_PAGE_MAX_CHARS` (`src/shared/cardExport.ts`) is refused at the home.

## On a computer that runs work

The work request `inf:work:export-card` (`WORK_TOOL_REQUESTS`, `src/shared/workTools.ts`; the contract change `card-export`) carries only the card's id; the home draws the page and the computer writes it into the crewmate's folder.
A home without the change leaves the tool unserved there.
Any card id the home holds can be exported by any task.

## Tests

- `src/core/clientCopy/cardExport.test.ts`: the never-list on open and closed cards, the strict schema, sender words, pictures, the page's policy, the scheme rewrite on the real look, the refusals and what the work request carries.
- `src/main/host/fontFacesAsData.test.ts`: every face of the design system's stylesheet comes out as a `data:` address.
- `tests/browser/card-export-page.test.ts`: the page drawn 1436 px wide in light and in dark, with its typefaces loaded, its default marked and nothing fetched.
