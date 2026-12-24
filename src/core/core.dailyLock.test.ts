import { rmSync } from "node:fs";
import { lockDayName } from "@shared/dailyLock";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fakeHost, quotaFixture } from "../../tests/helpers/bootedCore";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { type Core, startCore } from "./index";
import { citedWordsForAct } from "./orchestrator/captainOverrides";
import { latestWordsAct } from "./orchestrator/firstmateTools";
import { createAppTools } from "./pi/appTools";
import { catalogRefreshesSettled } from "./pi/modelRuntime";

/**
 * FORK-1661, the captain's "until i confrin i ahve done my 3 minute money visualization": the
 * confirmation is theirs, so the first mate runs it only on their cited words.
 */
describe("who confirms the daily lock, through the whole core", () => {
  let userDataDir: string;
  let core: Core;

  beforeAll(async () => {
    userDataDir = scratchDir("infinitary-daily-lock-core-");
    process.env.PI_OFFLINE = "1";
    quotaFixture("infinitary-daily-lock-quota-", []);
    core = await startCore(fakeHost(userDataDir).host);
  }, 60_000);

  afterAll(async () => {
    await core?.dispose();
    await core?.services.workspace.poolSettled();
    await core?.services.workspace.deletionsSettled();
    await catalogRefreshesSettled();
    rmSync(userDataDir, { recursive: true, force: true });
    delete process.env.INFINITARY_QUOTA_FIXTURE_DIR;
    delete process.env.PI_OFFLINE;
  });

  const confirm = async (words: string, from?: string) => {
    const found = createAppTools({
      dispatch: core.dispatch,
      actor: () => ({ kind: "firstmate", wake: "captain" }),
      words: (cite) =>
        citedWordsForAct(
          { canCreate: false, asked: [words], typed: true, seq: 1, throughs: () => ["command"] },
          cite,
          { typedWordsFor: () => ({ ok: false, text: "no saved words here" }) },
          true,
        ),
      lastWordsAct: () => latestWordsAct(core.services.tasks),
    }).find((each) => each.name === "app_change");
    if (!found) throw new Error("Missing app_change");
    return (
      await found.run({
        action: "daily-lock-confirm",
        value: {},
        evidence: words,
        ...(from ? { from } : {}),
      })
    ).text;
  };
  const state = () => core.dispatch("inf:daily-lock:get", []);
  const operations = () => core.services.tasks.list().filter((task) => task.kind === "operation");

  it("refuses the first mate without the captain's words and runs on them once", async () => {
    expect(await confirm("open it up")).toContain("cite them with from");
    expect((await state()).locked).toBe(true);
    const before = operations().length;
    expect(JSON.parse(await confirm("I did my visualization", "turn")).onYourWords).toBe(true);
    expect((await state()).locked).toBe(false);
    expect(operations()).toHaveLength(before + 1);
    const added = operations().at(-1);
    const kept = core.services.tasks
      .timeline(added?.id ?? "")
      .find((event) => event.data?.onWords)?.data?.onWords;
    expect(kept).toMatchObject({ words: "I did my visualization", action: "daily-lock-confirm" });
  });

  it("leaves one Activity line for the captain's own press, and none for a second", async () => {
    // Another day's confirmation, so today's press is the first of it.
    core.services.settings.setDailyLockConfirmed("2026-12-01");
    const before = operations().length;
    await core.dispatch("inf:daily-lock:confirm", [], { kind: "captain" });
    await core.dispatch("inf:daily-lock:confirm", [], { kind: "captain" });
    expect((await state()).locked).toBe(false);
    expect(operations()).toHaveLength(before + 1);
    expect(operations().map((task) => task.title)).toContain(
      `Money visualization confirmed for ${lockDayName((await state()).day)}`,
    );
  });
});
