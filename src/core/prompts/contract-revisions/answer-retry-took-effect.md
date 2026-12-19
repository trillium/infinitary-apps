# The answer retry names what took effect

A page or window the first mate opened on the captain's words, such as the log in a computer's browser or Settings with a joining link, filed its operation and Activity line but counted nothing for the captain's message, so the answer retry told the first mate that nothing took effect after it.
The opened page now counts for the message as an applied `app_change` does.
An applied change ends no message, since a message is answered on a card (`docs/task-capture.md`, "How a message ends"), so the retry still comes when no card, thread line or reaction answers it, and its words now say what took effect.

What the first mate is now told:

- The `answer-missing` wake opens "The captain's message has no answer yet".
  When actions took effect after the message, it names their tools and says no card, thread line or reaction answers it; when none did, it says nothing took effect after it.
  The rest of the wake is unchanged, and the wake for work that ended unanswered keeps its own opening.

Homes: the wake alone.
The prompt and the tool surface are unchanged, so the fixed context does not grow, and no prompt or tool sentence moved (`scripts/served-sentences.ts` reads only those).
