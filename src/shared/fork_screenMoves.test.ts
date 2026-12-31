import { describe, expect, it } from "vitest";
import {
  decodeMove,
  encodeMove,
  headingInView,
  headingNamed,
  isScreenMoveCommand,
  roundFraction,
  SCREEN_MOVE_COMMANDS,
  scrollTopFor,
} from "./fork_screenMoves";
import { pageReport, windowReport } from "./screens";
import { windowRunRefusal } from "./windowRun";

// The captain's ask (FORK-1806): "how far down a card we are, and the ability to smooth scroll to a point".
describe("the heading in view", () => {
  // A card of 2,000 px read in a 600 px view: sections at 0, 0.3, 0.55 and 0.8 of its height.
  const headings = [
    { text: "Why", fraction: 0 },
    { text: "What changed", fraction: 0.3 },
    { text: "Before", fraction: 0.55 },
    { text: "After", fraction: 0.8 },
  ];

  it("is the topmost heading in the view's upper third", () => {
    // View 0.25 to 0.55: its upper third ends at 0.35, which holds "What changed" only.
    expect(headingInView(headings, 0.25, 0.55)).toBe("What changed");
  });

  it("is the last heading above the view when the upper third holds none", () => {
    // View 0.62 to 0.92: its upper third ends at 0.72; "Before" is above it, "After" is below the third.
    expect(headingInView(headings, 0.62, 0.92)).toBe("Before");
  });

  it("is none above the first heading", () => {
    expect(headingInView([{ text: "Later", fraction: 0.5 }], 0, 0.3)).toBeUndefined();
  });

  it("skips a heading a closed section hides, which has no fraction", () => {
    expect(headingInView([{ text: "Hidden" }, { text: "Shown", fraction: 0.1 }], 0.1, 0.4)).toBe(
      "Shown",
    );
  });
});

describe("finding a heading by its words", () => {
  const headings = [{ text: "Risk" }, { text: "Risks we accepted" }, { text: "Not done:" }];

  it("prefers the exact words, in any case", () => {
    expect(headingNamed(headings, "risk")?.text).toBe("Risk");
  });

  it("falls back to a heading that starts with the words, then one that holds them", () => {
    expect(headingNamed(headings, "risks")?.text).toBe("Risks we accepted");
    expect(headingNamed(headings, "accepted")?.text).toBe("Risks we accepted");
  });

  it("ignores a trailing colon and spacing", () => {
    expect(headingNamed(headings, "  not   done ")?.text).toBe("Not done:");
  });

  it("finds nothing for words no heading has", () => {
    expect(headingNamed(headings, "Verified")).toBeUndefined();
  });
});

describe("where a point scrolls to", () => {
  const scroller = { height: 600, scrollHeight: 2000 };

  it("puts a fraction of the whole height at the top", () => {
    expect(scrollTopFor({ fraction: 0.5 }, scroller, 0)).toBe(1000);
  });

  it("stops at the end, never past it", () => {
    expect(scrollTopFor({ fraction: 1 }, scroller, 0)).toBe(1400);
    expect(scrollTopFor({ edge: "end" }, scroller, 24)).toBe(1400);
  });

  it("leaves the space above an element's offset", () => {
    expect(scrollTopFor({ offset: 800 }, scroller, 24)).toBe(776);
    expect(scrollTopFor({ offset: 10 }, scroller, 24)).toBe(0);
  });

  it("rounds a fraction to two places", () => {
    expect(roundFraction(0.3333)).toBe(0.33);
    expect(roundFraction(1.4)).toBe(1);
  });
});

describe("a move carried by a window run", () => {
  it("round-trips through the run's target", () => {
    const move = {
      move: "show",
      by: "claude",
      task: "FORK-1804",
      tab: "timeline",
      pin: true,
    } as const;
    expect(decodeMove(encodeMove(move))).toEqual(move);
  });

  it("is no move when the target is not one", () => {
    expect(decodeMove("cards.go-to")).toBeNull();
    expect(decodeMove('{"move":"scroll","by":"x","to":{"fraction":2}}')).toBeNull();
    expect(decodeMove(undefined)).toBeNull();
  });

  it("is a command window run takes though the keyboard catalog lists none", () => {
    for (const command of Object.values(SCREEN_MOVE_COMMANDS)) {
      expect(isScreenMoveCommand(command)).toBe(true);
      expect(windowRunRefusal(command)).toBeNull();
    }
    expect(windowRunRefusal("screen.explode")).not.toBeNull();
  });
});

describe("a screen's report of its place", () => {
  const place = { top: 0.2, bottom: 0.5, at_end: false, heading: "Before" };

  it("is taken from a window with the task record in front and who pinned it", () => {
    const shown = {
      screen: "window-a",
      card: null,
      visible: true,
      record: { task: "t1", tab: "info" },
      place,
      pinned: { by: "claude" },
    };
    expect(windowReport(shown)).toEqual(shown);
  });

  it("stays a window's: it may still not claim a page's browser kind", () => {
    expect(() =>
      windowReport({ screen: "window-a", card: null, visible: true, kind: "browser" }),
    ).toThrow();
  });

  it("is carried through a page's report", () => {
    const kept = pageReport(
      { screen: "page-a", card: "c1", visible: true, place },
      { reach: "watch" },
    );
    expect(kept.place).toEqual(place);
    expect(kept.reach).toBe("watch");
  });
});
