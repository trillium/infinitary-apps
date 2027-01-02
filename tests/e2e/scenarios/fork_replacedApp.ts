import { join } from "node:path";
import type { ScriptedCall } from "../../helpers/scriptedCalls";
import type { Scenario, ScenarioAnswer } from "../mockProvider";

/**
 * Two Claude crewmates at work while the app is gone
 * (docs/helper/fork_crew-host.md), each in the client's own shell:
 *
 * - `GATE_MARKER`: a command that runs until the file `go` is there, then one
 *   more command, whose gate asks an app that is not there, then the report.
 * - `COMMAND_MARKER`: one command that waits for `go` and then asks the app
 *   through the task's command channel, then the report.
 *
 * Each step is told by the newest call the request answers, so a turn sent
 * again from its start would run its first command twice.
 */
export const GATE_MARKER = "asks before it goes on";
export const COMMAND_MARKER = "waits inside a command";
export const GATE_SUMMARY = "Painted the bow after the wait.";
export const COMMAND_SUMMARY = "Painted the stern after the wait.";
export const COMMAND_PROGRESS = "Stern sanded while the app was away.";

/** The file each crewmate's first command makes as it starts, one line per start. */
export const startsOf = (dir: string, who: "gate" | "command"): string =>
  join(dir, `${who}.starts`);
export const goFile = (dir: string): string => join(dir, "go");
export const gatedFile = (dir: string): string => join(dir, "gated");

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
    const waits = (who: "gate" | "command") =>
      `echo started >> '${startsOf(dir, who)}'; until [ -f '${goFile(dir)}' ]; do sleep 0.2; done`;
    const bash = (command: string): ScenarioAnswer => ({
      calls: [{ name: "Bash", args: { command, timeout: 600_000 } }],
    });
    const answered = body.split('"tool_result"').length - 1;
    if (body.includes(GATE_MARKER)) {
      if (answered === 0) return bash(waits("gate"));
      if (answered === 1) return bash(`echo gated >> '${gatedFile(dir)}'`);
      if (answered === 2) return { calls: [report(GATE_SUMMARY)] };
      return { text: "done" };
    }
    if (body.includes(COMMAND_MARKER)) {
      if (answered === 0)
        return bash(
          `${waits("command")}; infinitary-task-axi progress --text '${COMMAND_PROGRESS}'`,
        );
      if (answered === 1) return { calls: [report(COMMAND_SUMMARY)] };
      return { text: "done" };
    }
    return undefined;
  };
