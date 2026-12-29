# Trim the first mate core back under its budget after the screen step text

The prompt-budget check on main went red when cards learned to name the screen step they need: `screen_step`'s authoring sentence and parameter took the first mate core from 21,636 to 21,846 tokens against its 21,820 budget.
The authoring sentence is held word for word by the card authoring digest (`src/core/pi/piResources.test.ts`), and the parameter's field phrases by the Claude seat's carrier census (`src/core/claude/claudeToolSurface.test.ts`), so the fork's own words give only the parameter's opening "Optional:", which the schema already says.
The rest comes from two of upstream's own later trims, taken word for word ahead of the merge that brings them: the two core rewordings of f5bf6cdf3a7, and the shape sentence 984ef72c756 drops.
That commit's other parts, serving the `origin` and `ask_id` pointers bare, are not taken: upstream's `origin` gained a field label first so a command's template still names its ids, and the fork has no such label.

The first mate core now reads 21,814 tokens, 6 under its budget; the largest crewmate reading is 33,598, 194 under its budget, 10 characters shorter than before.
This is a narrow trim, not a return to the 90% target (19,638 tokens): the change is kept to the smallest one that passes.
The words cost nothing: about 32 tokens leave the first mate core and about 3 leave each crewmate reading, and no rule gains a new home.
Neither budget changes, and no protected sentence, test expectation or pinned digest does.

## Schema fields the comparison does not list

`node scripts/served-sentences.ts` reads descriptions only.
`emit_card`'s `screen_step` is still left out of the tool's required fields on both runtimes, so the schema still says it is optional; its own `where`, `kind` and `why_only_you` stay required and `open` optional.

## Marked served sentences

From `node scripts/served-sentences.ts` comparing main with this change.
The crewmate's bridged command-help line repeats the tool line it bridges and carries the same mark.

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
4. tool spawn_crewmate · shape
   - Before: "Set each only as its rule says and omit the rest."
   - Mark: dropped as a repeat, as upstream's 984ef72c756 drops it; the core says "Pass only known facts in spawn_crewmate's shape.", and each field keeps its own rule. `tests/firstmate-fixed-context.test.ts`'s ledger names that home.

Crewmate:

5. tool emit_card · screen_step
   - Mark: as 3.
6. command infinitary-card-axi emit · --screen-step
   - Mark: as 3.
