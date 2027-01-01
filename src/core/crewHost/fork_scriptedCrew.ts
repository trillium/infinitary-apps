import { appendFile, readFile } from "node:fs/promises";
import { placedTaskIdSchema } from "@shared/work";
import { z } from "zod";
import type { TaskRecord } from "../storage/taskRecordTypes";
import type { CrewHosts } from "./fork_crewHosts";
import type { HeldOpening, HeldTasks } from "./fork_heldSessions";
import { scriptedSessions, turnScriptSchema } from "./fork_scriptedSession";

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

/** `run` is read at each callback: the number is taken only once the hosts this serves are made. */
export function scriptedCrew(
  script: CrewScript | undefined,
  run: () => number,
): {
  tasks: HeldTasks;
  opening(task: string): HeldOpening;
} {
  return {
    tasks: {
      get: (task) =>
        task === script?.task
          ? ({ id: task, key: "SCRIPT-1", status: "active" } as Partial<TaskRecord> as TaskRecord)
          : undefined,
      resumeObservations: () => {},
    },
    opening: (task) => {
      if (!script || task !== script.task) throw new Error(`No script here plays ${task}.`);
      return {
        spec: {
          binding: { backend: "claude" },
          model: { provider: "script", id: "script" },
          thinking: { level: "off" },
          instructions: "",
          tools: ["note_progress"],
          appCommands: true,
          // One command of the task channel, so its shell holds a key of the host's own.
          files: true,
        },
        folders: { cwd: script.cwd, scratch: script.scratch },
        controlProfile: scriptedSessions.controlProfile,
        callbacks: {
          onProgress: async (text) => {
            await write(script, { run: run(), progress: text });
            // i18n-exempt: an answer to a script, which no person reads
            return "Noted.";
          },
        },
      };
    },
  };
}

/** Plays the script's one turn, or hears the rest of it where an earlier start of the app began it. */
export async function playScript(script: CrewScript, hosts: CrewHosts): Promise<void> {
  const { run } = hosts;
  const session = await hosts.sessions.open(script.task);
  session.subscribe((event) => {
    const { type } = event;
    void write(script, { run, event: { type, ...("text" in event ? { text: event.text } : {}) } });
  });
  // One id for every start: a host that took the prompt before answers it as it did then.
  await session.prompt(JSON.stringify(script.turn), undefined, `prompt:${script.task}`);
  await write(script, { run, over: true });
}
