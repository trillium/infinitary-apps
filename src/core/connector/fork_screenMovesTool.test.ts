import { decodeMove, MOVE_WORDS } from "@shared/fork_screenMoves";
import { describe, expect, it } from "vitest";
import type { ScreenView } from "../devices/screens";
import {
  pointOf,
  type ScreenMovesHost,
  screenMoveTools,
  withoutHeadingWords,
} from "./fork_screenMovesTool";
import { screensAnswer } from "./screensTool";

/**
 * FORK-1806, part screen-moves: a program points the captain at a card or a
 * task's record on any screen, and reads and moves how far down it is.
 */

const PAGE: ScreenView = {
  screen: "page-ab12",
  on: "Office Mac mini",
  kind: "browser",
  reach: "watch",
  card: "card-release",
  visible: true,
  since: 1_797_000_000_000,
  place: { top: 0.2, bottom: 0.5, at_end: false, heading: "Before" },
};

function host(over: { on?: boolean; reads?: boolean } = {}) {
  const asked: unknown[][] = [];
  const moved: ScreenMovesHost = {
    dispatch: async (channel, args) => {
      asked.push([channel, ...args]);
      return {
        ran: true,
        message: "shown",
        value: {
          place: { top: 0.2, bottom: 0.5, at_end: false, heading: "Risk" },
          front: null,
          pinned: null,
        },
      };
    },
    on: () => over.on ?? true,
    reads: () => over.reads ?? false,
    seesCard: async () => ({}),
    seesTask: async (key) => key.toUpperCase(),
    refused: (message) => new Error(message),
  };
  const tools = Object.fromEntries(screenMoveTools(moved).map((tool) => [tool.name, tool]));
  return { asked, show: tools.show, scroll: tools.scroll };
}

const claude = { service: "claude" };

describe("show", () => {
  it("opens a task's record with its tab on a page, as one window run of the move", async () => {
    const { asked, show } = host();
    await show?.run({ screen: "page-ab12", task: "fork-1804", tab: "timeline", pin: true }, claude);
    const [channel, command, front, screen, target] = asked[0] ?? [];
    expect([channel, command, front, screen]).toEqual([
      "inf:window:run",
      "screen.show",
      false,
      "page-ab12",
    ]);
    expect(decodeMove(String(target))).toEqual({
      move: "show",
      by: "claude",
      task: "FORK-1804",
      tab: "timeline",
      pin: true,
    });
  });

  it("is refused in words while the person's switch is off, and moves nothing", async () => {
    const { asked, show } = host({ on: false });
    await expect(show?.run({ screen: "page-ab12", card: "card-release" }, claude)).rejects.toThrow(
      MOVE_WORDS.off,
    );
    expect(asked).toEqual([]);
  });

  it("takes a card or a task, not both and not neither, ", async () => {
    const { show } = host();
    await expect(show?.run({ screen: "page-ab12" }, claude)).rejects.toThrow(
      MOVE_WORDS.needsCardOrTask,
    );
    await expect(
      show?.run({ screen: "page-ab12", card: "c", task: "FORK-1" }, claude),
    ).rejects.toThrow(MOVE_WORDS.needsCardOrTask);
  });
});

describe("an answer's heading words", () => {
  it("are dropped from show and scroll for a service that may not read cards, and kept for one that may", async () => {
    for (const [reads, heading] of [
      [false, undefined],
      [true, "Risk"],
    ] as const) {
      const { show, scroll } = host({ reads });
      const shown = (await show?.run({ screen: "page-ab12", card: "card-release" }, claude)) as {
        place: { heading?: string };
      };
      const scrolled = (await scroll?.run({ screen: "page-ab12", edge: "end" }, claude)) as {
        place: { heading?: string };
      };
      expect(shown.place.heading, `show, reads ${reads}`).toBe(heading);
      expect(scrolled.place.heading, `scroll, reads ${reads}`).toBe(heading);
    }
  });
});

describe("scroll", () => {
  it("sends the one point asked, smooth unless instant", async () => {
    const { asked, scroll } = host();
    await scroll?.run({ screen: "page-ab12", heading: "Risk" }, claude);
    await scroll?.run({ screen: "page-ab12", fraction: 0.5, instant: true }, claude);
    expect(decodeMove(String(asked[0]?.[4]))).toEqual({
      move: "scroll",
      by: "claude",
      to: { heading: "Risk" },
    });
    expect(decodeMove(String(asked[1]?.[4]))).toEqual({
      move: "scroll",
      by: "claude",
      to: { fraction: 0.5 },
      instant: true,
    });
  });

  it("refuses no point and two points", async () => {
    const { scroll } = host();
    await expect(scroll?.run({ screen: "page-ab12" }, claude)).rejects.toThrow(MOVE_WORDS.oneOf);
    await expect(
      scroll?.run({ screen: "page-ab12", fraction: 0.2, edge: "end" }, claude),
    ).rejects.toThrow(MOVE_WORDS.oneOf);
  });

  it("is refused in words while the switch is off", async () => {
    const { scroll } = host({ on: false });
    await expect(scroll?.run({ screen: "page-ab12", edge: "top" }, claude)).rejects.toThrow(
      MOVE_WORDS.off,
    );
  });
});

describe("a point", () => {
  it("is the one named, with a leading # taken off an anchor", () => {
    expect(pointOf({ anchor: "#risk" })).toEqual({ anchor: "risk" });
    expect(pointOf({ edge: "end" })).toEqual({ edge: "end" });
    expect(pointOf({})).toBeNull();
  });
});

describe("screens rows with moves", () => {
  const reach = (moves: boolean) => ({
    screens: {
      list: () => [PAGE, { ...PAGE, screen: "page-zz", pinned: { by: "kiosk" } }],
      revision: () => 3,
    },
    cards: undefined,
    cardRow: () => ({}),
    picture: undefined,
    now: () => 0,
    ...(moves
      ? {
          moves: {
            keyOf: async (id: string) => id,
            headings: async () => [{ text: "Risk", level: 2, fraction: 0.6, anchor: "risk" }],
          },
        }
      : {}),
  });

  it("names the front, who pinned it and the place, and keeps one screen by its id", async () => {
    const { answer } = await screensAnswer({ screen: "page-zz" }, reach(true));
    expect(answer.screens).toMatchObject([
      {
        screen: "page-zz",
        front: { card: "card-release" },
        pinned: "kiosk",
        place: { top: 0.2, bottom: 0.5, at_end: false },
      },
    ]);
  });

  it("lists every heading with its fraction and anchor when asked", async () => {
    const { answer } = await screensAnswer({ screen: "page-ab12", headings: true }, reach(true));
    expect(answer.screens).toMatchObject([
      { headings: [{ text: "Risk", level: 2, fraction: 0.6, anchor: "risk" }] },
    ]);
  });

  it("gives a service that may not read cards the place without its heading's words", async () => {
    const { answer } = await screensAnswer({ screen: "page-ab12" }, reach(true));
    const [row] = answer.screens as { place: Record<string, unknown> }[];
    expect(row?.place).toEqual({ top: 0.2, bottom: 0.5, at_end: false });
  });

  it("gives a reading service the heading in view", async () => {
    const { answer } = await screensAnswer(
      { screen: "page-ab12" },
      { ...reach(true), cards: async () => [] },
    );
    const [row] = answer.screens as { place: Record<string, unknown> }[];
    expect(row?.place).toMatchObject({ heading: "Before" });
  });
});

// Source: FORK-844, the captain's ask: "is it maximized? Is it not maximized? ... are you 50% down the
// card? Are you looking at the card and have a image maximized? ... For every single build", and "we can
// guide it from the MCP tools".
describe("a card's size and its open picture", () => {
  it("go with show's move, and only what was named", async () => {
    const { asked, show } = host();
    await show?.run(
      { screen: "phone-1f0c", card: "card-chart", maximized: true, picture: 2 },
      claude,
    );
    await show?.run({ screen: "phone-1f0c", card: "card-chart", picture: null }, claude);
    expect(asked.map((ask) => decodeMove(String(ask[4])))).toEqual([
      { move: "show", by: "claude", card: "card-chart", maximized: true, picture: 2 },
      { move: "show", by: "claude", card: "card-chart", picture: null },
    ]);
  });

  it("are refused for a task's record, which has neither", async () => {
    const { asked, show } = host();
    await expect(
      show?.run({ screen: "phone-1f0c", task: "FORK-1", maximized: true }, claude),
    ).rejects.toThrow(MOVE_WORDS.viewNeedsCard);
    expect(asked).toEqual([]);
  });

  it("stand in a screens row as the screen said them, and not in an older screen's", async () => {
    const view = { maximized: true, open: { kind: "picture" as const, number: 2, of: 3 } };
    const { answer } = await screensAnswer(
      {},
      {
        screens: {
          list: () => [
            { ...PAGE, view },
            { ...PAGE, screen: "page-old" },
          ],
          revision: () => 1,
        },
        cards: undefined,
        cardRow: () => ({}),
        picture: undefined,
        now: () => 0,
        moves: { keyOf: async (id: string) => id, headings: async () => [] },
      },
    );
    const [now, old] = answer.screens as Record<string, unknown>[];
    expect(now?.view).toEqual(view);
    expect(old).not.toHaveProperty("view");
  });
});
