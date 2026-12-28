import { afterEach, describe, expect, it } from "vitest";
import { placed, sessionHostHooks, TASK } from "../../../tests/helpers/sessionHostWorld";
import { CONTRACT_CHANGES } from "../connection/contractChanges";
import { sendTaskCallsHome, TOOL_ACTIVITY_ELSEWHERE } from "../toolActivity/sendHome";

/**
 * The feed shows a placed crewmate's commands (the task's goal: the Infinitary
 * tool calls and infinitary-axi commands of crewmates placed on other
 * computers; the original ask: "show the command that was ran and the data
 * that was returned"). A crewmate there with no task channel runs its commands
 * through the command tool it holds, so that tool's call is what reaches the home.
 */

sessionHostHooks();

const stops: (() => void)[] = [];
afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

describe("a placed crewmate's command through its command tool", () => {
  it("goes to the home's feed once, under its task, with the line it ran and what came back", async () => {
    const sent: { channel: string; args: unknown }[] = [];
    stops.push(
      sendTaskCallsHome(
        async (channel, args) => {
          sent.push({ channel, args });
          return { ok: true };
        },
        () => [TOOL_ACTIVITY_ELSEWHERE],
      ),
    );
    const at = await placed({ homeChanges: CONTRACT_CHANGES.names });
    at.spec.appCommandTool = true;
    await at.open();
    const tool = at.opened[0]?.tools?.find((each) => each.name === "app_command");
    if (!tool) throw new Error("no command tool");
    const line = "infinitary-task-axi progress --text 'Rebased onto main'";

    const answer = await tool.run({ command: line }, new AbortController().signal);

    expect(answer.text).toContain("inf:work:progress done");
    await expect.poll(() => sent.length).toBe(1);
    const [{ channel, args }] = sent as [{ channel: string; args: unknown }];
    expect(channel).toBe("inf:work:tool-activity");
    const [{ task, call }] = args as [
      { task: string; call: { kind: string; tool: string; args: string; returned: string } },
    ];
    expect({ task, kind: call.kind, tool: call.tool }).toEqual({
      task: TASK,
      kind: "tool",
      tool: "app_command",
    });
    expect(call.args).toContain("Rebased onto main");
    expect(call.returned).toContain("inf:work:progress done");
  });
});
