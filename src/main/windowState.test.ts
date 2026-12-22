import { join } from "node:path";
import { TrailLog } from "@core/interactionTrail/trailLog";
import type { TrailRecord } from "@shared/interactionTrail";
import type { PageState } from "@shared/screenState";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import {
  reportedError,
  type StateSources,
  webPageErrors,
  windowStateRuns,
  windowTrailErrors,
} from "./windowState";

/**
 * FORK-1160: "get the application state of any head that is being run, get
 * this exact head infinitary is running so that it can debug easier". The
 * app around the page adds the build, the frame and the last errors, and
 * none of them may carry a secret or this computer's home folder.
 */

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const PAGE: PageState = {
  screen: "window-macbook",
  page: COMMIT,
  window: { appWidth: 1440, appHeight: 900, focused: true, hidden: false, theme: "dark" },
  showing: {
    window: { view: "stage", center: "stack", shown: "card", cards: 3, listOpen: false },
    conversation: false,
    panels: [],
  },
  link: { state: "live", welcomes: 2, replaying: false, tooFarApart: false },
};

const sources = (over: Partial<StateSources> = {}): StateSources => ({
  app: "0.8.20",
  build: { source: true, commit: COMMIT },
  electron: "41.0.0",
  system: "macOS 26.1",
  uncommitted: async () => 4,
  frame: () => ({ width: 1500, height: 960, fullScreen: false }),
  errors: () => [],
  ...over,
});

const answering = (answer: unknown) => async () => answer as never;

describe("a head's own state answer", () => {
  it("adds the app's build, the window's frame and the uncommitted files of a source run to the page's answer", async () => {
    const state = await windowStateRuns(answering(PAGE), sources(), "/Users/me")({ kind: "state" });
    expect(state).toMatchObject({
      screen: "window-macbook",
      build: {
        app: "0.8.20",
        commit: COMMIT,
        origin: "source",
        uncommitted: 4,
        page: COMMIT,
        electron: "41.0.0",
      },
      window: { width: 1500, height: 960, fullScreen: false, appWidth: 1440, theme: "dark" },
      link: { welcomes: 2 },
    });
  });

  it("keeps the last twenty errors, cuts them, and redacts a secret and the home folder", async () => {
    const kept = Array.from({ length: 25 }, (_, n) => ({
      at: 1_797_000_000_000 + n,
      message: `failure ${n}`,
    }));
    kept[24] = {
      at: 1_797_000_000_024,
      message:
        "request to /Users/me/work failed with Authorization: Bearer sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789",
      stack: `Error: x\n at /Users/me/work/app.js:1:1${"\n at pad".repeat(300)}`,
    } as never;
    const state = (await windowStateRuns(
      answering(PAGE),
      sources({ errors: () => kept }),
      "/Users/me",
    )({ kind: "state" })) as {
      errors: { message: string; stack?: string }[];
    };
    expect(state.errors).toHaveLength(20);
    expect(state.errors[0]?.message).toBe("failure 5");
    const last = state.errors[19];
    expect(last?.message).not.toContain("sk-ant");
    expect(last?.message).not.toContain("/Users/me");
    expect(last?.message).toContain("~/work");
    expect(last?.stack?.length).toBeLessThanOrEqual(1_000);
  });

  it("reads a web page's errors from the web view's log and leaves the window's frame off", async () => {
    const asked: string[] = [];
    const state = (await windowStateRuns(
      answering({ ...PAGE, screen: "page-1" }),
      sources({
        errors: (page) => {
          asked.push(page);
          return page === "browser" ? [{ at: 1_797_000_000_000, message: "client threw" }] : [];
        },
      }),
      "/Users/me",
    )({ kind: "state", screen: "browser" })) as { window: object; errors: unknown[] };
    expect(asked).toEqual(["browser"]);
    expect(state.errors).toHaveLength(1);
    expect(state.window).not.toHaveProperty("width");
  });

  it("rejects with the page's own words when the page could not read itself", async () => {
    await expect(
      windowStateRuns(
        answering({ ran: false, why: "closed", message: "Not drawn yet" }),
        sources(),
        "/Users/me",
      )({ kind: "state" }),
    ).rejects.toThrow("Not drawn yet");
  });

  it("hands every other ask to the page unchanged", async () => {
    const seen: string[] = [];
    await windowStateRuns(
      async (asked) => {
        seen.push(asked.kind);
        return { commands: [] };
      },
      sources(),
      "/Users/me",
    )({ kind: "list" });
    expect(seen).toEqual(["list"]);
  });
});

describe("an error as a head reports it", () => {
  it("writes the home folder as ~", () => {
    expect(reportedError({ at: 1, message: "ENOENT /Users/me/a" }, "/Users/me").message).toBe(
      "ENOENT ~/a",
    );
  });
});

describe("the window's errors read from the trail file", () => {
  const env = {
    app: "0.8.20",
    build: COMMIT,
    os: "darwin 26.1 arm64",
    controlled: { app: "0.8.20", contract: "10.1.0", platform: "darwin" },
  } as const;
  const error = (at: number, side: "window" | "app", message: string): TrailRecord => ({
    kind: "error",
    at,
    message,
    stack: `Error: ${message}\n at run`,
    side,
    env,
  });

  it("keeps the window's own errors since the app started, never the app's or an older run's", () => {
    const path = join(scratchDir("infinitary-window-errors-"), "logs", "trail.jsonl");
    const log = new TrailLog(path);
    log.write(error(1_000, "window", "from an earlier run"));
    log.write(error(2_000, "window", "card list failed"));
    log.write(error(2_500, "app", "core failed"));
    expect(windowTrailErrors(path, 2_000)).toEqual([
      { at: 2_000, message: "card list failed", stack: "Error: card list failed\n at run" },
    ]);
  });
});

describe("a web page's errors", () => {
  it("are asked for by the page's own log id", async () => {
    const asked: (string | undefined)[] = [];
    await windowStateRuns(
      answering({ ...PAGE, screen: "page-1", logPage: "a1b2c3d4e5f6" }),
      sources({
        errors: (_page, logPage) => {
          asked.push(logPage);
          return [];
        },
      }),
      "/Users/me",
    )({ kind: "state", screen: "browser" });
    expect(asked).toEqual(["a1b2c3d4e5f6"]);
  });
});

describe("the error lines kept from web pages", () => {
  const line = (page: string, level: string, text: string) => ({
    at: 1_797_000_000_000,
    page,
    level,
    text,
  });

  it("keeps only the asked page's error lines", () => {
    const kept = [
      line("aaaa", "error", "mine"),
      line("bbbb", "error", "another page's"),
      line("aaaa", "warn", "not an error"),
    ];
    expect(webPageErrors(kept, "aaaa")).toEqual([{ at: 1_797_000_000_000, message: "mine" }]);
    expect(webPageErrors(kept, undefined)).toEqual([]);
  });
});
