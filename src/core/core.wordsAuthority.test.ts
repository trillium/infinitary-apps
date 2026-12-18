import { rmSync } from "node:fs";
import type { ActionName } from "@shared/actions";
import type { WordsPassed } from "@shared/wordsAuthority";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fakeHost, quotaFixture } from "../../tests/helpers/bootedCore";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { type Core, startCore } from "./index";
import { createAppTools } from "./pi/appTools";
import { catalogRefreshesSettled } from "./pi/modelRuntime";

/**
 * FORK-737 part 1, whole core: what the captain types carries their click's
 * authority. A yours line the first mate cannot run runs once its words are
 * cited, leaves one operation marked On your words that keeps what they said,
 * where it came from and what changed, and turning the switch off ends it.
 */
describe("the captain's words run the acts their click runs, driven through the whole core", () => {
  let userDataDir: string;
  let core: Core;

  beforeAll(async () => {
    userDataDir = scratchDir("infinitary-words-");
    process.env.PI_OFFLINE = "1";
    quotaFixture("infinitary-words-quota-", []);
    core = await startCore({ ...fakeHost(userDataDir).host });
  }, 60_000);

  afterAll(async () => {
    await core?.dispose();
    await core?.services.workspace.poolSettled();
    await core?.services.workspace.deletionsSettled();
    await catalogRefreshesSettled();
    rmSync(userDataDir, { recursive: true, force: true });
    delete process.env.INFINITARY_QUOTA_FIXTURE_DIR;
  });

  const words = (over: Partial<WordsPassed> = {}): WordsPassed => ({
    words: "turn diagnostics on",
    from: "turn",
    screen: { kind: "window" },
    seq: 1,
    ...over,
  });
  const change = (cite: () => WordsPassed | undefined) => {
    const found = createAppTools({
      dispatch: core.dispatch,
      actor: () => ({ kind: "firstmate", wake: "captain" }),
      words: () => {
        const passed = cite();
        return passed ? { ok: true, passed } : { ok: false, text: "Words refused: nothing ran." };
      },
    }).find((each) => each.name === "app_change");
    if (!found) throw new Error("Missing app_change");
    return async (action: ActionName, value: Record<string, unknown>, from?: string) =>
      (
        await found.run({
          action,
          value,
          evidence: "turn diagnostics on",
          ...(from ? { from } : {}),
        })
      ).text;
  };
  const operations = () => core.services.tasks.list().filter((task) => task.kind === "operation");

  it("refuses a yours line without a citation, naming from, and changes nothing", async () => {
    const run = change(() => words());
    const before = await core.dispatch("inf:settings:sharing:get", []);
    const answer = await run("diagnostics", { args: ["diagnostics", true] });
    expect(answer).toContain("cite them with from");
    expect(await core.dispatch("inf:settings:sharing:get", [])).toEqual(before);
  });

  it("runs it on a citation and keeps the words, where they came from and what changed on one operation", async () => {
    const run = change(() => words({ screen: { kind: "command" } }));
    const diagnostics = async () =>
      (
        (await core.dispatch("inf:settings:sharing:get", [])) as {
          diagnostics: { enabled: boolean };
        }
      ).diagnostics.enabled;
    const next = !(await diagnostics());
    const known = new Set(operations().map((task) => task.id));
    const answer = JSON.parse(await run("diagnostics", { args: ["diagnostics", next] }, "turn"));
    expect(answer.onYourWords).toBe(true);
    expect(await diagnostics()).toBe(next);
    const added = operations().filter((task) => !known.has(task.id));
    expect(added.map((task) => task.title)).toEqual([
      `On your words: diagnostics ${next ? "on" : "off"}`,
    ]);
    const kept = core.services.tasks
      .timeline(added[0]?.id ?? "")
      .find((event) => event.data?.onWords)?.data?.onWords as Record<string, unknown>;
    expect(kept).toMatchObject({
      words: "turn diagnostics on",
      from: "turn",
      screen: "infinitary-axi",
      action: "diagnostics",
    });
  });

  it("holds the switch as the captain sets it", async () => {
    await core.dispatch("inf:settings:words-act:set", [false]);
    expect(await core.dispatch("inf:settings:words-act:get", [])).toBe(false);
    await core.dispatch("inf:settings:words-act:set", [true]);
    expect(await core.dispatch("inf:settings:words-act:get", [])).toBe(true);
  });
});
