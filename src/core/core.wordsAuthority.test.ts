import { rmSync } from "node:fs";
import type { ActionName } from "@shared/actions";
import type { Through } from "@shared/through";
import type { WebSearchView } from "@shared/webSearch";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fakeHost, quotaFixture } from "../../tests/helpers/bootedCore";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { type Core, startCore } from "./index";
import { citedWordsForAct } from "./orchestrator/captainOverrides";
import { latestWordsAct } from "./orchestrator/firstmateTools";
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

  // The real citation path: the turn's marks and the saved switch decide, as in the first mate's seat.
  const change = async (marks: readonly (Through | undefined)[], holds: string[] = []) => {
    const switchOn = (await core.dispatch("inf:settings:words-act:get", [])) as boolean;
    const found = createAppTools({
      dispatch: core.dispatch,
      actor: () => ({ kind: "firstmate", wake: "captain" }),
      connectorHolds: (_service, kind) => holds.includes(kind),
      words: (cite) =>
        citedWordsForAct(
          {
            canCreate: false,
            asked: ["turn diagnostics on"],
            typed: true,
            seq: 1,
            throughs: () => marks,
          },
          cite,
          { typedWordsFor: () => ({ ok: false, text: "no saved words here" }) },
          switchOn,
        ),
      lastWordsAct: () => latestWordsAct(core.services.tasks),
    }).find((each) => each.name === "app_change");
    if (!found) throw new Error("Missing app_change");
    return async (action: ActionName, value: Record<string, unknown>, from?: string, undo?: true) =>
      (
        await found.run({
          action,
          value,
          evidence: undo ? "undo that" : "turn diagnostics on",
          ...(from ? { from } : {}),
          ...(undo ? { undo } : {}),
        })
      ).text;
  };
  const diagnostics = async () =>
    (
      (await core.dispatch("inf:settings:sharing:get", [])) as {
        diagnostics: { enabled: boolean };
      }
    ).diagnostics.enabled;
  const operations = () => core.services.tasks.list().filter((task) => task.kind === "operation");

  it("refuses a yours line without a citation, naming from, and changes nothing", async () => {
    const run = await change([undefined]);
    const before = await diagnostics();
    expect(await run("diagnostics", { args: ["diagnostics", !before] })).toContain(
      "cite them with from",
    );
    expect(await diagnostics()).toBe(before);
  });

  it("runs it on a citation and keeps the words, where they came from and what changed on one operation", async () => {
    const run = await change(["command"]);
    const next = !(await diagnostics());
    const known = new Set(operations().map((task) => task.id));
    const answer = JSON.parse(await run("diagnostics", { args: ["diagnostics", next] }, "turn"));
    expect(answer.onYourWords).toBe(true);
    expect(await diagnostics()).toBe(next);
    const added = operations().filter((task) => !known.has(task.id));
    expect(added).toHaveLength(1);
    expect(added[0]?.title).toMatch(
      /^On your words \(“turn diagnostics on”, from infinitary-axi\)/,
    );
    const kept = core.services.tasks
      .timeline(added[0]?.id ?? "")
      .find((event) => event.data?.onWords)?.data?.onWords as Record<string, unknown>;
    expect(kept).toMatchObject({
      words: "turn diagnostics on",
      from: "turn",
      screen: "infinitary-axi",
      action: "diagnostics",
    });
    const reverse = { args: ["diagnostics", !next] };
    expect(kept).toMatchObject({ before: { enabled: !next }, after: { enabled: next }, reverse });
    expect(latestWordsAct(core.services.tasks)).toEqual({ action: "diagnostics", reverse });
  });

  it("refuses a program's words without the tick its click needs and runs them with it", async () => {
    const before = await diagnostics();
    const lacking = await change(["connector:zapier"], []);
    expect(await lacking("diagnostics", { args: ["diagnostics", !before] }, "turn")).toContain(
      'holds no "app" tick',
    );
    expect(await diagnostics()).toBe(before);
    const holding = await change(["connector:zapier"], ["app"]);
    await holding("diagnostics", { args: ["diagnostics", !before] }, "turn");
    expect(await diagnostics()).toBe(!before);
  });

  // Intent: FORK-737 part 2 - a button that was the captain's click alone runs on cited words, with its own undo.
  it("chooses where web searches go on a citation and undoes it from its saved operation", async () => {
    const rows = async () =>
      ((await core.dispatch("inf:settings:web-search:get", [])) as WebSearchView).rows;
    const first = (await rows())[0];
    if (!first) throw new Error("The Web search list has no row");
    const run = await change(["command"]);
    const answer = JSON.parse(
      await run("web-search-set", { args: [first.id, !first.allowed] }, "turn"),
    );
    expect(answer.onYourWords).toBe(true);
    expect((await rows()).find((row) => row.id === first.id)?.allowed).toBe(!first.allowed);
    expect(latestWordsAct(core.services.tasks)).toEqual({
      action: "web-search-set",
      reverse: { args: [first.id, first.allowed] },
    });
    // "Undo that" runs through the first mate's tool and puts the saved value back.
    const undone = JSON.parse(await run("web-search-set", {}, "turn", true));
    expect(undone.onYourWords).toBe(true);
    expect((await rows()).find((row) => row.id === first.id)?.allowed).toBe(first.allowed);
  });

  // Intent: FORK-737 part 2 - the captain's own press on a former click-only button leaves what it left before.
  it("writes no Activity operation for the captain's own press of a button that words also run", async () => {
    const rows = ((await core.dispatch("inf:settings:web-search:get", [])) as WebSearchView).rows;
    const first = rows[0];
    if (!first) throw new Error("The Web search list has no row");
    const operations = () =>
      core.services.tasks.list().filter((task) => task.kind === "operation").length;
    const before = operations();
    await core.dispatch("inf:settings:web-search:set", [first.id, !first.allowed], {
      kind: "captain",
    });
    await core.dispatch("inf:settings:web-search:set", [first.id, first.allowed], {
      kind: "captain",
    });
    expect(operations()).toBe(before);
  });

  it("refuses a program's words for the switch of a program, whatever it ticked", async () => {
    const run = await change(["connector:zapier"], ["app", "danger"]);
    expect(await run("connector-pause", { args: ["zapier", true] }, "turn")).toContain(
      "never change a connected program",
    );
  });

  it("holds nothing when the switch is off and runs again when it is back on", async () => {
    await core.dispatch("inf:settings:words-act:set", [false]);
    try {
      const before = await diagnostics();
      const run = await change([undefined]);
      expect(await run("diagnostics", { args: ["diagnostics", !before] }, "turn")).toContain(
        "Words refused",
      );
      expect(await diagnostics()).toBe(before);
    } finally {
      await core.dispatch("inf:settings:words-act:set", [true]);
    }
    expect(await core.dispatch("inf:settings:words-act:get", [])).toBe(true);
  });
});
