import { describe, expect, it } from "vitest";
import { ACTIONS } from "./actions";
import { screensRead } from "./fork_screenActions";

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
    expect(() => args("screen-show", { screen: "a" })).toThrow("a card or a task");
    expect(() => args("screen-show", { screen: "a", card: "c", task: "T-1" })).toThrow(
      "a card or a task",
    );
    expect(() => args("screen-show", { screen: "a", card: "c", at: {} })).toThrow("one point");
    expect(() => args("screen-scroll", { screen: "a" })).toThrow("one point");
    expect(() => args("screen-scroll", { screen: "a", fraction: 0.2, edge: "end" })).toThrow(
      "one point",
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

  it("words the Activity line from what was asked", () => {
    expect(
      ACTIONS["screen-show"].done({ screen: "page-ab12", shown: "FORK-1804", pin: true }),
    ).toBe("showed FORK-1804 on screen page-ab12 and held it");
  });
});
