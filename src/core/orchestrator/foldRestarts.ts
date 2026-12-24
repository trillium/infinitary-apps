import type { InboxRow, InboxStore } from "../storage/inboxStore";
import type { CrewmateRestart } from "./crewSession";
import type { TurnFacts } from "./turnWakes";

type RestartFacts = Extract<TurnFacts, { kind: "conversation-restart" }>;

/**
 * Makes a task's waiting restart messages one, so its next turn reads one copy
 * of its brief. The newest row carries it, being the only one sure to be still
 * undelivered; the others are acked.
 *
 * - The newest reason stands, since the host matches it to open the next
 *   conversation fresh (`waitingRestart`). "Could not be reopened" says least,
 *   so an older reason stands in its place, under the newest `from`.
 * - Older words told nowhere else ride beside it (`also`).
 * - The earlier transcript is the newest conversation's that took a turn. A
 *   restart queued after a row was handed to a turn replaces a conversation
 *   that took it; with none, every later one is empty and the oldest stands.
 */
export function foldRestarts(inbox: InboxStore, taskId: string): void {
  const rows = [...inbox.allFor(taskId), ...inbox.inFlight(taskId)]
    .flatMap((row) =>
      row.facts?.kind === "conversation-restart" && row.escalatedAt === null && row.stuckAt === null
        ? [{ id: row.id, served: row.lastAttemptAt !== null, facts: row.facts }]
        : [],
    )
    .sort((a, b) => a.id - b.id);
  const newest = rows.at(-1);
  if (!newest || rows.length < 2) return;
  const told =
    rows.findLast((row) => row.facts.restart.changed !== "unopenable")?.facts ?? newest.facts;
  const briefed = rows.findLast((row) => row.facts.brief)?.facts;
  const lastServed = rows.findLastIndex((row) => row.served);
  const earlier = (
    rows.slice(lastServed + 1).find((row) => row.facts.earlier) ??
    rows.find((row) => row.facts.earlier)
  )?.facts.earlier;
  const also = new Map(
    rows
      .flatMap(({ facts }) => [...(facts.also ?? []), facts.restart])
      .filter(toldOnlyHere)
      .map((restart) => [toldAs(restart), restart]),
  );
  also.delete(toldAs(told.restart));
  const { brief: _brief, reviewRest: _rest, earlier: _earlier, also: _also, ...reason } = told;
  const facts: RestartFacts = {
    ...reason,
    restart: { ...reason.restart, from: newest.facts.restart.from } as CrewmateRestart,
    ...(also.size ? { also: [...also.values()] } : {}),
    ...(briefed?.brief ? { brief: briefed.brief } : {}),
    ...(briefed?.reviewRest ? { reviewRest: true } : {}),
    ...(earlier ? { earlier } : {}),
  };
  if (inbox.revise(newest.id, { facts })) inbox.ack(rows.slice(0, -1).map((row) => row.id));
}

/** Which words a restart tells: each move off a computer out of reach left its own work there. */
function toldAs(restart: CrewmateRestart): string {
  return restart.changed === "computer" && restart.leftBehind
    ? `${restart.leftBehind.on} ${restart.leftBehind.head}`
    : String(restart.changed);
}

/** A repair's rules, what a move left behind and a crash's warning. */
function toldOnlyHere(restart: CrewmateRestart): boolean {
  if (restart.changed === "computer") return restart.leftBehind !== undefined;
  return restart.changed === "repair" || restart.changed === "crashed";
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
