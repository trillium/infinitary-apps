import type { InboxRow, InboxStore } from "../storage/inboxStore";
import type { TurnFacts } from "./turnWakes";

type RestartFacts = Extract<TurnFacts, { kind: "conversation-restart" }>;

/**
 * Makes a task's waiting restart messages one, so its next turn reads one copy
 * of its brief. The newest row carries it, being the only one sure to be still
 * undelivered; the others are acked. Kept from the others: the earlier
 * transcript of the oldest, since every later one names a conversation that
 * took no turn, and the reason whose words no later restart repeats. The
 * newest restart's `from` stands, which `waitingRestart` matches against the
 * task's conversation.
 */
export function foldRestarts(inbox: InboxStore, taskId: string): void {
  const rows = [...inbox.allFor(taskId), ...inbox.inFlight(taskId)]
    .flatMap((row) =>
      row.facts?.kind === "conversation-restart" && row.escalatedAt === null && row.stuckAt === null
        ? [{ id: row.id, facts: row.facts }]
        : [],
    )
    .sort((a, b) => a.id - b.id);
  const newest = rows.at(-1);
  if (!newest || rows.length < 2) return;
  const told = rows.reduce((kept, row) => (weight(row.facts) >= weight(kept.facts) ? row : kept));
  const briefed = rows.findLast((row) => row.facts.brief)?.facts;
  const earlier = rows.find((row) => row.facts.earlier)?.facts.earlier;
  const { brief: _brief, reviewRest: _rest, earlier: _earlier, ...reason } = told.facts;
  const facts: RestartFacts = {
    ...reason,
    restart: { ...reason.restart, from: newest.facts.restart.from } as RestartFacts["restart"],
    ...(briefed?.brief ? { brief: briefed.brief } : {}),
    ...(briefed?.reviewRest ? { reviewRest: true } : {}),
    ...(earlier ? { earlier } : {}),
  };
  if (inbox.revise(newest.id, { facts })) inbox.ack(rows.slice(0, -1).map((row) => row.id));
}

/** A repair's rules and what a move left behind are told nowhere else; a failed reopen says least. */
function weight({ restart }: RestartFacts): number {
  if (restart.changed === "repair") return 3;
  if (restart.changed === "computer" && restart.leftBehind) return 2;
  return restart.changed === "unopenable" ? 0 : 1;
}

/** `rows` without the restart messages folded away since they were read. */
export function stillOnLane<Row extends Pick<InboxRow, "facts"> & { id?: number }>(
  inbox: InboxStore,
  rows: readonly Row[],
): Row[] {
  return rows.filter(
    (row) =>
      row.facts?.kind !== "conversation-restart" ||
      row.id === undefined ||
      inbox.get(row.id) !== undefined,
  );
}
