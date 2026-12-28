import * as m from "@shared/i18n/messages.generated";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { projectFocus } from "../../src/renderer/src/app/projectFocus";
import { useShellStore } from "../../src/renderer/src/app/store";
import { useAnnotationBridge } from "../../src/renderer/src/cards/annotationBridge";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { Position, Range, Selection } from "../../src/renderer/src/cursorless/lib-common/index";
import { setActionRunner } from "../../src/renderer/src/hats/hatActionMap";
import { windowIde } from "../../src/renderer/src/hats/hatAllocator";
import { clearHatNotice, hatNoticeWords } from "../../src/renderer/src/hats/hatsState";
import { hatTarget, namedTask } from "../../src/renderer/src/hats/hatTarget";
import type { HatLine } from "../../src/renderer/src/hats/hatTargets";
import { scanHatLines } from "../../src/renderer/src/hats/hatTargets";
import { runCommandOn } from "../../src/renderer/src/hats/uiActionRun";
import {
  BoxEditor,
  beginCommand,
  endCommand,
  WindowEditor,
} from "../../src/renderer/src/hats/windowEditor";
import { trackFrame } from "../../src/renderer/src/plugins/frames/frameFocus";
import { command, hatOn, installDoorPage, mount } from "./cursorlessDoorKit";

/** Binds a card's body to Annotate as the card's stage does, which is what makes the card offer Point at. */
function Bound({ cardId }: { cardId: string }) {
  useAnnotationBridge(cardId, "Card words here", { current: null }, { current: null });
  return null;
}

installDoorPage();

/** Puts a card on the stack as the shown one, so a window command on it needs no bringing forward. */
function showCard(id: string): void {
  const before = useShellStore.getState();
  useShellStore.setState({ cards: [{ id } as never], cardIndex: 0 });
  onTestFinished(() =>
    useShellStore.setState({ cards: before.cards, cardIndex: before.cardIndex }),
  );
}

/** Lets the window's task board read these rows, as the board's push and read would give them. */
function seedBoard(rows: { id: string; key: string }[]): void {
  const board = {
    seq: 1,
    at: 0,
    projects: [],
    tasks: rows.map((row) => ({ ...row, projectId: "project-1", status: "running" })),
    links: [],
  };
  const held = window.infinitary;
  const bridge = held as unknown as Record<string, unknown> | undefined;
  window.infinitary = {
    ...bridge,
    tasks: {
      onBoardJson: (listener: (json: string) => void) => {
        queueMicrotask(() => listener(JSON.stringify(board)));
        return () => {};
      },
      onBoardDelta: () => () => {},
    },
    events: { on: () => () => {} },
    plugins: {
      ...(bridge?.plugins as object),
      read: async (name: string) => (name === "tasks.board" ? board : []),
    },
  } as never;
  onTestFinished(() => {
    window.infinitary = held;
  });
}

/**
 * Intent (the captain's Dec 17 words on FORK-25): Cursorless's comment is
 * Annotate on the target (a word, a range, a line, the current selection or
 * the whole card) with the caret in the note box, and says so where it cannot
 * reach; every command id runs on the card or task under the hat; the actions
 * of the plan's part 4 run Infinitary actions.
 */
const ran: string[] = [];
beforeEach(() => {
  ran.length = 0;
  useShellStore.setState({ annotationPick: null });
  setActionRunner(async (id) => {
    ran.push(id);
    return { ran: true, message: "ok" };
  });
});
afterEach(() => {
  setActionRunner(null);
  clearHatNotice();
});

type Ask = {
  act: string;
  open?: boolean;
  line: number;
  from: number;
  to: number;
  lineEnd?: number;
  endWord?: string;
  endTo?: number;
};

/** What the card's page answers to a fold, and whether Annotate opens a note box for a pick. */
let foldAnswer = "done";
let boxless = false;
beforeEach(() => {
  foldAnswer = "done";
  boxless = false;
});

async function withCard(
  cardId: string,
  run: (editor: WindowEditor, asked: (Ask | "annotate")[], host: HTMLElement) => Promise<void>,
  lines: string[] = ["Card words here", "Second line"],
  code?: HatLine["code"],
) {
  const host = mount(
    `<div data-stage-entry-id="${cardId}"><div data-card-body=""><iframe></iframe></div></div><p>Window words</p>`,
  );
  if (cardId === "card-1") {
    const point = document.createElement("button");
    point.setAttribute("data-card-point-at", cardId);
    host.append(point);
    const root = createRoot(document.createElement("div"));
    act(() => root.render(createElement(Bound, { cardId })));
    onTestFinished(() => root.unmount());
  }
  const scan = scanHatLines();
  const [windowLine] = scan.lines as [HatLine];
  const frame = host.querySelector("iframe") as HTMLIFrameElement;
  const asked: (Ask | "annotate")[] = [];
  const stop = trackFrame({ current: frame }, {
    hatsAct: async (ask: Ask) => {
      asked.push(ask);
      return ask.act === "fold" ? foldAnswer : "done";
    },
    hatsMeasure: async () => null,
    hatsReadSeq: () => 7,
    returnFocus: () => {},
    hatsSend: () => () => {
      asked.push("annotate");
      if (boxless) return;
      const pop = document.createElement("div");
      pop.className = "inf-annotation-popover";
      pop.append(document.createElement("textarea"));
      host.append(pop);
      useShellStore.setState({
        annotationPick: { cardId, note: { part: asked.length } } as never,
      });
    },
  } as never);
  const cardLine = (index: number, text: string) =>
    ({
      ...windowLine,
      text,
      code,
      segments: [],
      inFrame: { frame, seq: 7, index, scale: 1, writable: 0 },
    }) as unknown as HatLine;
  try {
    await run(
      new WindowEditor(
        [windowLine, ...lines.map((text, index) => cardLine(index, text))],
        [0, ...lines.map((_, index) => (index + 1) * 2 ** 24)],
        0,
      ),
      asked,
      host,
    );
  } finally {
    stop();
    scan.release();
  }
}

test("comment on a card's word opens Annotate with the caret in the note box", async () => {
  await withCard("card-1", async (editor, asked) => {
    editor.goLive();
    await editor.toggleLineComment([new Range(new Position(1, 5), new Position(1, 10))]);
    expect(asked).toMatchObject([{ act: "take", line: 0, from: 5, to: 10 }, "annotate"]);
    expect(document.activeElement).toBe(document.querySelector(".inf-annotation-popover textarea"));
  });
});

test("comment on a range across lines of a card selects it in the card's page, then opens Annotate", async () => {
  await withCard("card-1", async (editor, asked) => {
    editor.goLive();
    await editor.toggleLineComment([new Range(new Position(1, 5), new Position(2, 4))]);
    expect(asked).toMatchObject([
      { act: "take", line: 0, from: 5, to: 15, lineEnd: 1, endTo: 4 },
      "annotate",
    ]);
    expect(document.activeElement).toBe(document.querySelector(".inf-annotation-popover textarea"));
  });
});

test("comment on a range across lines of one block of code selects it, then opens Annotate", async () => {
  await withCard(
    "card-1",
    async (editor, asked) => {
      editor.goLive();
      await editor.toggleLineComment([new Range(new Position(1, 9), new Position(3, 1))]);
      expect(asked).toMatchObject([
        { act: "take", line: 0, from: 9, to: 14, lineEnd: 2, endTo: 1, endWord: "}" },
        "annotate",
      ]);
    },
    ["function a() {", "  return 1;", "}"],
    { block: {}, language: "typescript" },
  );
});

test("comment on the whole card selects every line of its page, then opens Annotate", async () => {
  await withCard("card-1", async (editor, asked) => {
    editor.goLive();
    await editor.toggleLineComment([new Range(new Position(1, 0), new Position(2, 11))]);
    expect(asked).toMatchObject([
      { act: "take", line: 0, from: 0, to: 15, lineEnd: 1, endTo: 11 },
      "annotate",
    ]);
  });
});

test("comment on the current selection annotates what the card's page already selected", async () => {
  await withCard("card-1", async (editor, asked, host) => {
    editor.goLive();
    (host.querySelector("iframe") as HTMLIFrameElement).focus();
    // What the engine sends for "this": the window's own cursor, an empty range on a window line.
    await editor.toggleLineComment([new Range(new Position(0, 0), new Position(0, 0))]);
    expect(asked).toEqual(["annotate"]);
    expect(document.activeElement).toBe(document.querySelector(".inf-annotation-popover textarea"));
  });
});

test("comment says its own words when Annotate opens no note box in time", async () => {
  boxless = true;
  await withCard("card-1", async (editor) => {
    editor.goLive();
    await expect(
      editor.toggleLineComment([new Range(new Position(1, 5), new Position(1, 10))]),
    ).rejects.toThrow(m.hatsAnswerAnnotateNoBox());
  });
});

test("a second comment takes the caret to its own note box, not the one already open", async () => {
  await withCard("card-1", async (editor, _asked, host) => {
    editor.goLive();
    const old = document.createElement("div");
    old.className = "inf-annotation-popover";
    old.append(document.createElement("textarea"));
    host.append(old);
    useShellStore.setState({ annotationPick: { cardId: "card-1", note: { part: 0 } } as never });
    await editor.toggleLineComment([new Range(new Position(1, 5), new Position(1, 10))]);
    const boxes = document.querySelectorAll(".inf-annotation-popover textarea");
    expect(boxes).toHaveLength(2);
    expect(document.activeElement).toBe(boxes[1]);
  });
});

test("comment where Annotate cannot reach is refused in words, and no box opens", async () => {
  await withCard("card-1", async (editor, asked) => {
    editor.goLive();
    // A word of the window itself, such as a task row or the conversation.
    await expect(
      editor.toggleLineComment([new Range(new Position(0, 0), new Position(0, 6))]),
    ).rejects.toThrow(m.hatsAnswerAnnotateUnreachable());
    expect(asked).toEqual([]);
  });
  await withCard("card-2", async (editor, asked) => {
    editor.goLive();
    await expect(
      editor.toggleLineComment([new Range(new Position(1, 5), new Position(1, 10))]),
    ).rejects.toThrow(m.hatsAnswerAnnotateUnreachable());
    expect(asked).toMatchObject([{ act: "take" }]);
  });
});

test("fold closes the section a word sits in and unfold opens it", async () => {
  const host = mount(`<details open><summary>Section</summary><p>Inside words</p></details>`);
  const scan = scanHatLines();
  const editor = new WindowEditor(scan.lines as HatLine[], [0, 2 ** 24, 2 * 2 ** 24], 0);
  const words = host.querySelector("p")?.firstChild as Text;
  window.getSelection()?.setBaseAndExtent(words, 0, words, 6);
  editor.goLive();
  await editor.fold();
  expect(host.querySelector("details")?.open).toBe(false);
  await editor.unfold();
  expect(host.querySelector("details")?.open).toBe(true);
  scan.release();
});

test("fold, unfold and toggle-details reach the section around a word of a card's page", async () => {
  showCard("card-1");
  await withCard("card-1", async (editor, asked, host) => {
    editor.goLive();
    const thread = document.createElement("div");
    thread.setAttribute("data-card-thread", "card-1");
    host.append(thread);
    const word = new Range(new Position(1, 5), new Position(1, 10));
    await editor.fold([word]);
    await editor.unfold([word]);
    await runCommandOn("action.card.toggle-details", editor.hatTarget(word), async () => ({
      ran: true,
      message: "",
    }));
    expect(asked).toMatchObject([
      { act: "fold", open: false, line: 0, from: 5, to: 10 },
      { act: "fold", open: true, line: 0, from: 5, to: 10 },
      { act: "fold", line: 0, from: 5, to: 10 },
    ]);
    expect(asked[2]).not.toHaveProperty("open", expect.anything());
    // A word of the page that sits in no section folds the card's thread, only in the word's direction.
    foldAnswer = "none";
    await editor.unfold([word]);
    expect(ran).toEqual([]);
    await editor.fold([word]);
    expect(ran).toEqual(["cards.thread"]);
  });
});

test("a hat on a frame line of a card that is not shown keeps its line and the card for the command that follows", async () => {
  await withCard(
    "card-9",
    async (editor) => {
      editor.goLive();
      // The engine selects the target before it runs a command; the command then reads it back.
      await editor.setSelections([new Selection(new Position(2, 0), new Position(2, 6))]);
      const target = editor.hatTarget();
      expect(target).toMatchObject({ cardId: "card-9", keys: ["SCR-12"] });
      expect(target.element).toBeInstanceOf(HTMLIFrameElement);
      expect(target.at).toMatchObject({ from: 0, to: 6 });
    },
    ["Card words here", "SCR-12 failed"],
  );
});

test("fold and unfold outside a section move the card's thread only in their own direction", async () => {
  const before = useShellStore.getState();
  useShellStore.setState({ cards: [{ id: "card-1" } as never], cardIndex: 0 });
  onTestFinished(() =>
    useShellStore.setState({ cards: before.cards, cardIndex: before.cardIndex }),
  );
  const host = mount(
    `<div data-stage-entry-id="card-1"><p>Card words</p><div data-card-thread="card-1"></div></div>`,
  );
  const scan = scanHatLines();
  const editor = new WindowEditor(scan.lines as HatLine[], [0, 2 ** 24], 0);
  const words = host.querySelector("p")?.firstChild as Text;
  window.getSelection()?.setBaseAndExtent(words, 0, words, 4);
  editor.goLive();
  await editor.unfold();
  expect(ran).toEqual([]);
  await editor.fold();
  expect(ran).toEqual(["cards.thread"]);
  scan.release();
});

/** Shows card-1 and keeps card-9 behind it, and records each command with the card shown when it ran. */
function cardBehind(): string[] {
  const before = useShellStore.getState();
  useShellStore.setState({ cards: [{ id: "card-1" }, { id: "card-9" }] as never, cardIndex: 0 });
  onTestFinished(() =>
    useShellStore.setState({ cards: before.cards, cardIndex: before.cardIndex }),
  );
  const seen: string[] = [];
  setActionRunner(async (id) => {
    const state = useShellStore.getState();
    seen.push(`${id}@${state.cards[state.cardIndex]?.id}`);
    return { ran: true, message: "ok" };
  });
  return seen;
}

test("the part 4 actions run their Infinitary actions on the card the hat sits on, not the shown one", async () => {
  const seen = cardBehind();
  await withCard("card-9", async (editor) => {
    editor.goLive();
    const word = new Range(new Position(1, 5), new Position(1, 10));
    await editor.showReferences(word);
    await editor.revealDefinition(word);
    await editor.showDebugHover(word);
    await editor.quickFix(word);
    await editor.openLink(word, { openAside: true });
  });
  expect(seen).toEqual([
    "cards.point-at@card-9",
    "cards.show-info@card-9",
    "cards.show-crewmate@card-9",
    "focus.card-actions@card-9",
    "cards.show-browser@card-9",
  ]);
});

/** Intent (the review of FORK-928): follow split on a word of a text box in a card shows that card's Browser tab, as it does on the card's page. */
test("follow split on a word of a card's text box shows the card's Browser tab", async () => {
  const seen = cardBehind();
  const host = mount(
    `<div data-stage-entry-id="card-9"><textarea id="reply">look at this page</textarea></div>`,
  );
  const editor = new BoxEditor(host.querySelector("textarea") as HTMLTextAreaElement, () => {});
  editor.goLive();
  await editor.openLink(new Range(new Position(0, 8), new Position(0, 12)), { openAside: true });
  expect(seen).toEqual(["cards.show-browser@card-9"]);
});

test("type deaf on a card-page line naming a task shows that task's project only", async () => {
  seedBoard([{ id: "task-12", key: "SCR-12" }]);
  const picked = vi.spyOn(projectFocus, "pick").mockImplementation(() => {});
  onTestFinished(() => picked.mockRestore());
  await withCard(
    "card-9",
    async (editor) => {
      editor.goLive();
      await editor.revealTypeDefinition(new Range(new Position(2, 0), new Position(2, 6)));
    },
    ["Card words here", "SCR-12 failed"],
  );
  expect(picked).toHaveBeenCalledWith("project-1");
});

/** What the engine does for a spoken command id: selects the target, then asks the IDE to run the id. */
async function sayIdOn(editor: WindowEditor, id: string, selection: Selection): Promise<void> {
  beginCommand();
  await editor.setSelections([selection]);
  try {
    await windowIde.executeCommand(id);
  } finally {
    endCommand();
  }
}

test("a command id said on a card-page line runs on that card and on the task its line names", async () => {
  seedBoard([{ id: "task-12", key: "SCR-12" }]);
  const seen = cardBehind();
  const pinned = vi.fn(async () => ({ ok: true as const }));
  const bridge = window.infinitary;
  Object.assign(window, { infinitary: { ...bridge, task: { pin: pinned } } });
  onTestFinished(() => {
    Object.assign(window, { infinitary: bridge });
  });
  const opened: string[] = [];
  const held = useShellStore.getState().openRecord;
  useShellStore.setState({ openRecord: ((id: string) => opened.push(id)) as never });
  onTestFinished(() => useShellStore.setState({ openRecord: held }));
  await withCard(
    "card-9",
    async (editor) => {
      editor.goLive();
      const line = new Selection(new Position(2, 0), new Position(2, 6));
      await sayIdOn(editor, "cards.maximize", line);
      await sayIdOn(editor, "action.task.pin", line);
      await sayIdOn(editor, "cards.show-info", line);
    },
    ["Card words here", "SCR-12 failed"],
  );
  expect(seen).toEqual(["cards.maximize@card-9"]);
  expect(pinned).toHaveBeenCalledWith("task-12", true);
  expect(opened).toEqual(["task-12"]);
});

test("hover says the label under the hat, and refuses where there is none", async () => {
  const host = mount(`<button aria-label="Maximize this card">Max</button><p>Plain</p>`);
  const scan = scanHatLines();
  const editor = new WindowEditor(scan.lines as HatLine[], [0, 2 ** 24], 0);
  const text = host.querySelector("button")?.firstChild as Text;
  window.getSelection()?.setBaseAndExtent(text, 0, text, 3);
  editor.goLive();
  await editor.showHover();
  expect(hatNoticeWords()).toBe("Maximize this card");
  const plain = host.querySelector("p")?.firstChild as Text;
  window.getSelection()?.setBaseAndExtent(plain, 0, plain, 5);
  await expect(editor.showHover()).rejects.toThrow(m.hatsAnswerNoLabel());
  scan.release();
});

test("hover does not borrow the label of a region around a plain word", async () => {
  const host = mount(`<div aria-label="Card list"><p>Plain words</p></div>`);
  const scan = scanHatLines();
  const editor = new WindowEditor(scan.lines as HatLine[], [0], 0);
  const plain = host.querySelector("p")?.firstChild as Text;
  window.getSelection()?.setBaseAndExtent(plain, 0, plain, 5);
  editor.goLive();
  clearHatNotice();
  await expect(editor.showHover()).rejects.toThrow(m.hatsAnswerNoLabel());
  expect(hatNoticeWords()).not.toBe("Card list");
  scan.release();
});

test("a hat on a card that is not shown names that card, and one in a panel names the task its line holds", async () => {
  seedBoard([{ id: "task-12", key: "SCR-12" }]);
  const host = mount(
    `<div data-stage-entry-id="card-9"><p>Card words</p></div><section><p>SCR-12 build failed</p><p>SCR-3 and SCR-4</p></section>`,
  );
  const [cardWords, one, two] = [...host.querySelectorAll("p")];
  expect(hatTarget({ element: cardWords ?? null, line: "Card words", selected: "" }).cardId).toBe(
    "card-9",
  );
  expect(
    hatTarget({ element: one ?? null, line: "SCR-12 build failed", selected: "" }),
  ).toMatchObject({
    cardId: null,
    keys: ["SCR-12"],
  });
  expect(hatTarget({ element: two ?? null, line: "SCR-3 and SCR-4", selected: "" }).keys).toEqual(
    [],
  );
  expect(
    hatTarget({ element: two ?? null, line: "SCR-3 and SCR-4", selected: "SCR-4" }).keys,
  ).toEqual(["SCR-4"]);
  // Words shaped like a key but recorded as no task's name no task, so the card's own task stays.
  expect(
    (
      await namedTask(
        hatTarget({ element: one ?? null, line: "SCR-12 build failed", selected: "" }),
      )
    )?.id,
  ).toBe("task-12");
  const looks = hatTarget({ element: one ?? null, line: "uses UTF-8 here", selected: "" });
  expect(looks.keys).toEqual(["UTF-8"]);
  expect(await namedTask(looks)).toBeUndefined();
});

test("a card command on a hat outside every card is refused, and a task view opens the task the hat names", async () => {
  seedBoard([{ id: "task-12", key: "SCR-12" }]);
  const host = mount(`<section><p>SCR-12 build failed</p></section>`);
  const target = hatTarget({
    element: host.querySelector("p"),
    line: "SCR-12 build failed",
    selected: "",
  });
  ran.length = 0;
  const opened: string[] = [];
  const held = useShellStore.getState().openRecord;
  useShellStore.setState({ openRecord: ((id: string) => opened.push(id)) as never });
  onTestFinished(() => useShellStore.setState({ openRecord: held }));
  const run = async (id: string) => {
    ran.push(id);
    return { ran: true, message: "" };
  };
  await expect(runCommandOn("cards.point-at", target, run)).rejects.toThrow(m.hatsAnswerNoCard());
  await runCommandOn("cards.show-info", target, run);
  expect(ran).toEqual([]);
  expect(opened).toEqual(["task-12"]);
  // Inspect opens that task's crewmate view, and a command on the card list needs no card.
  const crewmate: string[] = [];
  const heldView = useShellStore.getState().openCrewmateView;
  useShellStore.setState({ openCrewmateView: ((id: string) => crewmate.push(id)) as never });
  onTestFinished(() => useShellStore.setState({ openCrewmateView: heldView }));
  await runCommandOn("cards.show-crewmate", target, run);
  expect(crewmate).toEqual(["task-12"]);
  await runCommandOn("cards.next", target, run);
  expect(ran).toEqual(["cards.next"]);
  // A command on one card, such as Find in this card, is refused outside every card and runs nowhere.
  for (const id of [
    "cards.find",
    "cards.select-words",
    "cards.next-tab",
    "cards.share",
    "cards.link-input",
    "cards.show-timeline",
    "task.switch-model",
    "task.move-computer",
    "task.close-done",
    "task.edit-tags",
    "task.fast-path",
    "cards.show-cards",
    "cards.next-question",
    "cards.previous-question",
    "cards.unanswered-question",
    "browser.control",
    "browser.page",
    "browser.address",
    "browser.card",
    "focus.card-reply",
    "focus.card-body",
  ])
    await expect(runCommandOn(id, target, run)).rejects.toThrow(m.hatsAnswerNoCard());
  expect(ran).toEqual(["cards.next"]);
});

test("a key-shaped word that names no task answers at once, not after the wait", async () => {
  seedBoard([{ id: "task-12", key: "SCR-12" }]);
  const host = mount(`<p>uses UTF-8 here</p>`);
  const target = hatTarget({
    element: host.querySelector("p"),
    line: "uses UTF-8 here",
    selected: "",
  });
  const started = performance.now();
  expect(await namedTask(target)).toBeUndefined();
  expect(performance.now() - started).toBeLessThan(1500);
});

test("a command id runs on the task under the hat, and an id that needs input is refused", async () => {
  const run = vi.fn(async () => ({ ok: true as const }));
  const bridge = window.infinitary;
  Object.assign(window, { infinitary: { ...bridge, task: { run, pin: run } } });
  onTestFinished(() => {
    Object.assign(window, { infinitary: bridge });
  });
  const target = { cardId: null, keys: [], cardTaskId: "task-1", element: null, at: null };
  await runCommandOn("action.task.stop", target, async () => ({ ran: true, message: "" }));
  expect(run).toHaveBeenCalledWith("task-1", "stop-task");
  await expect(
    runCommandOn("action.card.send-reply", target, async () => ({ ran: true, message: "" })),
  ).rejects.toThrow(m.hatsAnswerNeedsInput({ id: "action.card.send-reply" }));
  await expect(
    runCommandOn("action.device-invite", target, async () => ({ ran: true, message: "" })),
  ).rejects.toThrow(m.hatsAnswerActionNotRun({ id: "action.device-invite" }));
  await expect(
    runCommandOn("action.task.pinn", target, async () => ({ ran: true, message: "" })),
  ).rejects.toThrow(m.hatsAnswerActionNotRun({ id: "action.task.pinn" }));
  await expect(
    runCommandOn("action.card.open-link", target, async () => ({ ran: true, message: "" })),
  ).rejects.toThrow(m.hatsAnswerControl({ id: "action.card.open-link" }));
  await expect(
    runCommandOn("nope.nothing", target, async () => ({ ran: false, message: "No such command" })),
  ).rejects.toThrow("No such command");
  await expect(
    runCommandOn(
      "action.task.stop",
      { cardId: null, keys: [], cardTaskId: null, element: null, at: null },
      async () => ({ ran: true, message: "" }),
    ),
  ).rejects.toThrow(m.hatsAnswerNoTask());
});

const recorded: string[] = [];
const runner = async (id: string) => {
  recorded.push(id);
  return { ran: true, message: "ok" };
};

test("Cursorless's comment, reference and scout all reach their actions through the engine", async () => {
  recorded.length = 0;
  showCard("card-1");
  mount(`<div data-stage-entry-id="card-1"><p>alpha beta gamma</p></div>`);
  const comment = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "toggleLineComment", target: hatOn("beta") })],
    runner,
  );
  expect(comment).toMatchObject({ ran: false, message: m.hatsAnswerAnnotateUnreachable() });
  const reference = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "showReferences", target: hatOn("beta") })],
    runner,
  );
  expect(reference.ran).toBe(true);
  expect(recorded).toEqual(["cards.point-at"]);
});

test("scout all opens the Tasks panel's find and puts the words in its box", async () => {
  const host = mount("<p>alpha beta gamma</p><iframe></iframe>");
  const frame = host.querySelector("iframe") as HTMLIFrameElement;
  const inserted: string[] = [];
  const stop = trackFrame({ current: frame }, {
    hatsInsert: async (words: string) => {
      inserted.push(words);
      return "done";
    },
    hatsMeasure: async () => null,
    hatsReadSeq: () => 1,
    returnFocus: () => {},
  } as never);
  onTestFinished(stop);
  const scoutAll = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "findInWorkspace", target: hatOn("beta") })],
    async (id) => {
      recorded.push(id);
      frame.focus();
      return { ran: true, message: "ok" };
    },
  );
  expect(scoutAll.ran).toBe(true);
  expect(recorded.at(-1)).toBe("panel:now/find");
  expect(inserted).toEqual(["beta"]);
});

test("a word tied to an action id runs it on the hat's own section, and a refusal reaches the answer", async () => {
  const host = mount(
    "<details open><summary>Section title</summary><p>alpha beta gamma</p></details>",
  );
  const toggled = await runCommandServerRequest(
    "cursorless.command",
    [
      command({
        name: "executeCommand",
        commandId: "action.card.toggle-details",
        target: hatOn("beta"),
      }),
    ],
    runner,
  );
  expect(toggled.ran).toBe(true);
  expect(host.querySelector("details")?.open).toBe(false);
  (host.querySelector("details") as HTMLDetailsElement).open = true;
  const refused = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "executeCommand", commandId: "action.chat.send", target: hatOn("beta") })],
    runner,
  );
  expect(refused).toMatchObject({ ran: false });
  expect(refused.message).toContain("action.chat.send needs words");
});

test("a refusal of the door is left for the status line in the words Talon is told", async () => {
  mount("<p>alpha beta gamma</p>");
  clearHatNotice();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "rename", target: hatOn("beta") })],
    runner,
  );
  const words = m.hatsAnswerNotInWindow({ what: "Rename" });
  expect(answer).toMatchObject({ ran: false, message: words });
  expect(hatNoticeWords()).toBe(words);
});

test("a refused command that never reaches the engine still shows in the status line", async () => {
  clearHatNotice();
  const answer = await runCommandServerRequest("cursorless.nope", [], runner);
  expect(answer.ran).toBe(false);
  expect(hatNoticeWords()).toBe(m.hatsAnswerUnknownCommand({ id: "cursorless.nope" }));
});
