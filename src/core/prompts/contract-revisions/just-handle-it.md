# Just handle it: a fourth Decision cards value

INA-482's approved plan, part setting, adds Just handle it (`handle`) beside Ask me, Recommend defaults and Decide automatically.
The captain's words: "I also want in infinitary a request setting that is basically 'do not hand me a card for this just handle it' ... like make the basic decisions in the beginning and only come back to hand me the harder stuff."
They chose "Also merge green, reviewed work in your own projects", decisions "Listed on the task, with no card", and a careful review.

What the first mate is now told:

- `update_task` `decision_cards` and `spawn_crewmate` `shape.decision_cards` take `handle`, set only from the captain's words in a request. A task's follow-ups, children and review take its value; a task with no project may take it, except lessons and tasks reading strangers' words.
- Just handle it makes the task's autonomy read on in the captain's own projects, never in a project whose work goes to someone else's, unless the captain or the task asked otherwise.

What a crewmate is now told, in its brief, only while its task reads Just handle it:

- Make routine calls itself and record each with `progress`'s new `decided` entry: question, choice, why and how to change it.
- A choice is the user's, and the only kind a decision card raises, for one of six reasons: only the user can give it (a sign-in, secret, spending, signing, real data, a device in their hand, or a direction that says to ask); it goes outside their projects or upstream; it cannot be undone in one step; it changes an earlier choice, a standing direction or the vision; it goes beyond the ask; or two good answers with no clear winner. All else is routine.
- A decision card names its reason in the new `reason` field, and the card lint refuses a decision without one, saying to decide and record it instead; a consent, merge, browser hand-off or validation card needs none.
- Ask every harder choice it foresees together on one early card, asking ahead for foreseeable consents; such a card waits with its recommended answers picked, and the app's choice is never the user's consent.

The brief line adds about 330 tokens for a task on Just handle it only; the fixed context grows by about 60 tokens (the `reason` and `decided` parameters and the `handle` value).
