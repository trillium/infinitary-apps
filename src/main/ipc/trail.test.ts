import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { interactionId } from "@core/interactionTrail/scope";
import { readTrail, TrailLog } from "@core/interactionTrail/trailLog";
import type { TrailRecord } from "@shared/interactionTrail";
import type { CoreInvokeChannel } from "@shared/ipc";
import { describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { AppTrail } from "./trail";

/**
 * The app's half of the interaction trail (the captain's build request,
 * items 5 to 8): the one id across the window, the app and the first mate,
 * the environment stamp with the controlled first mate's version, what that
 * first mate holds for the pressed card, and the export. The motivating
 * case is a window on 0.8.17 controlling a first mate on 0.8.14.
 */

const PRESS = "3f9a0c1e7b2d4a68";
const OTHER_PRESS = "8c1d2e3f4a5b6c7d";
const LATER_PRESS = "b07e5a9c3d1f2e48";
const SELF = { app: "0.8.17-fork.2", build: "source", os: "darwin 26.1 arm64" };
const HOME_FOLDER = "/Users/riley";
const HEALTH = { version: "0.8.14", platform: "darwin", protocolVersion: "10.1.0" };
const STATE = { view: "home", cards: 2, listOpen: false, target: "not-in-window" } as const;

type Answers = Partial<Record<CoreInvokeChannel, (args: unknown[]) => unknown>>;

function appTrail(answers: Answers = {}, now: () => number = () => 1_796_960_812_000) {
  const dir = scratchDir("app-trail-");
  const path = join(dir, "logs", "trail.jsonl");
  const asked: { channel: string; args: unknown[] }[] = [];
  const trail = new AppTrail({
    path,
    self: SELF,
    dispatch: async (channel, args) => {
      asked.push({ channel, args });
      const answer = answers[channel];
      if (!answer) throw new Error(`${channel} has no answer here`);
      return answer(args);
    },
    save: async (name, data) => {
      writeFileSync(join(dir, name), data);
      return { savedAs: name, path: join(dir, name) };
    },
    homeFolder: HOME_FOLDER,
    now,
  });
  return { trail, path, dir, asked, records: () => readTrail(path, 0) };
}

const settled = () => new Promise<void>((done) => setImmediate(done));

describe("the app's half of the interaction trail", () => {
  it("pairs each request with the press whose note the same window sent just before it", () => {
    const { trail } = appTrail({ "inf:app:healthcheck": () => HEALTH });
    const handler = (id: string) =>
      ({ kind: "handler", id, at: 1, via: "call", action: "inf:cards:act" }) as const;
    trail.note(7, handler(PRESS));
    trail.note(8, handler(OTHER_PRESS));
    trail.note(7, handler(LATER_PRESS));
    expect(trail.take(8, "inf:cards:act")).toBe(OTHER_PRESS);
    // Two presses' requests on one channel leave in the order their notes came.
    expect(trail.take(7, "inf:cards:act")).toBe(PRESS);
    expect(trail.take(7, "inf:cards:act")).toBe(LATER_PRESS);
    expect(trail.take(7, "inf:cards:act")).toBeUndefined();
  });

  it("drops a note whose request never came within five seconds", () => {
    let clock = 10_000;
    const { trail } = appTrail({ "inf:app:healthcheck": () => HEALTH }, () => clock);
    trail.note(7, { kind: "handler", id: PRESS, at: clock, via: "call", action: "inf:cards:act" });
    clock += 5_001;
    expect(trail.take(7, "inf:cards:act")).toBeUndefined();
  });

  it("runs the request inside the press, so the link to the first mate carries the same id", async () => {
    const { trail, records } = appTrail({ "inf:app:healthcheck": () => HEALTH });
    expect(await trail.run(PRESS, "inf:cards:act", async () => interactionId())).toBe(PRESS);
    expect(records().map(({ kind, id, side }) => ({ kind, id, side }))).toEqual([
      { kind: "handler", id: PRESS, side: "app" },
      { kind: "outcome", id: PRESS, side: "app" },
    ]);
    expect(records().at(-1)).toMatchObject({
      result: "success",
      message: "inf:cards:act answered",
    });
  });

  it("keeps a failed request as an error under the press and still fails it", async () => {
    const { trail, records } = appTrail({ "inf:app:healthcheck": () => HEALTH });
    await expect(
      trail.run(PRESS, "inf:cards:act", async () => {
        throw new Error("No card with that id");
      }),
    ).rejects.toThrow("No card with that id");
    expect(records().at(-1)).toMatchObject({
      kind: "outcome",
      id: PRESS,
      result: "error",
      message: "inf:cards:act: No card with that id",
    });
  });

  it("stamps each record with its own version and the controlled first mate's", async () => {
    const { trail, records } = appTrail({ "inf:app:healthcheck": () => HEALTH });
    await settled();
    trail.note(7, {
      kind: "interaction",
      id: PRESS,
      at: 1,
      via: "press",
      element: "button[data-key-command=board.show-card]",
      state: STATE,
    });
    expect(records()[0]?.env).toEqual({
      ...SELF,
      controlled: { app: "0.8.14", contract: "10.1.0", platform: "darwin" },
    });
  });

  it("reads the version again as soon as the window shows another first mate", async () => {
    const versions: Record<string, typeof HEALTH> = {
      own: { ...HEALTH, version: "0.8.17-fork.2" },
      ultra: HEALTH,
    };
    let shown = "own";
    const dir = scratchDir("app-trail-");
    const path = join(dir, "logs", "trail.jsonl");
    const trail = new AppTrail({
      path,
      self: SELF,
      dispatch: async () => versions[shown],
      save: async () => ({ savedAs: "", path: "" }),
      homeFolder: HOME_FOLDER,
      shown: () => shown,
      now: () => 1_796_960_812_000,
    });
    await settled();
    shown = "ultra";
    // The window started over as the other first mate's asks it for its cards first.
    trail.take(7, "inf:cards:list");
    trail.note(7, { kind: "error", at: 1, message: "first" });
    await settled();
    trail.note(7, { kind: "error", at: 2, message: "second" });
    expect(readTrail(path, 0).map((record) => record.env.controlled)).toEqual([
      { unread: "the window shows another first mate; reading its version" },
      { app: "0.8.14", contract: "10.1.0", platform: "darwin" },
    ]);
  });

  it("says why it could not read the controlled first mate's version", async () => {
    const { trail, records } = appTrail({});
    await settled();
    trail.note(7, { kind: "error", at: 1, message: "boom" });
    expect(records()[0]?.env.controlled).toEqual({
      unread: "inf:app:healthcheck has no answer here",
    });
  });

  it("asks the first mate whether the pressed card and its task are there", async () => {
    const { trail, records } = appTrail({
      "inf:app:healthcheck": () => HEALTH,
      "inf:cards:list": () => [
        { id: "c-5f10", taskId: "FORK-104" },
        { id: "c-0aa3", taskId: "FORK-88" },
      ],
      "inf:tasks:detail": () => ({ id: "FORK-104", waitingCardId: "c-81d2" }),
    });
    trail.note(7, {
      kind: "interaction",
      id: PRESS,
      at: 1,
      via: "frame",
      element: "button[data-inf-action=show-card]",
      card: "c-81d2",
      task: "FORK-104",
      state: STATE,
    });
    await vi.waitFor(() =>
      expect(records().some((record) => record.kind === "snapshot")).toBe(true),
    );
    expect(records().find((record) => record.kind === "snapshot")).toMatchObject({
      kind: "snapshot",
      id: PRESS,
      side: "app",
      target: { card: "c-81d2", task: "FORK-104" },
      home: {
        card: "absent",
        task: "present",
        taskCards: ["c-5f10"],
        waitingCard: "c-81d2",
        waitingCardPresent: false,
      },
    });
  });
});

describe("an interaction trail export", () => {
  const ENV = {
    ...SELF,
    controlled: { app: "0.8.14", contract: "10.1.0", platform: "darwin" },
  } as const;
  const homeRecord: TrailRecord = {
    kind: "handler",
    id: PRESS,
    at: 1_796_960_811_500,
    via: "call",
    action: "inf:cards:act",
    side: "home",
    env: {
      ...ENV,
      app: "0.8.14",
      controlled: { app: "0.8.14", contract: "10.1.0", platform: "darwin" },
    },
  };

  it("writes both sides of the last ten minutes in time order, with the home folder as ~", async () => {
    const { trail, path, dir, asked } = appTrail({
      "inf:app:healthcheck": () => HEALTH,
      "inf:trail:records": () => ({ records: [homeRecord] }),
    });
    const log = new TrailLog(path);
    log.write({
      kind: "error",
      id: PRESS,
      at: 1_796_960_811_000,
      message: `ENOENT: ${HOME_FOLDER}/Library/x`,
      side: "window",
      env: ENV,
    });
    log.write({ ...homeRecord, at: 1_796_960_811_900, side: "app" });
    // Older than ten minutes before the export, so it stays out.
    log.write({ ...homeRecord, at: 1_796_960_000_000, side: "app" });

    const exported = await trail.export();
    expect(asked.find((entry) => entry.channel === "inf:trail:records")?.args).toEqual([
      1_796_960_812_000 - 10 * 60_000,
    ]);
    expect(exported.records).toBe(3);
    const file = JSON.parse(readFileSync(join(dir, exported.savedAs), "utf8"));
    expect(file.format).toBe("infinitary-interaction-trail");
    expect(file.homeMissing).toBeUndefined();
    expect(file.records.map((record: TrailRecord) => [record.side, record.kind])).toEqual([
      ["window", "error"],
      ["home", "handler"],
      ["app", "handler"],
    ]);
    expect(file.records[0].message).toBe("ENOENT: ~/Library/x");
  });

  it("keeps its own side and says why when the first mate keeps no trail", async () => {
    const { trail, path, dir } = appTrail({ "inf:app:healthcheck": () => HEALTH });
    new TrailLog(path).write({ ...homeRecord, at: 1_796_960_811_900, side: "app" });
    const exported = await trail.export();
    expect(exported.homeMissing).toBe("inf:trail:records has no answer here");
    const file = JSON.parse(readFileSync(join(dir, exported.savedAs), "utf8"));
    expect(file.homeMissing).toBe("inf:trail:records has no answer here");
    expect(file.records).toHaveLength(1);
  });
});
