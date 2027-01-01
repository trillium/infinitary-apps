import { describe, expect, it } from "vitest";
import { ACTIONS } from "./actions";
import { screenMoveWords, screensRead } from "./fork_screenActions";
import { MOVE_WORDS } from "./fork_screenMoves";

// Source: FORK-1875 part first-mate-moves: the first mate asks the screen moves as
// catalog actions and says in its reply what it moved.
const args = (name: "screen-show" | "screen-scroll", value: Record<string, unknown>) =>
  ACTIONS[name].toRequest(value, [], (path) => path);

describe("the first mate's screen actions", () => {
  it("asks a show of a task's record with a tab, a pin and a point", () => {
    expect(
      args("screen-show", {
        screen: "page-ab12",
        task: "FORK-1804",
        tab: "info",
        pin: true,
        at: { fraction: 0.5 },
      }),
    ).toEqual([
      "page-ab12",
      { move: "show", task: "FORK-1804", tab: "info", pin: true, at: { fraction: 0.5 } },
    ]);
  });

  it("asks exactly one of a card or a task, and exactly one point", () => {
    expect(() => args("screen-show", { screen: "a" })).toThrow(MOVE_WORDS.needsCardOrTask);
    expect(() => args("screen-show", { screen: "a", card: "c", task: "T-1" })).toThrow(
      MOVE_WORDS.needsCardOrTask,
    );
    expect(() => args("screen-show", { screen: "a", card: "c", at: {} })).toThrow(MOVE_WORDS.oneOf);
    expect(() => args("screen-scroll", { screen: "a" })).toThrow(MOVE_WORDS.oneOf);
    expect(() => args("screen-scroll", { screen: "a", fraction: 0.2, edge: "end" })).toThrow(
      MOVE_WORDS.oneOf,
    );
  });

  it("strips the # from an anchor and carries instant", () => {
    expect(args("screen-scroll", { screen: "a", anchor: "#risk", instant: true })).toEqual([
      "a",
      { move: "scroll", to: { anchor: "risk" }, instant: true },
    ]);
  });

  it("reads the screens for the first mate: what each shows, how far down and who pinned it", () => {
    expect(
      screensRead([
        {
          screen: "page-ab12",
          on: "MacBook",
          kind: "browser",
          card: null,
          record: { task: "FORK-1804", tab: "timeline" },
          place: { top: 0.1, bottom: 0.3, at_end: false, heading: "Intent" },
          pinned: { by: "first mate" },
          visible: true,
          since: 1,
        },
      ]),
    ).toEqual({
      screens: [
        {
          screen: "page-ab12",
          on: "MacBook",
          kind: "browser",
          record: "FORK-1804 timeline",
          place: { top: 0.1, bottom: 0.3, at_end: false, heading: "Intent" },
          pinned_by: "first mate",
          visible: true,
        },
      ],
    });
  });

  it("words the Activity line with the card's title, the computer and the point, never an id or JSON", () => {
    const rows = [
      {
        screen: "page-ab12",
        on: "MacBook",
        kind: "browser" as const,
        card: "card-risk",
        visible: true,
        since: 1,
      },
    ];
    const title = (card: string) => (card === "card-risk" ? "Risk review" : undefined);
    expect(
      screenMoveWords(
        "screen-show",
        [
          "page-ab12",
          { move: "show", task: "FORK-1804", tab: "timeline", pin: true, at: { fraction: 0.5 } },
        ],
        rows,
        title,
      ),
    ).toBe(
      "showed FORK-1804's record, timeline tab on MacBook web page and held it in front, at 50% down",
    );
    expect(
      screenMoveWords(
        "screen-scroll",
        ["page-ab12", { move: "scroll", to: { heading: "Risk" } }],
        rows,
        title,
      ),
    ).toBe('scrolled "Risk review" on MacBook web page to the heading "Risk"');
    expect(
      screenMoveWords(
        "screen-scroll",
        ["page-zz", { move: "scroll", to: { edge: "end" } }],
        rows,
        title,
      ),
    ).toBe("scrolled a screen to the end");
    expect(
      screenMoveWords(
        "screen-scroll",
        ["browser", { move: "scroll", to: { edge: "top" } }],
        rows,
        title,
      ),
    ).toBe("scrolled the web page used last to the top");
    // A point the screen never reached is left out of the line.
    expect(
      screenMoveWords(
        "screen-show",
        ["here", { move: "show", card: "card-risk", at: { heading: "Nope" } }],
        rows,
        title,
        true,
      ),
    ).toBe('showed "Risk review" on the window on the first mate\'s computer');
  });

  it("answers a move with its own words and leaves the screens list out, which holds the old place", () => {
    expect(ACTIONS["screen-scroll"].changedValue?.([], {})).toEqual({});
    expect(
      ACTIONS["screen-show"].answers?.({
        ran: true,
        message: "shown",
        value: {
          place: { top: 0, bottom: 0.2, at_end: false },
          front: { task: "FORK-1804" },
          pinned: null,
        },
      }),
    ).toEqual({
      message: "shown",
      front: { task: "FORK-1804" },
      place: { top: 0, bottom: 0.2, at_end: false },
    });
  });
});
