# Anon mode

Anon mode draws the names that say who a person is as stand-ins, so a screenshot of the window, a card, a panel or the card overlay can be shared.
It is the Anon mode switch in Settings → Appearance, on by default in every home, as the fork ships each feature; command search's "Turn anon mode on or off" (`anon.toggle`) and the first mate's `anon-mode` line of the action catalog (`src/shared/fork_anonActions.ts`) turn it too.
It only changes what a window draws: no saved record, no message, no card and nothing sent to a model or a project host changes.

## What it hides

`anonRules` (`src/renderer/src/fork_anon/anonNames.ts`) learns the names from the app's own records, and `anonMasker` (`src/shared/fork_anonMask.ts`) writes a text with them.

- **Accounts.**
  A Claude sign-in shows as the name the panels and published views already give it, "Account 2" by its place (`panelSignInNames`, `docs/personal-panels.md`), so a screenshot of Settings and one of a panel name an account alike.
  Every other account, on this computer or one that runs work, takes the next number after them.
  An account's label, its identity, the login of its token, the names its allowance readings carry, its sign-in addresses and the part of each address before its "@" all show as that name.
  A label the vault writes for an account it has no name for, "Personal" or "Account #2", stays as written.
- **People.**
  A project host's login, the name and address commits are written as and each part of that name, an integration's account, the macOS user a computer runs as and the person a computer is named for ("Sam’s MacBook Pro") show as `•••`.
  A Claude login's organization shows as `•••` too.
- **Addresses.**
  An email address no account has shows as `•••@•••`, wherever it is written.
- **Home folders.**
  The user folder in a home path, `/Users/<name>/` or `C:\Users\<name>\`, shows as `•••`.

Names are matched as whole words in any letter case, the longer of two first, so `sharedclaude2` never shows as an alias with a 2 after it.
A name shorter than three letters or all digits is never hidden as words, as it would hide those letters everywhere.
A label that is a plain word, such as an account named "Work", or an address whose part before its "@" is one, such as `work@example.com`, hides that word wherever the window writes it.
Anything shaped like an address shows as `•••@•••` even when it is not one, such as `git@github.com` in a clone address, and the part after `/users/` or `/home/` in any letter case shows as `•••` even in a web address, such as a project host's `/users/<name>` page.
A person's name no record holds, such as one a crewmate wrote in a report, is not known and shows as written.

## The window

`startWindowAnon` (`src/renderer/src/fork_anon/anonWindow.ts`) writes every text node of the window and its `title`, `aria-label`, `alt` and `placeholder` attributes as the masker answers, in place, and keeps what it replaced.
A mutation observer masks each change before the next paint, so a name is never drawn first and hidden after, and turning anon mode off puts every word back.
A text box, a select's value and anything editable keep their words, so a message, a rename or a search goes out as typed.
`useAnonMode` (`src/renderer/src/fork_anon/useAnonMode.ts`) follows the look and re-reads the records when the allowance readings, project hosts, integrations, devices or other computers' sign-ins change.
The card overlay's page (`docs/card-overlay.md`) runs it too, since the overlay floats over other apps and a screenshot of the screen shows its card.

## Cards and panels

A card's or a panel's page never receives the names: while anon mode is on, its bridge (`src/shared/plugins/fork_frameAnonScript.ts`) hands the window each text and attribute it shows as it is drawn and changed (`anon-text`), and the window's `FrameAnon` (`src/renderer/src/fork_anon/frameAnon.ts`) answers with only the texts that read otherwise (`anon-mark`).
A text waits drawn in no color, through the CSS Custom Highlight API, from the moment it is drawn until its answer, and the frame itself stays unseen from a document's birth until the first answer (`anonWaitFrame`, at most four seconds).
The bridge's Copy takes a block's words as written, so a drafted email copies with its real address.
Turning anon mode off, or the names changing, sends `anon` again and the page puts every text back first.

## Taking words

Words a person takes from what anon mode draws are its stand-ins: a Cursorless hat's take, bring and copy (`docs/hats.md`), visual mode's `y` in a card's body and a selection copied with ⌘C all read the drawn text, so a brought name reaches the message box, and the first mate, as `Account 1` or `•••`.
Only the bridge's Copy takes the real words; turning anon mode off draws the real words again, and every way of taking words takes them.

## What it does not reach

The iPhone, iPad and Android apps draw names as before.
A system notification, a picture, a canvas drawing such as Usage Wrapped's, and a file the window opens show their words as written.
A single text in a card's or a panel's page longer than about four million characters is never sent to the window and shows as written (`FRAME_ANON_CHARS_MAX`).

## The setting

The look carries `anonMode`; the `anon-mode` settings row is written only while it is off (`docs/saved-data-compatibility.md`, "Anon mode").
A view is sent the field only when its hello lists the `anon-mode` change, since an older view's strict look refuses a field it does not know.
A journey's launch saves the row off before the app starts and a journey about anon mode names `anon: true` (`tests/e2e/fork_anonOff.ts`). So does a journey that starts a first mate by command and has a window join it, since the window takes that home's look: the command launcher (`tests/e2e/commandRun.ts`), `run-control.spec.ts` and `web-view-sign-in.spec.ts` save it off beside the daily lock. Each browser test's home saves it off too (`tests/helpers/browserFreshHome.ts`).
