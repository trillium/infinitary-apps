import { join } from "node:path";
import type { ScriptedCall } from "../../helpers/scriptedCalls";
import type { Scenario } from "../mockProvider";

/**
 * Two Claude crewmates at work while the app is gone
 * (docs/helper/fork_crew-host.md):
 *
 * - `GATE_MARKER`: its model's first answer waits until the spec lets it go
 *   (`releaseThreadAnswer`), then runs one command in the client's own shell,
 *   whose gate asks an app that is not there, then the report.
 * - `COMMAND_MARKER`: one command that waits for the file `go` and then asks
 *   the app through the task's command channel, then the report.
 *
 * Each step is told by the newest call the request answers, so a turn sent
 * again from its start would ask for its first step twice.
 */
export const GATE_MARKER = "asks before it goes on";
export const COMMAND_MARKER = "waits inside a command";
export const GATE_SUMMARY = "Painted the bow after the wait.";
export const COMMAND_SUMMARY = "Painted the stern after the wait.";
export const COMMAND_PROGRESS = "Stern sanded while the app was away.";

/** The file the waiting command makes as it starts, one line per start. */
export const startsFile = (dir: string): string => join(dir, "starts");
export const goFile = (dir: string): string => join(dir, "go");
/** The command the gate is asked about while no app is there, and the file it would make. */
export const gatedFile = (dir: string): string => join(dir, "gated");
export const gatedCommand = (dir: string): string => `echo gated >> '${gatedFile(dir)}'`;

const report = (summary: string): ScriptedCall => ({
  name: "Bash",
  args: {
    command: `infinitary-task-axi report --text '${summary}' --summary '${summary}'`,
    timeout: 600_000,
  },
});

export const replacedApp =
  (dir: string): Scenario =>
  () =>
  ({ body, isFirstmate, wantsStream, anthropicMessages }) => {
    if (isFirstmate || !wantsStream || !anthropicMessages) return undefined;
    const bash = (command: string): ScriptedCall => ({
      name: "Bash",
      args: { command, timeout: 600_000 },
    });
    const answered = body.split('"tool_result"').length - 1;
    if (body.includes(GATE_MARKER)) {
      if (answered === 0) return { threadHeld: [bash(gatedCommand(dir))] };
      if (answered === 1) return { calls: [report(GATE_SUMMARY)] };
      return { text: "done" };
    }
    if (body.includes(COMMAND_MARKER)) {
      if (answered === 0)
        return {
          calls: [
            bash(
              `echo started >> '${startsFile(dir)}'; until [ -f '${goFile(dir)}' ]; do sleep 0.2; done; infinitary-task-axi progress --text '${COMMAND_PROGRESS}'`,
            ),
          ],
        };
      if (answered === 1) return { calls: [report(COMMAND_SUMMARY)] };
      return { text: "done" };
    }
    return undefined;
  };
