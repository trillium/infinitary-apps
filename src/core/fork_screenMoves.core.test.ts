import { rmSync } from "node:fs";
import type { FmEvent } from "@shared/events";
import { decodeMove, FIRSTMATE_BY, MOVE_WORDS } from "@shared/fork_screenMoves";
import type { WindowRunAsk, WindowRunResult } from "@shared/windowRun";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { fakeHost, quotaFixture } from "../../tests/helpers/bootedCore";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { servePageRuns } from "./fork_pageRuns";
import { type Core, startCore } from "./index";
import { createAppTools } from "./pi/appTools";
import { catalogRefreshesSettled } from "./pi/modelRuntime";

vi.mock("./utilityQos", async (importOriginal) =>
  (await import("../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

// Source: FORK-1875 part first-mate-moves, the captain's words: "show me
// infinitary-apps-fork-1804 on the MacBook works without a connected program".
describe("the first mate moves a screen through the catalog, driven through the core", () => {
  let userDataDir: string;
  let core: Core;
  const asked: WindowRunAsk[] = [];
  const settled = {
    ran: true as const,
    message: "scrolled",
    value: {
      front: { card: "card-risk" },
      place: { top: 0.4, bottom: 0.6, at_end: false, heading: "Risk" },
      pinned: null,
    },
  };
  let respond: (ask: WindowRunAsk) => Promise<WindowRunResult> = async () => settled;
  const move = (ask: WindowRunAsk | undefined) =>
    decodeMove(ask?.kind === "run" ? ask.target : undefined);

  const viewer = { show: () => {}, onGone: () => {} };
  const page = (extra: Record<string, unknown> = {}) =>
    core.services.screens.shown(viewer, undefined, {
      screen: "page-ab12",
      kind: "browser",
      card: null,
      visible: true,
      ...extra,
    });

  beforeAll(async () => {
    userDataDir = scratchDir("infinitary-core-");
    process.env.PI_OFFLINE = "1";
    quotaFixture("infinitary-core-quota-", [
      {
        provider: "codex",
        label: "Codex",
        status: "ok",
        stale: false,
        windows: [{ id: "weekly", label: "weekly", percentRemaining: 62 }],
      },
    ]);
    core = await startCore(fakeHost(userDataDir).host);
    servePageRuns((ask) => {
      asked.push(ask);
      return respond(ask);
    });
  }, 60_000);

  afterAll(async () => {
    servePageRuns(null);
    await core?.dispose();
    await core?.services.workspace.poolSettled();
    await core?.services.workspace.deletionsSettled();
    await catalogRefreshesSettled();
    rmSync(userDataDir, { recursive: true, force: true });
    delete process.env.INFINITARY_QUOTA_FIXTURE_DIR;
  });

  function tools() {
    const all = createAppTools({
      dispatch: core.dispatch,
      actor: () => ({ kind: "firstmate", wake: "captain" }),
    });
    const change = all.find((t) => t.name === "app_change");
    const state = all.find((t) => t.name === "app_state");
    if (!change || !state) throw new Error("Missing app tools");
    return {
      change: (action: string, value: unknown) =>
        change.run({ action, value, evidence: "captain asked to be shown it" }),
      state: (args: Record<string, unknown>) => state.run(args),
    };
  }

  it("lists the screens, scrolls one to a heading as the first mate and leaves one marked line", async () => {
    const events: FmEvent[] = [];
    const detach = core.events.subscribe((channel, payload) => {
      if (channel === "inf:event") events.push(payload as FmEvent);
    });
    try {
      page();
      const { change, state } = tools();
      const listed = JSON.parse((await state({ read: "screens" })).text).value as {
        screens: { screen: string; kind: string }[];
      };
      expect(listed.screens.map((one) => [one.screen, one.kind])).toEqual([
        ["page-ab12", "browser"],
      ]);

      const answered = JSON.parse(
        (await change("screen-scroll", { screen: "page-ab12", heading: "Risk" })).text,
      );
      expect(answered.answer.place).toEqual({
        top: 0.4,
        bottom: 0.6,
        at_end: false,
        heading: "Risk",
      });
      const run = asked.at(-1);
      expect(run).toMatchObject({ kind: "run", command: "screen.scroll", screen: "page-ab12" });
      expect(decodeMove(run?.kind === "run" ? run.target : undefined)).toEqual({
        move: "scroll",
        by: FIRSTMATE_BY,
        to: { heading: "Risk" },
      });
      // The first mate reads the move's own answer, never the screens list read beside it, which holds the old place for 300 ms.
      expect(answered.current).toEqual({});
      const lines = events.filter((e) => e.type === "personalized");
      expect(lines.map((e) => e.actor)).toEqual(["firstmate"]);
      expect(lines[0]?.text).toMatch(/^scrolled .*web page to the heading "Risk"$/);
      expect(lines[0]?.text).not.toMatch(/page-ab12|[{}]/);
    } finally {
      detach();
    }
  });

  it("opens a card by its title and says a heading that is not there, leaving the show done", async () => {
    const { supervisor } = core.services;
    supervisor.cards.hostCards.addSystemNoteCard("card-risk", "Risk review", "Words.");
    const events: FmEvent[] = [];
    const detach = core.events.subscribe((channel, payload) => {
      if (channel === "inf:event") events.push(payload as FmEvent);
    });
    respond = async (ask) =>
      ask.kind === "run" && ask.command === "screen.scroll"
        ? { ran: false, message: 'No heading in the front card reads "Nope".' }
        : settled;
    try {
      page();
      const before = asked.length;
      const { change } = tools();
      const answered = JSON.parse(
        (
          await change("screen-show", {
            screen: "page-ab12",
            card: "card-risk",
            pin: true,
            at: { heading: "Nope" },
          })
        ).text,
      );
      expect(asked.slice(before).map((ask) => ask.kind === "run" && ask.command)).toEqual([
        "screen.show",
        "screen.scroll",
      ]);
      expect(move(asked[before])).toEqual({
        move: "show",
        by: FIRSTMATE_BY,
        card: "card-risk",
        pin: true,
      });
      expect(answered.answer.message).toContain('No heading in the front card reads "Nope"');
      expect(events.filter((e) => e.type === "personalized").map((e) => [e.text, e.actor])).toEqual(
        [
          [
            expect.stringMatching(
              /^showed "Risk review" on .* web page and held it in front, at the heading "Nope"$/,
            ),
            "firstmate",
          ],
        ],
      );
    } finally {
      detach();
      respond = async () => settled;
      supervisor.pressNote("card-risk");
    }
  });

  it("refuses a raw request that is not the first mate's, which would move a screen under its name", async () => {
    const before = asked.length;
    await expect(
      core.dispatch("inf:screens:show", ["page-ab12", { move: "show", card: "card-risk" }]),
    ).rejects.toThrow(MOVE_WORDS.firstMateOnly);
    await expect(
      core.dispatch("inf:screens:scroll", ["page-ab12", { move: "scroll", to: { edge: "end" } }]),
    ).rejects.toThrow(MOVE_WORDS.firstMateOnly);
    expect(asked).toHaveLength(before);
  });

  it("does not hold the captain's Settings changes behind a screen that has not answered", async () => {
    let release: (() => void) | undefined;
    respond = () =>
      new Promise((resolve) => {
        release = () => resolve(settled);
      });
    try {
      page();
      const { change } = tools();
      const slow = change("screen-scroll", { screen: "page-ab12", edge: "end" });
      const timeout = new Promise<string>((resolve) => setTimeout(() => resolve("held"), 3_000));
      const other = change("kept-files", { length: "week" }).then(() => "done");
      expect(await Promise.race([other, timeout])).toBe("done");
      release?.();
      await slow;
    } finally {
      respond = async () => settled;
    }
  });

  it("refuses a move in the switch's words while it is off and still reads the place", async () => {
    const { change, state } = tools();
    const before = asked.length;
    core.services.connector.store.setMoveOn(false);
    try {
      page();
      await expect(
        change("screen-show", { screen: "page-ab12", card: "card-risk" }),
      ).resolves.toMatchObject({ text: expect.stringContaining(MOVE_WORDS.off) });
      expect(asked).toHaveLength(before);
      const place = JSON.parse(
        (await state({ read: "screen-place", args: { screen: "page-ab12" } })).text,
      ).value;
      expect(place.place.heading).toBe("Risk");
    } finally {
      core.services.connector.store.setMoveOn(true);
    }
  });
});
