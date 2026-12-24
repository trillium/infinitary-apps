/**
 * What marks a task row as a step the first mate promised in a note or
 * thread reply to a captain message and the app filed from its typed
 * `owes` list (`docs/task-capture.md`, "Promised steps stay open"): the
 * message, the card and the step's place in that card's list. The mark is
 * what a revision or a restart reads, so a step is filed once.
 */
export type OwedStepRow = {
  ask: string;
  card: string;
  index: number;
  title: string;
  goal: string;
};

/** One step the first mate owes, as its `owes` list carries it. */
export type OwedStep = { title: string; goal: string };
