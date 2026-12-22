# Client copy

A client copy is one project's decisions and progress as a single read-only web page the captain can look at and send a client (`infinitary-client-copy-axi`, `src/core/clientCopy/`).
It is the host's own export: the crew asks, the host reads its stores and writes the file.
It is never a plugin read, because `primitives/live-reads.md` keeps no card-content read.

## The command

`infinitary-client-copy-axi export "<project name>" --out <file>.html [--title "<heading>"]` writes the page and answers the file and the number of tasks it holds (`docs/axi-commands.md`, "The client copy command").
Every crewmate has it, on this Mac and on a computer that runs work ("On a computer that runs work" below).
The project is named by its name or key; Scratch and the personal workspace are refused (exit 1), and an unknown or ambiguous name, a missing `--out` or a file that is not `.html` exits 2.
The file lands inside the folder the crewmate's shell was in: a path out of it, or through a link out of it, is refused, and an existing file is replaced only when it is a plain file.
`--title` is the page's heading; without it the heading is the catalog's "Project update", so the page never names the project unless the caller does.

One card has its own export (`docs/card-export.md`), which reuses this renderer and these refusals.

## What the page says

The projection is one strict schema (`src/core/clientCopy/projection.ts`): a field the schema does not name cannot be in it, and the builder writes each field from a typed source, never by spreading a record.

| Field | Source |
| --- | --- |
| Task title | the task's title |
| State | one of planned, in progress, waiting for a decision, finished, set aside, derived from the task's status and whether one of the crew's cards is open |
| Progress steps | the plan the task's crewmate last reported: each step's words and whether it is done, current, next or skipped |
| Closed cards | title, body, the buttons' labels, which label was chosen, the labels the answers picked from the card's own options, and the date it closed |
| Changes | the number and link of each merged pull request |

Every task of the project with at least one closed card of the crew's own is listed, newest activity first; nothing is marked or chosen by hand.
A card is listed when a crewmate or the first mate wrote it and it ended in a choice or a dismissal; a card the host raised (a stall, an integration or secret approval) and a card its author withdrew are not.
A task the host raised for delivery machinery is not listed.

The projection has no field for a model, provider, account, computer, folder path, cost, usage, thread line, report, evidence or another project's key or tasks, so the host never writes one.
A card body's own words are the crew's and pass as written (no scrubbing reads them), so a body can name any of them; the Client copies runbook's read of the bodies is what checks those words before a copy is sent.
The captain's own words are not on it either: an answer shows the labels of the options picked, never a value typed into a question, the words written under Something else or the card's own field.

## On a computer that runs work

A crewmate on another computer has the command when that computer lists the `client-copy-command` contract change; an older one has none, and its crewmate hears the command is missing.
The command checks the target file where the shell is, asks the home for the page with the work request `inf:work:client-copy`, and writes the answer there.
The home renders the page from its own stores, so the pictures and tasks never leave it except inside the page, and a task on any computer exports the same copy.

## The page

The page is one self-contained HTML file in the app's look: the design tokens and the card frame's base style, handed to the core by `HostCapabilities.clientCopyStyle` because the core imports no renderer file.
It loads nothing: its policy is `default-src 'none'` with inline styles, `data:` pictures, and the one script of its own pinned by its hash, which sizes each card's frame to its body, and again whenever the body's drawing changes size, such as a fold opening.
Each card body draws in a sandboxed frame with a policy of its own that allows no script and no network, so a body the crew wrote can draw and do no more.
Pictures a card kept are inlined as `data:` addresses (a picture is read only from its own task's folder); every other address of the app's frame scheme is emptied.
The page has no picture viewer, so every picture draws whole at the card's width, or its own when narrower: a picture group's pictures stack in order above its caption instead of a lead and thumbnails, and no picture stops at 360 px tall (`PAGE_FRAME_STYLE`, `src/core/clientCopy/render.ts`).
A proof log's line keeps its words and size as plain words, its button disabled, since the log's text is not on the page.
A link on the page opens in a new tab with `rel="noopener noreferrer"`.
The page is worded in the app's language and direction, and its dates in that language's form.

## Tests

`src/core/clientCopy/clientCopy.test.ts` holds the never-list (a model, provider, account, computer, folder path, report, thread line, other project's task and the captain's written-in words are each seeded in the real field a leak would read, and are absent from the page), the schema refusing an outside field, the author and ending filters, the labels-only answers, picture inlining, the page's policy and the export's refusals.
`tests/browser/client-copy-pictures.test.ts` draws an exported page in Chromium at a phone's width: every picture of a group and of an opened fold whole at the card's width, the frame growing and shrinking with the fold, and the proof log's line taking no focus.
