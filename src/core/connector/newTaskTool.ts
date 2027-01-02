import type { TurnImage } from "@shared/cards";
import { AUTOMATIC_COMPUTER } from "@shared/placement";
import { TASK_TITLE_MAX } from "@shared/taskTitle";
import { z } from "zod";
import type { AdminForce } from "../computers/fork_accountAsk";
import type { LaunchedLane } from "../orchestrator/fork_launchTask";
import type { SpawnIntent } from "../orchestrator/intentBrief";
import { images } from "./fork_connectorPictures";
import { ToolRefused } from "./toolRefusals";

/**
 * The `new_task` tool (docs/connector.md, "Starting a task"): files one task
 * and starts a crewmate on it, through the same door as the first mate's
 * own spawn (`TaskIntake.commission`), with no turn of the first mate.
 */

/** What a start hands the crew; the project's own settings and the router decide the rest. */
export type NewTask = {
  title: string;
  intent: SpawnIntent;
  repoId?: string;
  priority?: number;
  /** Where the program said it runs; the crew resolves the name and refuses one that takes no work. */
  shape?: { runs_on_ask: string };
  /**
   * Fork: the one account the program said it runs on, as named, on the
   * computer `shape.runs_on_ask` names; the crew checks it before the task is
   * recorded and files it as `shape.account_ask` (docs/helper/fork_task-own-account.md).
   */
  accountAsk?: string;
  /** Fork: the one model beside that account, as named (docs/helper/fork_usage-lanes.md). */
  laneAsk?: string;
  /** Fork: go past that account's gates (docs/helper/fork_admin-force.md). */
  adminForce?: AdminForce;
  /** Fork: the pictures its crewmate starts with, kept on the task (`keepProgramPictures`). */
  images?: TurnImage[];
};

export type NewTaskDeps = {
  /** Records the task and starts it behind the answer; throws why nothing was started. */
  start: (task: NewTask) => Promise<{ taskId: string; lane?: LaunchedLane }>;
  /** The registered projects' repositories, as `inf:repos:list` answers them. */
  repos: () => Promise<{ id: string; name: string; kind: string }[]>;
  /** The key the record gave the new task. */
  keyOf: (taskId: string) => Promise<string>;
  /** Fork: whether the captain gave this program admin force; absent, no program has it. */
  mayForce?: (service: string) => boolean;
};

export type NewTaskAsked = {
  title: string;
  goal: string;
  words?: string;
  project?: string;
  constraints?: string[];
  images?: TurnImage[];
  read_only?: boolean;
  priority?: number;
  computer?: string;
  account?: string;
  model?: string;
  admin_force?: boolean;
};

const words = z.string().trim().min(1).max(20_000);

export async function repoOf(name: string, deps: Pick<NewTaskDeps, "repos">): Promise<string> {
  const projects = (await deps.repos()).filter((repo) => repo.kind === "project");
  const wanted = name.toLowerCase();
  const found = projects.find((repo) => repo.id === name || repo.name.toLowerCase() === wanted);
  if (!found)
    // i18n-exempt: answered to the connected program, never shown to a person
    throw new ToolRefused(
      `Nothing was started. No project is named ${name}. The projects: ${projects.map((repo) => repo.name).join(", ") || "none"}.`,
    );
  return found.id;
}

/**
 * Admin force is one exact launch on the captain's say: account, computer,
 * model and their words are all named, by a program they gave it to.
 */
export function assertMayForce(
  mayForce: NewTaskDeps["mayForce"],
  service: string,
  named: { account?: string; computer?: string; model?: string; words?: string },
  /** What the call would have done, as its refusal says nothing was: a launch starts, `move_task` moves. */
  did: "started" | "moved" = "started",
): void {
  const what = did === "moved" ? "move" : "launch";
  if (!mayForce?.(service))
    // i18n-exempt: answered to the connected program, never shown to a person
    throw new ToolRefused(
      `Nothing was ${did}. ${service} does not hold admin force. The captain gives it by setting adminForce on this program in the connector's file (docs/helper/fork_admin-force.md). Without admin_force the ${what} is checked by the account's own rules.`,
    );
  const missing = (["account", "computer", "model", "words"] as const).filter((key) => !named[key]);
  if (missing.length > 0)
    // i18n-exempt: answered to the connected program, never shown to a person
    throw new ToolRefused(
      `Nothing was ${did}. admin_force is for one exact ${what} on the captain's say: also name ${missing.join(", ")}.`,
    );
}

export function newTaskTool(deps: NewTaskDeps) {
  return {
    name: "new_task",
    ability: "run" as const,
    description:
      "File a new task and start a crewmate on it at once, as the first mate starts one, without asking the first mate. images go to that crewmate with its brief, also when the start waits. Every call starts another task and spends the captain's plan allowance, so look with tasks first and never repeat a call that answered. Answers { task, started }: the new task's key, which task, steer_task and task_button take. A start waits by itself for allowance, a model or a computer with room; task says what it waits on. Name computer only when the captain put the work on one. Name account, with computer, only when the captain named the account too: the task then runs on that one account of that computer and never on another, and a paused, signed-out, withheld or rule-skipped account or a computer out of reach is refused with what passes, with nothing filed or started. Name model, with account and computer, only when the captain named the model or its allowance (\"account 2's Fable week on the Ultra\"): the task then runs on that one model of that one account and no other for as long as it lives, waits for the reset when that allowance is spent, and answers lane too: { account, computer, model, buckets, unknown, waits }. usage_lanes lists what can be named. Set admin_force only when the captain asked for this launch to go past the account's gates: its pause, Use on and every Use when rule, agent caps included. It takes account, computer this-mac, model and words, changes no setting, holds for this task alone, and is refused to a program the captain did not give it to. A signed-out or withheld account is refused either way.",
    input: z.strictObject({
      title: z
        .string()
        .trim()
        .min(1)
        .max(TASK_TITLE_MAX)
        .describe('Sentence case, saying what it does, such as "Ship the bridge to alpha"'),
      goal: words.describe("One sentence saying what done looks like"),
      words: words
        .optional()
        .describe(
          "The captain's own words that asked for it, verbatim; leave out if there are none",
        ),
      project: z
        .string()
        .trim()
        .min(1)
        .max(200)
        .optional()
        .describe("The project it works in, by name; without one it works in no project"),
      constraints: z.array(words).max(20).optional().describe("What the work must keep to"),
      images: images.optional(),
      read_only: z
        .boolean()
        .optional()
        .describe("True for work that finds an answer and changes nothing"),
      priority: z.number().int().min(0).max(3).optional().describe("0 is the most urgent"),
      computer: z
        .string()
        .trim()
        .min(1)
        .max(200)
        .optional()
        .describe(
          "The computer it runs on, by its name, or this-mac for the first mate's own; leave out to follow the project's Runs on",
        ),
      account: z
        .string()
        .trim()
        .min(1)
        .max(200)
        .optional()
        .describe(
          "The one account on that computer it runs on, by its login email, its name in Settings or its id; needs computer named in the same call",
        ),
      model: z
        .string()
        .trim()
        .min(1)
        .max(200)
        .optional()
        .describe(
          'The one model it runs on, by its id or by plain words such as "Fable week"; needs account and computer in the same call',
        ),
      admin_force: z
        .boolean()
        .optional()
        .describe(
          "True to go past the account's pause, Use on and Use when for this task, only on the captain's say; needs account, computer, model and words",
        ),
    }),
    run: async (input: NewTaskAsked, caller: { service: string }) => {
      const repoId = input.project === undefined ? undefined : await repoOf(input.project, deps);
      // "project" names the project's own Runs on, the same as leaving it out (as spawn's runs_on_ask).
      const runsOn = input.computer === "project" ? undefined : input.computer;
      // Fork: a model decides an allowance only beside its account, so all three are named together.
      if (input.model !== undefined && (input.account === undefined || runsOn === undefined))
        // i18n-exempt: answered to the connected program, never shown to a person
        throw new ToolRefused(
          `Nothing was started. Model ${input.model} needs account and computer named in the same call, since the account and the model together decide which allowance is used. usage_lanes lists them. Nothing was chosen for it.`,
        );
      // Fork: an account is one computer's own, so the same call names the computer (as update_task's account).
      if (input.account !== undefined && (runsOn === undefined || runsOn === AUTOMATIC_COMPUTER))
        // i18n-exempt: answered to the connected program, never shown to a person
        throw new ToolRefused(
          `Nothing was started. An account is one computer's own, so account ${input.account} needs computer named in the same call, by the computer's name or id, or this-mac. No account or computer was chosen for it.`,
        );
      if (input.admin_force)
        assertMayForce(deps.mayForce, caller.service, {
          account: input.account,
          computer: runsOn,
          model: input.model,
          words: input.words,
        });
      const intent: SpawnIntent = {
        goal: input.goal,
        userWords: input.words ?? "",
        constraints: [
          ...(input.read_only ? [{ kind: "read-only" as const }] : []),
          ...(input.constraints ?? []).map((text) => ({ kind: "free" as const, text })),
          {
            kind: "free",
            // i18n-exempt: served to the crewmate's model, never shown to a person
            text: `The connected program ${caller.service} started this task, not the first mate, and wrote its goal and constraints.`,
          },
        ],
      };
      let taskId: string;
      let lane: LaunchedLane | undefined;
      try {
        ({ taskId, lane } = await deps.start({
          title: input.title,
          intent,
          ...(repoId !== undefined ? { repoId } : {}),
          ...(input.priority !== undefined ? { priority: input.priority } : {}),
          ...(input.images ? { images: input.images } : {}),
          ...(runsOn !== undefined ? { shape: { runs_on_ask: runsOn } } : {}),
          ...(input.account !== undefined ? { accountAsk: input.account } : {}),
          ...(input.model !== undefined ? { laneAsk: input.model } : {}),
          ...(input.admin_force
            ? { adminForce: { program: caller.service, words: input.words ?? "" } }
            : {}),
        }));
      } catch (error) {
        throw new ToolRefused(error instanceof Error ? error.message : String(error));
      }
      return {
        task: await deps.keyOf(taskId),
        started: "yes",
        ...(input.admin_force ? { admin_force: true } : {}),
        ...(lane ? { lane } : {}),
      };
    },
  };
}
