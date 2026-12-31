# Screen commands from the first mate

The phone's hello lists `window-run-phone`,
so the first mate hands it `inf:window:run` and `inf:window:commands` as `inf:view:ask` live frames and the phone answers each by `inf:view:answer` (`PhoneSession.answerWindowRun`).
`PhoneWindowRuns` (`kit`) holds the rules and reads the table generated from `src/shared/windowRun.ts`,
so no id is copied here;
every command in it answers on this app,
as on the iPhone,
and any other id answers in words that it is not on the phone.
`PhoneRunHome` (`kit`) is the `PhoneRunScreen`,
which the workspace registers beside the call's voice moves (`PhoneVoiceMover`) and fills with the same moves,
so a command answers whichever tab shows and with the swipe deck as with the row:
next,
previous and Go to a card bring Home forward and turn it by `session.show`,
bringing a put-aside card back and letting a held-back one through the project focus;
Go to a task opens its record as a tap on its row does,
reading the closed rows first when the board left them out;
the tab commands go through the record's own tab request (`RecordVoiceTabs`);
the message box command brings Home forward and focuses it.
The shown card's page presses Done or Decline through the same `noteDone` and `choose` as its buttons,
a secrets card's included,
and registers them in `RunPane` while it is shown,
in the row and in the deck.
A card awaiting its author, or one put aside while the phone is out of reach, is answered in words that it cannot be shown now; a card pane not drawn yet answers try again.
On a wide window with the card maximized no message box is drawn, so the message box command answers that it is not on the phone's screen and sets nothing to focus later.
`PhoneWindowRunsTest` holds the answers against a stand-in screen,
and `PhoneScreensTest` and `CardDeckTest` send the asks through the stand-in computer;
the iPhone shares the command table and the words (`docs/ios.md`) and differs in one rule:
it refuses a Decline that opens something on the computer,
which Android presses.
