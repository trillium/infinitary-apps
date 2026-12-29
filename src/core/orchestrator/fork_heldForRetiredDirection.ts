import { type CrewStop, crewStopSchema } from "@shared/tasks";
import { seatTool } from "../axi/appToolWords";
import type { StandingDirections } from "../knowledge/directions";
import type { KnowledgeService } from "../knowledge/knowledgeService";
import type { TaskRecord } from "../storage/taskRecordTypes";
import type { TaskService } from "../tasks/taskService";
import type { KindWords, TypedWake } from "./wakes";

/**
 * A started task its crew stopped for a standing direction, whose direction
 * has since been retired (`HeldForRetiredDirection`).
 */
export type HeldForRetiredDirectionFacts = {
  kind: "held-for-retired-direction";
  task: { id: string; key: string; title: string };
  /** The retired direction as `d:<id>`, the revision that retired it and the wording it had. */
  direction: { id: string; revision: number; text: string };
  /** The stop that holds the task in the backlog, as its crew wrote it. */
  stop: CrewStop;
  /** The first mate recorded the captain's stop on it after the crew's stop, in the same stay. */
  captainStop: boolean;
};

/**
 * Whether stop words write a direction's whole `d:` id, as a card body writes
 * a finding's id for the app to link (docs/knowledge.md, "References in an
 * answer"): a longer id that only starts the same way names another direction.
 */
export function writesDirection(words: string, id: string): boolean {
  // A direction id holds only [a-z0-9-] (`directionChangeIdSchema`), so it needs no escaping.
  return new RegExp(`(?<![A-Za-z0-9_-])d:${id}(?![A-Za-z0-9_-])`).test(words);
}

/**
 * Work its crew stopped for a standing direction, woken when that direction
 * is retired (the captain's ask of Dec 29, 2026, after four tasks stopped
 * for a retired hard stop stayed in the backlog for two days). A task waits
 * in the backlog on a crew stop until a recorded start (docs/task-board.md,
 * "A stop the crew declared"), and the first mate's captain stop on it
 * silences the next-move check, so nothing told the first mate when the
 * direction the stop rested on ended.
 *
 * When a direction is retired, each started task whose current stay in the
 * backlog began with a crew stop that writes that direction's `d:` id gets
 * one wake to the first mate, which judges whether the retirement is what
 * it waited for and starts it. It reads only typed facts it holds - the
 * directions' revisions, the stop line and the captain's stop - finds the
 * id as written, and starts nothing.
 */
export class HeldForRetiredDirection {
  /** The retired directions at their revisions the last pass read; a pass with none new reads no task. */
  private seen: string | undefined;

  constructor(
    private readonly options: {
      directions: Pick<StandingDirections, "revisions" | "read">;
      tasks: Pick<TaskService, "listActive" | "latestWithObject"> & {
        starts: Pick<TaskService["starts"], "stoppedByCaptain">;
      };
      notify: (wake: TypedWake) => void;
      /** The fork's switch (`retired-direction-wakes`), on unless turned off. */
      on: () => boolean;
    },
  ) {}

  /**
   * Hear the knowledge collection's committed writes. Settling reads the
   * task record, so it runs after the write's notification, never inside it.
   */
  watch(knowledge: Pick<KnowledgeService, "onChange">): () => void {
    return knowledge.onChange(() => queueMicrotask(() => this.settle()));
  }

  /**
   * Wake the first mate about each held task whose direction is retired: at
   * start, for a retirement while the app was not running, and after each
   * knowledge write that retired one. The inbox keeps each wake to one per
   * stay and retirement, so a pass that reads the same facts again sends none.
   */
  settle(): void {
    if (!this.options.on()) return;
    const revisions = this.options.directions.revisions();
    if (!(revisions instanceof Map)) return;
    const retired = [...revisions]
      .filter(([, now]) => now.retired)
      .map(([id, now]) => ({ id, revision: now.revision }));
    const signature = retired
      .map(({ id, revision }) => `${id}:${revision}`)
      .sort()
      .join(",");
    if (signature === this.seen) return;
    this.seen = signature;
    if (retired.length === 0) return;
    for (const record of this.options.tasks.listActive()) {
      if (record.backlogSince == null) continue;
      const stop = this.stayStop(record);
      if (!stop) continue;
      const words = `${stop.why}\n${stop.until}`;
      for (const { id, revision } of retired) {
        if (!writesDirection(words, id)) continue;
        const read = this.options.directions.read({ id });
        this.options.notify({
          facts: {
            kind: "held-for-retired-direction",
            task: { id: record.id, key: record.key || record.id, title: record.title },
            direction: {
              id: `d:${id}`,
              revision,
              text: read.state === "ready" ? read.direction.text : "",
            },
            stop,
            captainStop: this.options.tasks.starts.stoppedByCaptain(record),
          },
          once: `held-for-retired-direction:${record.id}:${record.backlogSince}:${id}:${revision}`,
        });
      }
    }
  }

  /**
   * The crew stop that began the task's current stay in the backlog, read
   * past a later line in that stay, such as the first mate's captain stop,
   * which `TaskStarts.crewStopOf` stops at.
   */
  private stayStop(record: TaskRecord): CrewStop | undefined {
    if (record.kind !== "work" || record.backlogSince == null) return undefined;
    const line = this.options.tasks.latestWithObject(record.id, "note", "crewStop");
    if (!line || line.at < record.backlogSince || line.data?.backlog !== "entered")
      return undefined;
    const stop = crewStopSchema.safeParse(line.data?.crewStop);
    return stop.success ? stop.data : undefined;
  }
}

/** Words a crew wrote, ended with one full stop however they ended. */
function sentence(words: string): string {
  return `${words.trim().replace(/[.\s]+$/, "")}.`;
}

export const HELD_FOR_RETIRED_DIRECTION_WORDS: KindWords<HeldForRetiredDirectionFacts> = {
  "held-for-retired-direction": ({ task, direction, stop, captainStop }) => {
    // i18n-exempt: served to the first mate's model, never shown to a person
    const who = stop.by === "review" ? `its review ${stop.review ?? ""}`.trim() : "its crewmate";
    // i18n-exempt: served to the first mate's model, never shown to a person
    const captain = captainStop
      ? " You recorded the captain's stop on it for the same wait, which your start ends."
      : "";
    // i18n-exempt: served to the first mate's model, never shown to a person
    const wording = direction.text ? ` Its wording was: ${direction.text}` : "";
    // i18n-exempt: served to the first mate's model, never shown to a person
    return `[fm-op] Standing direction ${direction.id} was retired (revision ${direction.revision}). Task ${task.key} "${task.title}" waits in the backlog on a stop ${who} made for it: ${sentence(stop.why)} It waits until ${sentence(stop.until)}${captain} If the retirement is what it waits until, start it with ${seatTool("update_task")} start_now and reason naming the retirement of ${direction.id}. If it still waits on something else too, leave it and handle that wait as its stop says. You are told this once.${wording}`;
  },
};
