import { taskChannels } from "@shared/channels/tasks";
import { foldForSearch } from "@shared/searchText";
import type { TaskView } from "@shared/tasks";
import { z } from "zod";
import type { ConnectorHost } from "./connectorTools";
import { ROWS, text } from "./fork_toolParts";
import { ToolRefused } from "./toolRefusals";

/**
 * Fork: how a connected service finds a task by its key or its words, and
 * the `tasks`, `task` and `activity` tools that read one (docs/connector.md,
 * "The tools").
 */

/** A task as the board, the key index and the closed history answer it. */
export type TaskRow = Pick<
  TaskView,
  "id" | "key" | "projectId" | "title" | "goal" | "status" | "activity" | "closedReason"
>;

/** What `inf:tasks:keys` takes: words it refuses, such as ones longer than a key, name no task. */
const KEYS_REQUEST = taskChannels["inf:tasks:keys"].request;

export const noTask = (key: string) =>
  `No task ${key}; tasks searches every task by its key or words`;

/** One task as tasks lists it: its state, and how it closed once it has. */
function taskLine(task: TaskRow): Record<string, unknown> {
  return {
    key: task.key,
    title: task.title,
    status: task.status,
    ...(task.closedReason ? { closed_reason: task.closedReason } : {}),
    ...(task.activity ? { activity: task.activity } : {}),
  };
}

type TaskHost = Pick<ConnectorHost, "dispatch" | "laneOf">;

export class TaskReads {
  constructor(private readonly host: TaskHost) {}

  /** The task with exactly this key, open or closed at any age, from the record's key index. */
  private async byKey(key: string): Promise<TaskRow | undefined> {
    const wanted = key.trim();
    if (!KEYS_REQUEST.safeParse([[wanted]]).success) return undefined;
    const found = (await this.host.dispatch("inf:tasks:keys", [[wanted]])) as TaskRow[];
    return found.find((one) => one.key.toUpperCase() === wanted.toUpperCase());
  }

  private async taskOf(key: string): Promise<TaskRow> {
    const found = await this.byKey(key);
    if (!found) throw new ToolRefused(noTask(key));
    return found;
  }

  /**
   * The task with exactly that key first, open or closed at any age, then
   * the newest tasks whose key, title or goal holds the words: the board's
   * live and recent rows, then the closed history the board no longer lists.
   * Each read alone misses tasks: the history leaves out every row the board
   * lists, and its newest-first cap can cut an older task whose key newer
   * goals name.
   */
  private async findTasks(words: string): Promise<TaskRow[]> {
    const needle = foldForSearch(words.trim());
    if (!needle) return [];
    const [keyed, board, older] = await Promise.all([
      this.byKey(words),
      this.host.dispatch("inf:tasks:board", []) as Promise<{ tasks: TaskRow[] }>,
      this.host.dispatch("inf:tasks:search", [words]) as Promise<TaskRow[]>,
    ]);
    const onBoard = board.tasks.filter((one) =>
      [one.key, one.title, one.goal ?? ""].some((field) => foldForSearch(field).includes(needle)),
    );
    const seen = new Set<string>();
    return [...(keyed ? [keyed] : []), ...onBoard, ...older].filter((one) => {
      if (seen.has(one.id)) return false;
      seen.add(one.id);
      return true;
    });
  }
}

export function taskReadTools(tasks: TaskReads, host: TaskHost) {
  const task = text(64);
  return [
    {
      name: "tasks",
      ability: "read" as const,
      description:
        "The task board: live work and work closed this week. With search, the task with exactly that key comes first, open, closed at any age or dropped; then the newest tasks whose key, title or goal holds the words, so narrower words reach older ones.",
      input: z.strictObject({ search: text(200).optional() }),
      run: async (input: { search?: string }) => {
        const rows = input.search
          ? await tasks.findTasks(input.search)
          : ((await host.dispatch("inf:tasks:board", [])) as { tasks: TaskRow[] }).tasks;
        return { tasks: rows.slice(0, ROWS * 2).map(taskLine) };
      },
    },
    {
      name: "task",
      ability: "read" as const,
      description:
        "One task by key, open or closed at any age: its goal, state, what it waits on, how it closed and the cards it showed. A task pinned to one model of one account carries lane too: { asked, ran_on, kept }, where kept says whether it really ran on what was asked.",
      input: z.strictObject({ key: task }),
      run: async (input: { key: string }) => {
        const { id } = await tasks.taskOf(input.key);
        const detail = (await host.dispatch("inf:tasks:detail", [id])) as object;
        const lane = host.laneOf?.(id);
        return lane ? { ...detail, lane } : detail;
      },
    },
    {
      name: "activity",
      ability: "read" as const,
      description: "A crewmate's recent lines for one task.",
      input: z.strictObject({ key: task }),
      run: async (input: { key: string }) =>
        host.dispatch("inf:tasks:crewmate", [(await tasks.taskOf(input.key)).id]),
    },
  ];
}
