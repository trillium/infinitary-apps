import { describe, expect, it } from "vitest";
import { codingSpec } from "../../../tests/helpers/codingSession";
import { claudeSessionOptions } from "./claudeSessionOptions";

/** A task pinned to one model holds its Claude client to it (docs/helper/fork_usage-lanes.md). */

const LAUNCH_PROVIDER = "anthropic-claude";
const LAUNCH_MODEL = "claude-fable-5-2";

describe("a session held to one model", () => {
  it("is told not to change model, and to keep its subagents on the same one", () => {
    const options = (onlyModel: boolean) =>
      claudeSessionOptions({
        spec: {
          ...codingSpec({
            binding: { backend: "claude", accountId: "one" },
            cwd: "/tmp",
            model: { provider: LAUNCH_PROVIDER, id: LAUNCH_MODEL },
          }),
          ...(onlyModel ? { onlyModel: true as const } : {}),
        },
        env: {},
        executable: "/usr/bin/true",
        stderr: () => {},
        attachment: { model: LAUNCH_MODEL, session: { sessionId: "s" } },
      } as unknown as Parameters<typeof claudeSessionOptions>[0]);
    const pinned = options(true);
    expect(pinned.settings).toMatchObject({ switchModelsOnFlag: false });
    expect(pinned.env?.CLAUDE_CODE_SUBAGENT_MODEL).toBe(LAUNCH_MODEL);
    expect(options(false).settings).not.toHaveProperty("switchModelsOnFlag");
    expect(options(false).env).not.toHaveProperty("CLAUDE_CODE_SUBAGENT_MODEL");
  });
});
