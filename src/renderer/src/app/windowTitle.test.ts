import { withAppDecline } from "@shared/cardDecline";
import { noteDoneOf } from "@shared/cardLeave";
import type { Card } from "@shared/cards";
import { describe, expect, it } from "vitest";
import type { OpenRecord } from "./stack";
import { type TitleFocus, type TitleState, titleFields, titleText } from "./windowTitle";

/**
 * The window title for other programs, as INA-313's approved plan words it
 * (docs/keyboard.md, "The window title for other programs"): fixed fields
 * in a fixed order, each `name:value`, a field with no value left out.
 */

const TASKS = new Map([
  ["0f3d6a2c-5b1e-4f7a-9c2d-130130130130", { key: "INA-130" }],
  ["7a1c2e9b-3d4f-4b6a-8e1f-313313313313", { key: "INA-313" }],
]);
/** The board's row waiting on the first mate's decision `card-fm-merge-order`. */
const WAITING = new Map([["card-fm-merge-order", { key: "INA-147" }]]);
const tasks: TitleState["tasks"] = {
  byId: (id) => TASKS.get(id),
  waitingOn: (cardId) => WAITING.get(cardId),
};

function card(id: string, facts: Partial<Card>): Card {
  return withAppDecline({
    id,
    author: "crewmate",
    priority: 10,
    title: id,
    meta: "crewmate",
    body: "<p>Words.</p>",
    actions: [],
    status: "ready",
    createdAt: 1,
    ...facts,
  });
}

const NOTE = card("card-f768adf3-12", {
  taskId: "0f3d6a2c-5b1e-4f7a-9c2d-130130130130",
  noteDone: noteDoneOf("INA-130", false),
});
const DECISION = card("card-b45350b6-title-plan", {
  taskId: "7a1c2e9b-3d4f-4b6a-8e1f-313313313313",
  actions: [
    { id: "save-defer", label: "Save and defer" },
    { id: "abandon", label: "Abandon" },
    { id: "approve-build", label: "Approve and build", default: true },
  ],
});
const QUESTION = card("card-which-account", {
  taskId: "7a1c2e9b-3d4f-4b6a-8e1f-313313313313",
  asking: true,
  actions: [
    { id: "personal", label: "Personal account", default: true },
    { id: "work", label: "Work account" },
  ],
});
const MERGE = card("card-merge-title", {
  taskId: "0f3d6a2c-5b1e-4f7a-9c2d-130130130130",
  actions: [
    { id: "merge", label: "Merge", default: true, effect: { kind: "merge", after: "close" } },
  ],
});
const FIRST_MATE = card("card-fm-merge-order", {
  author: "firstmate",
  meta: "firstmate",
  actions: [
    { id: "first", label: "Merge INA-130 first", default: true },
    { id: "second", label: "Merge INA-147 first" },
  ],
});

const HOME: TitleState = {
  window: "main",
  view: "home",
  settings: undefined,
  cards: [],
  cardIndex: 0,
  heldBackCardIds: [],
  records: [],
  cardView: "stack",
  listOpen: false,
  tasks,
};

const showing = (cards: Card[], records: OpenRecord[] = []): TitleState => ({
  ...HOME,
  cards,
  records,
});

const BODY: TitleFocus = { part: "body", typing: false };

/** The title as a program reads it, with the fields after the dash. */
const fieldsOf = (state: TitleState, focus: TitleFocus) =>
  titleText(titleFields(state, focus)).replace("Infinitary — ", "");

describe("the window title's fields", () => {
  it("names a note being read with its one Done choice, its id and its task's key", () => {
    expect(titleText(titleFields(showing([NOTE]), BODY))).toBe(
      "Infinitary — inf:1 window:main view:home shown:card kind:note choices:1 card:card-f768adf3-12 task:INA-130 focus:body typing:no",
    );
  });

  it("tells a card's kind and counts its choices without the app's Decline", () => {
    expect(DECISION.actions.at(-1)?.declines).toBe(true);
    expect(fieldsOf(showing([DECISION]), BODY)).toBe(
      "inf:1 window:main view:home shown:card kind:decision choices:3 card:card-b45350b6-title-plan task:INA-313 focus:body typing:no",
    );
    // A question reads as a decision, as it would after a restart, which keeps no `asking`.
    expect(fieldsOf(showing([QUESTION]), BODY)).toContain("kind:decision choices:2 ");
    expect(fieldsOf(showing([MERGE]), BODY)).toContain("kind:merge choices:1 ");
    // A first mate decision about a task is found by the board row that waits on it.
    expect(fieldsOf(showing([FIRST_MATE]), BODY)).toContain(
      "kind:decision choices:2 card:card-fm-merge-order task:INA-147 ",
    );
    const bare = card("card-sign-in", { author: "host", meta: "host" });
    expect(fieldsOf(showing([bare]), BODY)).toBe(
      "inf:1 window:main view:home shown:card kind:note choices:0 card:card-sign-in focus:body typing:no",
    );
  });

  it("names the card the stack shows, not the newest", () => {
    expect(fieldsOf({ ...showing([NOTE, DECISION]), cardIndex: 1 }, BODY)).toContain(
      "card:card-b45350b6-title-plan ",
    );
  });

  it("names a task's tab with its key", () => {
    const id = "0f3d6a2c-5b1e-4f7a-9c2d-130130130130";
    const at = (record: OpenRecord, focus: TitleFocus = { part: "card", typing: false }) =>
      fieldsOf(showing([NOTE], [record]), focus);
    expect(at({ crewmateTaskId: id })).toBe(
      "inf:1 window:main view:home shown:task task:INA-130 tab:crewmate focus:card typing:no",
    );
    expect(at({ taskId: id })).toContain("shown:task task:INA-130 tab:info ");
    expect(at({ taskId: id, view: "activity" })).toContain("tab:activity ");
    expect(at({ taskId: id, view: "cards" })).toContain("tab:cards ");
    expect(at({ browserTaskId: id }, { part: "address", typing: true })).toBe(
      "inf:1 window:main view:home shown:task task:INA-130 tab:browser focus:address typing:yes",
    );
  });

  it("names a past card by its id, a panel's card by its panel, and the conversation", () => {
    expect(fieldsOf(showing([], [{ pastCardId: "card-closed-7" }]), BODY)).toBe(
      "inf:1 window:main view:home shown:past-card card:card-closed-7 focus:body typing:no",
    );
    const board: OpenRecord = {
      panelCard: {
        panel: "now",
        id: "board",
        view: "board",
        title: "Task board",
        width: "wide",
        height: "fill",
        data: null,
        revision: 1,
        kept: null,
        aim: null,
      },
    };
    expect(fieldsOf(showing([NOTE], [board]), { part: "panel", typing: false })).toBe(
      "inf:1 window:main view:home shown:panel panel:now focus:panel typing:no",
    );
    expect(fieldsOf(showing([NOTE], [{ conversation: {} }]), { part: "message" })).toBe(
      "inf:1 window:main view:home shown:conversation focus:message",
    );
  });

  it("shows nothing when no card is up or the list rests, and the focused side panel names itself", () => {
    expect(fieldsOf(HOME, { part: "message", typing: true })).toBe(
      "inf:1 window:main view:home shown:nothing focus:message typing:yes",
    );
    const resting = { ...showing([NOTE]), cardView: "list" as const, listOpen: false };
    expect(fieldsOf(resting, { part: "panel", panel: "now", typing: false })).toBe(
      "inf:1 window:main view:home shown:nothing panel:now focus:panel typing:no",
    );
  });

  it("names the open Settings section and nothing shown behind it", () => {
    const settings = { ...showing([NOTE]), view: "settings" as const, settings: "keyboard" };
    expect(fieldsOf(settings, { part: "settings", typing: false })).toBe(
      "inf:1 window:main view:settings settings:keyboard focus:settings typing:no",
    );
  });

  it("names the card overlay's own window", () => {
    expect(
      fieldsOf({ ...showing([DECISION]), window: "overlay" }, { part: "reply", typing: true }),
    ).toBe(
      "inf:1 window:overlay view:home shown:card kind:decision choices:3 card:card-b45350b6-title-plan task:INA-313 focus:reply typing:yes",
    );
  });

  it("writes every focus part, and leaves typing out until a frame has said", () => {
    const parts = [
      "message",
      "card",
      "body",
      "reply",
      "buttons",
      "find",
      "search",
      "panel",
      "settings",
      "browser",
      "address",
      "none",
    ] as const;
    for (const part of parts)
      expect(fieldsOf(HOME, { part })).toBe(
        `inf:1 window:main view:home shown:nothing focus:${part}`,
      );
  });
});
