import type { LedgerEntry } from "../helpers/firstmateLedger";

export default [
  // The fork's trim of its own text moved the action names out of app_change's schema to
  // app_state's bare read, and the code block sentence to the guide read before a card shows code.
  {
    rule: "app_change's action names and schemas are app_state's",
    home: { tool: "app_change" },
    says: "Apply a catalog action (names and schemas: app_state).",
  },
  {
    rule: "a bare app_state read lists the action names",
    home: { tool: "app_state" },
    says: "Bare: each area's action names; area answers a line for each",
  },
  {
    rule: "a card's block of code names its language",
    home: { guide: "figures" },
    says: 'A block of code is <pre><code class="language-ts">, naming its language',
  },
  {
    rule: "the figures guide is read before a card shows code",
    home: "core",
    says: "figures - before a card that draws a figure or shows code;",
  },
  // The trim after the screen step text drops the user's words for handle from
  // spawn_crewmate's shape.decision_cards, whose values its enum holds.
  {
    rule: "shape.decision_cards takes handle only from the user's words for Just handle it",
    home: { guide: "task-settings" },
    says: 'handle (Just handle it, also spawn_crewmate shape.decision_cards, set only from the user\'s words in a request such as "do not hand me a card for this, just handle it")',
  },
] satisfies LedgerEntry[];
