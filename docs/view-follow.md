# The window title and Next tab follow the view

A voice tool such as Talon chooses its commands by the app and the window's title, and runs Infinitary's commands by name from command search.
Two switches in Settings → Keyboard, both on by default, let it follow the view the keyboard is in: **Window title names the view** and **Next tab follows the view**.
Each is this computer's look (`windowTitleNamesView` and `nextTabFollowsView` in `src/shared/preferences.ts`), saved and sent to views as the other appearance switches are; the first mate turns each on or off when asked (`src/shared/viewFollowActions.ts`).

## Where the keyboard is

Both read one place (`windowPlaceOf`, `src/renderer/src/app/areaTabs.ts`): Settings while it is open, else the view the home's stage shows - the list, the stack or the conversation (`centerView`, `src/renderer/src/app/stack.ts`).
With views side by side (`docs/keyboard.md`, "Side-by-side views") it is the column that holds the keyboard, or the one it was last in while focus is outside them all, such as in the message box or command search; before the keyboard reached a column, the stack's.

## The window title

The document's title, which the window takes as its own, is the app's name, the view, then the view's shown tab, joined by a space, a hyphen and a space (`followWindowTitle`, `src/renderer/src/app/windowTitle.ts`):

| Where the keyboard is | Window title |
| --- | --- |
| The conversation, Everything | `Infinitary - Conversation - Everything` |
| The conversation, Cards | `Infinitary - Conversation - Cards` |
| A card on the stack | `Infinitary - Stack` |
| A task's tab on the stack | `Infinitary - Stack - Timeline`, and Info, Cards, Files, Activity, Crewmate or Browser |
| The list of cards | `Infinitary - List` |
| Settings | `Infinitary - Settings - Keyboard`, or the shown tab's name |
| Window title names the view off | `Infinitary` |

The words are the ones the window draws - the view switch's, the conversation's, the task strip's and the Settings tabs' - so the title follows the window's language.
The title is written again whenever the store, a lent area's tabs, focus or the language changes; focus going into a card's frame is read after the window's blur.
The window draws no title bar on any system (`src/main/mainWindow.ts`), so the title is read rather than seen in it: the taskbar, the system's window lists and accessibility tools, voice tools among them, name the window by it.

## Next tab and Previous tab

While Next tab follows the view is on, `cards.next-tab` and `cards.previous-tab` step the tabs of the area the keyboard is in, going round at either end (`areaTabStep`):

- in the conversation, Everything and Cards, as pressing the view switch does; the keyboard stays where it was, so the message box keeps it, and a view pill that held it moves with the view;
- in Settings, the tabs in their column's order, the chosen tab taking focus, as the arrows on the tabs do (`docs/keyboard.md`, "Lists and Settings").

Each area lends its tabs while it is drawn (`useConversationViewTabs` and `useSettingsAreaTabs`), as a task card lends its strip (`docs/task-card-tabs.md`); at a phone's width Settings draws no tabs and lends none.
Everywhere else, and with the switch off, they step the shown task card's strip as before (`docs/keyboard.md`, "Who runs a window command"), and command search's refusal reads the same answer, so a row is offered exactly where the command moves.

## Tests

`areaTabs.test.ts` and `windowTitle.test.ts` check the place, the steps and the titles for each view; `commandRefusals.test.ts` checks the offered and refused rows; `tests/e2e/view-title-tabs.spec.ts` walks the window's real title and Next tab and Previous tab run by name from command search, with both switches on and off.
