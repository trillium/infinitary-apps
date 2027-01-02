import { appendFile, readFile } from "node:fs/promises";
import { placedTaskIdSchema } from "@shared/work";
import { z } from "zod";
import { CREWMATE_TOOLS } from "../pi/crewmateTaskTools";
import type { PlacedHost } from "../placed/crewMachines";
import {
  LOCAL_MACHINE_ID,
  type ModelSession,
  type SessionResume,
  type SessionSpec,
} from "../session/session";
import { bindTools, type CrewmateToolDelegate } from "../session/tools";
import type { TaskRecord } from "../storage/taskRecordTypes";
import type { CrewHosts } from "./fork_crewHosts";
import type { HeldTasks } from "./fork_heldSessions";
import { SCRIPTED_MODEL, scriptedSessions, turnScriptSchema } from "./fork_scriptedSession";

/**
 * The one crewmate a crew host holds while the switch is a development one
 * (docs/helper/fork_crew-host.md): a scripted conversation a file describes,
 * with no row in the record. The app that plays it writes each thing it hears
 * to `heard`, so what two starts of the app heard can be told apart.
 */
const crewScriptSchema = z.strictObject({
  task: placedTaskIdSchema,
  cwd: z.string().min(1),
  scratch: z.string().min(1),
  turn: turnScriptSchema,
  heard: z.string().min(1),
});
export type CrewScript = z.infer<typeof crewScriptSchema>;

/** One line of `heard`: what start `run` of the app took in. */
export type Heard = { run: number } & (
  | { event: { type: string; text?: string } }
  | { progress: string }
  | { jobEnded: string; interrupted?: string }
  /** Words waiting for the crewmate may go now, and whether the app follows its conversation as they do. */
  | { waiting: "sent to a turn the app follows" | "sent into the dark" }
  | { over: true }
);

export async function readCrewScript(file: string | undefined): Promise<CrewScript | undefined> {
  return file ? crewScriptSchema.parse(JSON.parse(await readFile(file, "utf8"))) : undefined;
}

/** The newest line's write, which the next waits for, so lines keep their order. */
let writing: Promise<void> = Promise.resolve();

function write(script: CrewScript, heard: Heard): Promise<void> {
  const line = `${JSON.stringify(heard)}\n`;
  writing = writing.then(() => appendFile(script.heard, line));
  return writing;
}

/** The script's task, and its conversation as the app opens it. */
export function scriptedCrew(script: CrewScript | undefined, run: () => number) {
  const tasks: HeldTasks = {
    get: (task) =>
      task === script?.task
        ? ({ id: task, key: "SCRIPT-1", status: "active" } as Partial<TaskRecord> as TaskRecord)
        : undefined,
    resumeObservations: () => {},
  };
  const spec = (dir: string, resume: SessionResume | undefined): SessionSpec => {
    if (!script) throw new Error("No script here plays that task.");
    const callbacks: CrewmateToolDelegate = {
      onProgress: async (text) => {
        await write(script, { run: run(), progress: text });
        // i18n-exempt: an answer to a script, which no person reads
        return "Noted.";
      },
    };
    return {
      machine: LOCAL_MACHINE_ID,
      owner: script.task,
      cwd: script.cwd,
      scratch: script.scratch,
      binding: { backend: "claude", accountId: SCRIPTED_MODEL.provider },
      model: SCRIPTED_MODEL,
      thinking: { level: "off" },
      instructions: { base: "" },
      builtins: "coding",
      tools: [],
      appCommands: bindTools(
        CREWMATE_TOOLS.filter((tool) => tool.name === "note_progress"),
        callbacks,
      ),
      callbacks,
      shape: { turns: "rolling", record: { dir, ...(resume ? { resume } : {}) } },
    };
  };
  return { tasks, spec };
}

/**
 * The crew of one scripted crewmate: what opens its conversation when a host
 * or the script asks, in the place the supervisor has for the real ones.
 */
export function scriptedHost(
  script: CrewScript | undefined,
  hosts: () => CrewHosts,
  dir: string,
): {
  crew: PlacedHost;
  tasks: HeldTasks;
  open(): Promise<ModelSession>;
  /** As the crew puts a conversation at rest down; true for a task that is not the script's. */
  putDown(task: string): Promise<boolean>;
} {
  const made = scriptedCrew(script, () => hosts().run);
  let live: Promise<ModelSession> | undefined;
  let resume: SessionResume | undefined;
  const open = async () => {
    // One a host had the crew take up is the one the script then hears: no event passes unheard.
    if (live) return live;
    const { sessions } = hosts();
    resume ??= sessions.resumeOf(script?.task ?? "");
    const opening = sessions.open(made.spec(dir, resume), scriptedSessions.controlProfile);
    live = opening;
    const gone = () => {
      if (live === opening) live = undefined;
    };
    opening
      .then((session) => {
        resume = session.resume();
        return session.closed();
      })
      .then(gone, gone);
    return opening;
  };
  return {
    tasks: made.tasks,
    open,
    putDown: async (task) => {
      const session = task === script?.task ? await live?.catch(() => undefined) : undefined;
      if (session?.isStreaming()) return false;
      session?.dispose();
      await session?.closed();
      return true;
    },
    crew: {
      adopt: async () => {
        await open();
      },
      caughtUp: () => {
        if (!script) return;
        // i18n-exempt: what a developer's script writes down of itself
        const waiting = live ? "sent to a turn the app follows" : "sent into the dark";
        void write(script, { run: hosts().run, waiting });
      },
      settled: () => {},
      reopened: () => {},
      jobExit: (_task, { jobId, interrupted }) => {
        if (script)
          void write(script, {
            run: hosts().run,
            jobEnded: jobId,
            ...(interrupted ? { interrupted } : {}),
          });
      },
    },
  };
}

/** Plays the script's one turn, or hears the rest of it where an earlier start of the app began it. */
export async function playScript(
  script: CrewScript,
  run: number,
  open: () => Promise<ModelSession>,
): Promise<void> {
  const session = await open();
  session.subscribe((event) => {
    const { type } = event;
    void write(script, { run, event: { type, ...("text" in event ? { text: event.text } : {}) } });
  });
  // One id for every start: a host that took the prompt before answers it as it did then.
  await session.prompt(JSON.stringify(script.turn), undefined, `prompt:${script.task}`);
  await write(script, { run, over: true });
}
