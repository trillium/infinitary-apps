# Cards that no longer apply

An open card from a crewmate or the first mate can stop applying while it waits: its task closed, a newer card replaced it, or the captain's own words settled what it asks.
The captain then replies to a card that looks current and starts work on an old premise.
The stale card check finds such a card when a typed fact behind it moves, and ends it in place or marks it, with the reason in the app's words.
It is a decision use, `stale-cards` ("Cards that no longer apply", Settings, Intelligence, Decisions), on by default in every home (`src/shared/decisionUses.ts`).
Off, no pass reads a card, the record's facts or the captain's saved words, and nothing is asked, so cards behave as upstream's do.
The fork carries it (`.capabilities/stale-card-check.md`); upstream's own gap is its issue #1051.

## The facts

Each is read from the record, with the time it happened, never from a card's words; the model also reads a clipped detail of what moved (below) (`src/core/orchestrator/staleCardFacts.ts`):

- Its task closed (`closedAt`).
- Its author showed a newer card on the same task after the card's last revision.
- The captain chose one of another card's own buttons on the same task or project after that revision; a dismissal or a note's Got it is not a choice, and the line names the chosen card's task.
- The captain wrote a message about the same task or project after that revision or in the six hours before it, as the message is attached to its task when the pass runs.
- A task the card names closed or started after that revision.
  The same reader that links a task's key in a card names it, by short key or by the project's name.
- 24 hours passed since that revision.

The card's last revision is its newest revision's time (`card_revisions.replaced_at`), else its first writing.
A revision always restarts the clock.

## The cards it leaves out

The app's own cards (merge cards, app and Secrets cards), every consent card (an allowance offer, a live validation question, a browser hand-off, a button with an effect), required-action steps, a card its crewmate goes on from, a card waiting on its author's answer to a reply, a note that asks nothing, and the shown card while the captain has words, picks or notes unsent in it (`CardDrafts`).
A snoozed or put-aside card is checked like any other, so one that returns has been read within the last pass.

## The question

One question, `applies` (`STALE_CARD_QUESTION`, version `stale1`), per card, asked at most once an hour and only when the facts differ from the ones last asked about.
The last ask of each card is kept in the home's record (`stale_card_asks`), so a restart inside the hour asks nothing; a call that failed or came back unreadable still counts as an attempt, so the card waits the hour before the next ask, though its facts are not saved as answered.
It reads, for each fact that moved, a detail clipped to 300 characters (`STALE_DETAIL_LIMIT`): the captain's own words for a message, the other card's title and the button chosen, or the newer card's title.
The captain's words count from six hours before the card's last writing (`STALE_WORDS_BEFORE_MS`), since its author may have written it without them; the app's own line on the card names the fact and its time and never the words.
The app cannot tell a free-tier answering model from a billed one, so the use's Settings line says the captain's words go to it and names what is sent.
It reads the card's title, its buttons' labels, its words (`cardWords`) clipped to 4,000 characters with both ends, its author, and each fact with its time in the third person.
It answers `current`, `overtaken` or `unclear`, the abstention.
A pass asks at most 8 cards, in the order the stack lists them, so a first pass over a long stack spreads over the next passes, one every two minutes (`startStaleCards`).

## What it does

- `overtaken`: the card ends in place (`StaleCards.end`).
  Its row resolves as the author's withdrawal, so its task's gate lifts, and a card the captain had seen stays on the stack as an ended card: chip Ended, one Close, and the line "No longer applies:" with the newest fact and its time.
  The line is the app's words, saved as a fact (`cardStaleEndedLine`) so each window and both phones word it in their own language; the model chooses only among the three answers.
  The card's author is woken once with the fact (`card-no-longer-applies`) and whether the app kept the card as an ended card (`StaleCards.end` answers that), so it can show the card again with what changed.
- `unclear`: one app line goes at the top of the card's body (`data-inf-stale-card`), saying what changed and when.
  The buttons stay.
  A revision by the author replaces the body and so clears it; a later pass with newer facts replaces the line.
- `current`, a failed call, an unreadable answer and a use that is off change nothing.

An answer about a card its author revised or the captain chose on while the model read it is dropped.

## In the journeys

The check stays on in every journey, and by default it asks the person's own cheapest model (`docs/decision-models.md`), which in a journey is the shared stand-in (`tests/e2e/mockProvider.ts`).
The stand-in knows the question by its opening line (`tests/e2e/fork_staleCardStandIn.ts`) and answers `current` itself, so no journey's card ends or is marked and no scenario takes the question for a turn of its own.
It leaves the question out of `requestBodies` and `requestHeaders` too, as it does the reply check, since the question quotes the captain's words and a card's, markers included.
`tests/e2e/stale-cards.spec.ts` answers its questions through its own decision model stand-in (`answerDecisionsWithJev`), which the shared stand-in never sees.

## Settled choices

The plan's question "When the check finds a card no longer applies" was answered with its default: end when the check is sure (`overtaken`), mark when it cannot tell.
Mark only and end always are not built.
Both phones draw the ended card and a body line as they already draw an ended card and the app's marked words, so neither app changed; their generated words took the new messages.
