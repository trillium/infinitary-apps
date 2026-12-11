import { describe, expect, it } from "vitest";
import { describeControl, placeOf, type TrailElement, targetOfEntry } from "./trailElement";

/**
 * How a press names what it pressed (the captain's build request, item 1:
 * the element, the card and the panel): by the control's markup and the
 * entry around it, never its words.
 */

type Fake = { tagName: string; attributes: Record<string, string>; around?: Fake };

/** An element whose `closest` finds itself or an ancestor carrying the selector's one attribute. */
function element(fake: Fake): TrailElement {
  const own: TrailElement = {
    tagName: fake.tagName,
    getAttribute: (name) => fake.attributes[name] ?? null,
    getAttributeNames: () => Object.keys(fake.attributes),
    closest: (selector) => {
      const names = [...selector.matchAll(/\[([\w-]+)\]/g)].map((match) => match[1] as string);
      for (let at: Fake | undefined = fake; at; at = at.around)
        if (names.some((name) => name in at.attributes)) return at === fake ? own : element(at);
      return null;
    },
  };
  return own;
}

const stack: Fake = { tagName: "MAIN", attributes: { "data-window-region": "stage" } };
const sidePanel: Fake = { tagName: "ASIDE", attributes: { "data-side-panel": "tasks" } };

describe("a pressed control as the trail names it", () => {
  it("names the Show the card control by its command, and never its words", () => {
    const control = element({
      tagName: "BUTTON",
      attributes: {
        "data-key-command": "board.show-card",
        "aria-label": "Show the card",
        title: "Show the card for FORK-104",
      },
    });
    expect(describeControl(control)).toBe("button[data-key-command=board.show-card]");
  });

  it("leaves out a data hook whose value is words, and keeps one with no value", () => {
    const control = element({
      tagName: "DIV",
      attributes: {
        role: "button",
        "data-inf-action": "approve",
        "data-tip": "Approve the plan",
        "data-selected": "",
      },
    });
    expect(describeControl(control)).toBe(
      "div[role=button][data-inf-action=approve][data-selected]",
    );
  });

  it("finds the card, the side panel and the region around a control", () => {
    const row: Fake = {
      tagName: "LI",
      attributes: { "data-list-row-id": "c-81d2" },
      around: { ...sidePanel, around: stack },
    };
    const control = element({ tagName: "BUTTON", attributes: {}, around: row });
    expect(placeOf(control)).toEqual({ card: "c-81d2", panel: "tasks", region: "stage" });
  });

  it("reads a task's tab as the task and the conversation as no target", () => {
    expect(targetOfEntry("record:FORK-104")).toEqual({ task: "FORK-104" });
    expect(targetOfEntry("past:c-5f10")).toEqual({ card: "c-5f10" });
    expect(targetOfEntry("conversation")).toEqual({});
    expect(targetOfEntry("Waiting on you")).toEqual({});
  });
});
