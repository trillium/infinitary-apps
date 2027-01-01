import { personalManifestSchema } from "@shared/personal/manifest";
import { PANEL_READ_NAMES } from "@shared/personal/panelReadNames";
import type { HostMessage } from "@shared/plugins/bridge";
import { describe, expect, it, vi } from "vitest";
import { type ReadApi, ReadExecutor } from "../reads/executor";
import { FrameController } from "./frameController";

/**
 * PERS-74, part read-account-rules: a panel that declares `claude.rules`
 * is handed each account's rules, and a panel that does not is refused.
 */

const RULES = {
  modelRulesOn: true,
  accounts: [
    {
      accountLabel: "Account 1",
      useWhen: { use: "say", when: [] },
      modelRules: { neverRuns: ["claude-fable-*"] },
    },
    {
      accountLabel: "Account 2",
      useWhen: { use: "rules", when: [] },
      modelRules: { runsOnly: ["claude-fable-*"] },
    },
  ],
};

function frame(reads: string[]) {
  const asked: string[] = [];
  const api: ReadApi = {
    read: vi.fn(async (name: string) => {
      asked.push(name);
      return RULES;
    }),
    onEvent: () => () => {},
    onPush: () => () => {},
  };
  const posted: HostMessage[] = [];
  const controller = new FrameController(
    { pluginId: "personal-rules-test", reads: reads as never, actions: [], onAction: vi.fn() },
    "dark",
    {
      executor: new ReadExecutor(api),
      fetch: vi.fn(async () => ({
        ok: false as const,
        error: { code: "capability_not_granted" as const, message: "no" },
      })),
    },
    { post: (message) => posted.push(message) },
  );
  const subscribe = () =>
    controller.receive({
      fm: 2,
      type: "request",
      id: 1,
      verb: "subscribe",
      sub: 1,
      read: "claude.rules",
    });
  return { controller, posted, asked, subscribe };
}

describe("a panel's read of the account rules", () => {
  it("is a name a manifest may declare", () => {
    expect(PANEL_READ_NAMES).toContain("claude.rules");
    const parsed = personalManifestSchema.safeParse({ title: "Rules", reads: ["claude.rules"] });
    expect(parsed.success).toBe(true);
  });

  it("hands a panel that declares it both kinds of rule", async () => {
    const { posted, subscribe, asked } = frame(["claude.rules"]);
    subscribe();
    await expect.poll(() => posted.some((message) => message.type === "data")).toBe(true);
    expect(asked).toEqual(["claude.rules"]);
    expect(posted.find((message) => message.type === "data")).toMatchObject({
      value: {
        accounts: [
          { useWhen: { use: "say" }, modelRules: { neverRuns: ["claude-fable-*"] } },
          { modelRules: { runsOnly: ["claude-fable-*"] } },
        ],
      },
    });
  });

  it("refuses a panel that does not declare it", () => {
    const { posted, subscribe, asked } = frame(["quota.snapshot"]);
    subscribe();
    expect(asked).toEqual([]);
    expect(posted.at(-1)).toMatchObject({
      id: 1,
      ok: false,
      error: { code: "read_not_declared" },
    });
  });
});
