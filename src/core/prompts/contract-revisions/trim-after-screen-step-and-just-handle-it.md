# Trim both served prompts back under their budgets after the screen step and Just handle it text

The prompt-budget check on main went red when cards learned to name the screen step they need: `screen_step`'s authoring sentence and parameter, 840 characters, took the first mate core from 21,636 to 21,846 tokens against its 21,820 budget.
Just handle it then took the core to 21,951 and the largest crewmate reading (Claude, a pull request at the Careful level) to 33,849 against its 33,792 budget, with two more crewmate readings over.

The fork's own new words go first, each a repeat or a description of what the app does:

- `screen_step` loses its opening "Optional:" and its sentence on the cards the app marks itself. The authoring sentence and the field phrases stay: the card authoring digest (`src/core/pi/piResources.test.ts`) and the Claude seat's carrier census (`src/core/claude/claudeToolSurface.test.ts`) hold them word for word.
- `emit_card`'s `reason` no longer lists the six values its enum holds.
- `spawn_crewmate`'s `shape.decision_cards` no longer lists the values its enum holds, nor the user's words for handle, which the task-settings guide says.

The rest is upstream's own later trims, taken word for word ahead of the merge that brings them: the two core rewordings of f5bf6cdf3a7, the shape sentence 984ef72c756 drops, and nine of 8cff206d7c0's drops of what the app does or answers.
984ef72c756's bare `origin` and `ask_id` pointers are not taken: upstream gave `origin` a field label first so a command's template still names its ids, and the fork has no such label.

The first mate core now reads 21,807 tokens, 13 under its budget, and the largest crewmate reading 33,777, 15 under.
This is a narrow trim, not a return to the 90% target (19,638 and 30,412 tokens): the change is kept to the smallest one that passes.
The words cost nothing: about 144 tokens leave the first mate core and about 72 leave the largest crewmate reading, and no rule gains a new home.
Neither budget changes, and no protected sentence, test expectation or pinned digest does.

## Schema fields the comparison does not list

`node scripts/served-sentences.ts` reads descriptions only.
`emit_card`'s `screen_step` is still left out of the tool's required fields on both runtimes, so the schema still says it is optional; its own `where`, `kind` and `why_only_you` stay required and `open` optional.
`emit_card`'s `reason` and `spawn_crewmate`'s `shape.decision_cards` still serve their values as an enum, and a command's help shows them as the flag's type.

## Marked served sentences

From `node scripts/served-sentences.ts` comparing main with this change.
The crewmate's bridged command-help lines repeat the tool lines they bridge and carry the same marks.

First mate:

1. prompt
   - Before: "Own the captain's outcome, not just the current message: act or ask when new facts show the fleet falling short."
   - After: "Own the captain's outcome beyond this message: act or ask when new facts show the fleet falling short."
   - Mark: kept; upstream's f5bf6cdf3a7 word for word.
2. prompt, GUIDES
   - Before: "When a guide's moment comes, read it whole before your first other tool call of the turn with app_state read firstmate.guide, args {"name": "<guide>"}, and follow it as if it were written here; read it again after a summary of this conversation."
   - After: "Read an applicable guide whole before other tool calls that turn: app_state read firstmate.guide, args {"name": "<guide>"}. Follow it like this prompt; reread after a conversation summary."
   - Mark: kept; upstream's f5bf6cdf3a7 word for word. A guide applies when the index's moment for it comes, which the index after these sentences names for each guide.
3. tool emit_card · screen_step
   - Before: "Optional: where (a computer's name, phone or task browser), kind (...), open (...), why_only_you (one line)."
   - After: "where (a computer's name, phone or task browser), kind (...), open (...), why_only_you (one line)."
   - Mark: dropped "Optional:" as a repeat; `screen_step` is not among `emit_card`'s required fields, and the authoring text says when a card takes it.
4. tool emit_card · screen_step
   - Before: "The app sets it on browser hand-offs, Secrets cards and steps with a terminal command or a site."
   - Mark: dropped; it describes what the app does and asks nothing of the author. The host's mark wins over a declared one (`docs/card-authoring.md`, "A card for the captain's screen"), so an author's own mark on such a card changes nothing.
5. tool spawn_crewmate · shape
   - Before: "Set each only as its rule says and omit the rest."
   - Mark: dropped as a repeat, as upstream's 984ef72c756 drops it; the core says "Pass only known facts in spawn_crewmate's shape.", and each field keeps its own rule. `tests/firstmate-fixed-context.test.ts`'s ledger names that home.
6. tool spawn_crewmate · shape
   - Before: "decision_cards: Only when the user said in words how to handle decisions for this task: "handle" for "do not hand me a card for this, just handle it" (Just handle it), "ask", "recommend" or "choose" as update_task decision_cards."
   - After: "decision_cards: Only when the user said in words how to handle decisions for this task, as update_task decision_cards."
   - Mark: dropped the values and the user's words for handle as repeats. The field's enum holds ask, recommend, choose and handle; `update_task`'s `decision_cards` sends what each does to the task-settings guide, which the first mate reads before setting a task's Decision cards and which says "handle (Just handle it, also spawn_crewmate shape.decision_cards, set only from the user's words in a request such as "do not hand me a card for this, just handle it")". The ledger names that home.
7. tool spawn_crewmate · shape
   - Before: "repairs_batch: True only on the one task you start to repair a project's held batch, as its wake says."
   - After: "repairs_batch: True only on the one task you start to repair a project's held batch."
   - Mark: dropped "as its wake says"; upstream's 8cff206d7c0 word for word: it describes what the app answers.
8. tool spawn_crewmate · from_card
   - Before: "Card id whose captain reply this work answers, yours or one a crewmate's report names; the app writes a line there naming the task."
   - After: "Card id whose captain reply this work answers, yours or one a crewmate's report names."
   - Mark: dropped "the app writes a line there naming the task"; upstream's 8cff206d7c0 word for word: it describes what the app does.
9. tool update_task · correct_required_action
   - Before: "Captain reports a mistaken confirmation: reopen its durable operation, keeping history."
   - After: "Captain reports a mistaken confirmation: reopen its operation."
   - Mark: kept; upstream's 8cff206d7c0 word for word. The operation is the one the confirmation closed; that it is durable and keeps its history is what the app does.
10. tool supervision_log
    - Before: "Read triaged routine fleet events: task, verdict and summary, newest first."
    - After: "Read triaged routine fleet events."
    - Mark: dropped ": task, verdict and summary, newest first"; upstream's 8cff206d7c0 word for word: it describes the answer the read shows.
11. tool flag_duplicate
    - Before: "It tells a crewmate card's author."
    - Mark: dropped; upstream's 8cff206d7c0 word for word: it describes what the app does.
12. tool install_plugin
    - Before: "Add a panel or runbook on the captain's word: from npm (a package, optionally @version), a git address (optionally #tag, branch or commit), or a folder on this computer (a full path)."
    - After: "Add a panel or runbook on the captain's word: from npm (a package, optionally @version), a git address (optionally #tag, branch or commit), or a folder on this computer."
    - Mark: dropped "(a full path)" as a repeat; upstream's 8cff206d7c0 word for word. `spec` still says "The package, git address or full folder path to add".
13. tool install_plugin
    - Before: "A declared replacement turns the named built-in off."
    - Mark: dropped; upstream's 8cff206d7c0 word for word: it describes what the app does.

Crewmate:

14. tool emit_card · screen_step, both sentences
    - Mark: as 3 and 4.
15. tool emit_card · files
    - Before: "Files for the captain to open, edit, attach or send (absolute or working-copy-relative paths, <=1 GB each); app keeps copies and Save moves them to Downloads."
    - After: "Files for the captain to open, edit, attach or send (absolute or working-copy-relative paths, <=1 GB each)."
    - Mark: dropped "app keeps copies and Save moves them to Downloads"; upstream's 8cff206d7c0 word for word: it describes what the app does.
16. tool emit_card · reads
    - Before: "A revision passes the list again; a closed card keeps what it last drew."
    - After: "A revision passes the list again."
    - Mark: dropped "a closed card keeps what it last drew"; upstream's 8cff206d7c0 word for word: it describes what the app does.
17. tool emit_card · reason
    - Before: "Only on a decision card of a task set to Just handle it: why the choice is the user's, one of captain-only, outside, irreversible, changes-earlier, beyond-ask, no-clear-winner, as your brief says."
    - After: "Only on a decision card of a task set to Just handle it: why the choice is the user's, as your brief says."
    - Mark: dropped the six values as a repeat; the field's enum holds them, and the brief names each reason.
18. command infinitary-card-axi emit · --screen-step, --files, --reads and --reason
    - Mark: as 14 to 17.
