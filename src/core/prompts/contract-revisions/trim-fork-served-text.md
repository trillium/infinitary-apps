# Trim the fork's own served text back under both budgets

The first mate's core read 23,124 tokens against its 21,820 budget, and the largest crewmate reading 33,954 against 33,792.
Upstream's text alone read 21,919, and the fork's own added 1,205, so the fork's sentences could not bring the core under by themselves: this change also takes upstream's two later trims (`trim-first-mate-core-direction-text`, `trim-first-mate-tool-text-wakes-say`) word for word, and its short `app_state` index (`app-state-bare-index`), each with its own marked list.
The index keeps the fork's `onCitedWords` sentence, and its one-action read also answers the line's own words, which hold an action's rules, and for a click-only line what cited words do.
The core now reads 21,588 and the largest crewmate reading 33,778.
Neither budget changes, and no protected sentence does.

What moved, and the one home of each:

- The names of `app_change`'s actions: `app_state` with no area. The enum of 202 names was 936 tokens of every request, and a change already needs `app_state` for the action's value. An action named alone answers its line's words, which hold its rules and what its value takes.
- How to pick one change's target: the `target_project` line of a project that asks on each change, which is the only kind of project that takes one.
- The block of code sentence: the figures guide, which the first mate now also reads before a card that shows code. A crewmate still reads it in its prompt.

It stops short of the 90% target (19,638 and 30,412).
The fork's sentences that are left are used on ordinary turns or are held word for word by a test: the card authoring text by its digest, and the sentence on stopping a server by its port.

## Marked list (`node scripts/served-sentences.ts`), beyond the three upstream revisions' own

First mate:

1. prompt
   - Before: "...; ones from another name came through a program the captain allowed on a connect card, with the abilities and consents they ticked."
   - After: "...; another name is a program they allowed on a connect card, with the abilities and consents they ticked."
   - Mark: kept; "they" is the captain named in the same sentence.
2. prompt, GUIDES
   - Before: "figures - before a card that draws a figure;"
   - After: "figures - before a card that draws a figure or shows code;"
   - Mark: kept, and wider.
3. prompt
   - Before: "A block of code is <pre><code class="language-ts">, naming its language (...); a block with no language class gets no code scopes (...)."
   - Mark: moved word for word to the figures guide.
4. tool create_task · target
   - Before: "A change in a project asking on each change: where it belongs, from the project's own directions. The captain's card then defaults to it; leave it out and the card defaults to the fork."
   - After: "As the project's target_project says."
   - Mark: moved; that line says "on create_task pass target, original or fork, from the project's own directions, and target_reason, one line the captain's card quotes, such as which part only this fork's workflow needs. The card then defaults to target, or to the fork without one".
5. tool create_task · target_reason
   - Before: "With target: one line the card quotes, such as which part of the change only this fork's workflow needs."
   - Mark: moved; the same line, quoted above.
6. tool ask_secret, with its secrets
   - Before: "Give how when the captain must make or find it; give each a scope, and mark a file for one that is a whole file: the captain can then drop it, and you never read the drop folder." and, on secrets, "scope: one line, what the key must be allowed to do. file: true, or a name pattern such as AuthKey_*.p8."
   - After: "Give how when the captain must make or find it. You never read the drop folder." and, on secrets, "Give each a scope: one line, what the key must be allowed to do. file, for a whole file the captain can then drop: true, or a name pattern such as AuthKey_*.p8."
   - Mark: kept; what was said twice is said once, on secrets.
7. tool app_state
   - Before: "onCitedWords says what their typed words, cited with from, do with a line: runs it, opens its place in their window, or stays their click; readback true means it reads back first."
   - After: "onCitedWords: what their typed words, cited with from, do: runs it, opens its place in their window, or stays their click; readback true reads back first."
   - Mark: kept.
8. tool app_change
   - Before: "Apply a catalog action (schema: app_state)."
   - After: "Apply a catalog action (names and schemas: app_state)."
   - Mark: kept; it now also says where the names are.
9. tool app_change
   - Before: "The captain's typed or dictated words also run a hands or yours action when you cite them: from is ... (the last two with task); the host checks that the words are theirs and where they came from."
   - After: "The captain's typed or dictated words also run a hands or yours action, such as card-press for a card's button, when you cite them: from is ... (the last two with task)."
   - Mark: dropped "the host checks that the words are theirs and where they came from"; the host still checks, and its refusal says why. It asks nothing of the first mate.
10. tool app_change
    - Before: "...; run it only after the captain says yes in a message newer than that, passing readback with that id."
    - After: "...; run it only after the captain says yes in a newer message, passing readback with that id."
    - Mark: kept.
11. tool app_change · from
    - Before: "Where the captain's own words for this act were typed: turn, a card's id, crewmate-tab or standing."
    - Mark: dropped as a repeat; the description says "from is turn, the id of a card they replied under, crewmate-tab or standing (the last two with task)".
12. tool app_change · readback
    - Before: "The id a readback answered with."
    - Mark: dropped as a repeat; the description says "passing readback with that id".

First mate and crewmate, `gather_cards`:

13. - Before: "Gather 1 to 12 cards into one private page where the captain reviews and decides them together, in place of a long stack. Name each card by its id, as emit_card returned it or tasks lists it, with a title of at most 64 characters and, if it helps, a one-line why."
    - After: "Gather 1 to 12 cards into one private page where the captain reviews and decides them together, by the ids emit_card returned or tasks lists."
    - Mark: dropped "in place of a long stack", a reason and no instruction, and the title and why rules, which the schema holds (title required and at most 64 characters, why optional).
14. - Before: "The home checks every id: an unknown id is refused by name, and a closed card stays on the page, read-only."
    - Mark: dropped; the answer names each kept and refused id with its reason, and nothing is asked of the agent.
15. - Before: "The captain gets a note listing the cards, with Open the page and End the page; until the page is being served the call is refused and you show the cards with emit_card instead."
    - After: "The captain gets a note that opens or ends the page; the same ids again revise it. Refused until the page is served: use emit_card."
    - Mark: kept in fewer words; dropped that the note lists the cards, which it shows the captain and asks nothing of the agent.
16. - Before: "Your answer holds the page's id and the kept and refused ids, never the page's address."
    - Mark: dropped; it describes the answer the call shows.
17. - Before: "Naming the same ids again from the same task revises that note."
    - Mark: kept, as "the same ids again revise it".
18. - Before: "The page ends when every card on it is closed, after 7 days, or when the captain ends it."
    - Mark: dropped "when every card on it is closed, after 7 days"; the host ends the page, and nothing is asked of the agent.

Crewmate:

19. tool report · ready_for_review
    - Before: "...: the app starts the review as the captain's Review carefully does, and the first mate is not woken for it. Without it the first mate is woken as before."
    - After: "...: the app starts the review without waking the first mate."
    - Mark: kept; the comparison with the button and the default without the field are dropped, and the careful-change skill still says both ways a review starts.
20. prompt, the delivery judgment
    - Before: "A show_merge_card call that stops only because checks are still running stands for that version, story and asks_first: end your turn, and the app shows the card when they pass at that version; ..."
    - After: "A show_merge_card call stopped only by checks still running stands for that version, story and asks_first: end your turn, and the app shows the card when they pass; ..."
    - Mark: kept; the version is named once in the same sentence.
