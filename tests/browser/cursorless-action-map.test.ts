import * as m from "@shared/i18n/messages.generated";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { useShellStore } from "../../src/renderer/src/app/store";
import { useAnnotationBridge } from "../../src/renderer/src/cards/annotationBridge";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { Position, Range } from "../../src/renderer/src/cursorless/lib-common/index";
import { setActionRunner } from "../../src/renderer/src/hats/hatActionMap";
import { clearHatNotice, hatNoticeWords } from "../../src/renderer/src/hats/hatsState";
import { hatTarget } from "../../src/renderer/src/hats/hatTarget";
import type { HatLine } from "../../src/renderer/src/hats/hatTargets";
import { scanHatLines } from "../../src/renderer/src/hats/hatTargets";
import { runCommandOn } from "../../src/renderer/src/hats/uiActionRun";
import { WindowEditor } from "../../src/renderer/src/hats/windowEditor";
import { trackFrame } from "../../src/renderer/src/plugins/frames/frameFocus";
import { command, hatOn, installDoorPage, mount } from "./cursorlessDoorKit";

/** Binds a card's body to Annotate as the card's stage does, which is what makes the card offer Point at. */
function Bound({ cardId }: { cardId: string }) {
  useAnnotationBridge(cardId, "Card words here", { current: null }, { current: null });
  return null;
}

installDoorPage();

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
  line: number;
  from: number;
  to: number;
  endLine?: number;
  endTo?: number;
};

async function withCard(
  cardId: string,
  run: (editor: WindowEditor, asked: (Ask | "annotate")[], host: HTMLElement) => Promise<void>,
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
      return "done";
    },
    hatsMeasure: async () => null,
    hatsReadSeq: () => 7,
    returnFocus: () => {},
    hatsSend: () => () => {
      asked.push("annotate");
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
      segments: [],
      inFrame: { frame, seq: 7, index, scale: 1, writable: 0 },
    }) as unknown as HatLine;
  try {
    await run(
      new WindowEditor(
        [windowLine, cardLine(0, "Card words here"), cardLine(1, "Second line")],
        [0, 2 ** 24, 2 * 2 ** 24],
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
      { act: "take", line: 0, from: 5, to: 15, endLine: 1, endTo: 4 },
      "annotate",
    ]);
    expect(document.activeElement).toBe(document.querySelector(".inf-annotation-popover textarea"));
  });
});

test("comment on the whole card selects every line of its page, then opens Annotate", async () => {
  await withCard("card-1", async (editor, asked) => {
    editor.goLive();
    await editor.toggleLineComment([new Range(new Position(1, 0), new Position(2, 11))]);
    expect(asked).toMatchObject([
      { act: "take", line: 0, from: 0, to: 15, endLine: 1, endTo: 11 },
      "annotate",
    ]);
  });
});

test("comment on the current selection annotates what the card's page already selected", async () => {
  await withCard("card-1", async (editor, asked, host) => {
    editor.goLive();
    (host.querySelector("iframe") as HTMLIFrameElement).focus();
    await editor.toggleLineComment([]);
    expect(asked).toEqual(["annotate"]);
    expect(document.activeElement).toBe(document.querySelector(".inf-annotation-popover textarea"));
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

test("the part 4 actions run their Infinitary actions on the target", async () => {
  mount(`<p>Window words</p>`);
  const scan = scanHatLines();
  const editor = new WindowEditor(scan.lines as HatLine[], [0], 0);
  await editor.showReferences();
  await editor.revealDefinition();
  await editor.showDebugHover();
  await editor.quickFix();
  expect(ran).toEqual([
    "cards.point-at",
    "cards.show-info",
    "cards.show-crewmate",
    "focus.card-actions",
  ]);
  scan.release();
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

test("a hat on a card that is not shown names that card, and one in a panel names the task its line holds", () => {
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
    taskKey: "SCR-12",
  });
  expect(
    hatTarget({ element: two ?? null, line: "SCR-3 and SCR-4", selected: "" }).taskKey,
  ).toBeNull();
  expect(
    hatTarget({ element: two ?? null, line: "SCR-3 and SCR-4", selected: "SCR-4" }).taskKey,
  ).toBe("SCR-4");
});

test("a command id runs on the task under the hat, and an id that needs input is refused", async () => {
  const run = vi.fn(async () => ({ ok: true as const }));
  const bridge = window.infinitary;
  Object.assign(window, { infinitary: { ...bridge, task: { run, pin: run } } });
  onTestFinished(() => {
    Object.assign(window, { infinitary: bridge });
  });
  const target = { cardId: null, taskKey: "SCR-1", taskId: "task-1", element: null };
  await runCommandOn("action.task.stop", target, async () => ({ ran: true, message: "" }));
  expect(run).toHaveBeenCalledWith("task-1", "stop-task");
  await expect(
    runCommandOn("action.card.send-reply", target, async () => ({ ran: true, message: "" })),
  ).rejects.toThrow(m.hatsAnswerNeedsInput({ id: "action.card.send-reply" }));
  await expect(
    runCommandOn("action.card.open-link", target, async () => ({ ran: true, message: "" })),
  ).rejects.toThrow(m.hatsAnswerControl({ id: "action.card.open-link" }));
  await expect(
    runCommandOn("cards.nope", target, async () => ({ ran: false, message: "No such command" })),
  ).rejects.toThrow("No such command");
  await expect(
    runCommandOn(
      "action.task.stop",
      { cardId: null, taskKey: null, taskId: null, element: null },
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
  mount("<p>alpha beta gamma</p>");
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
  const words = m.hatsAnswerNotInWindow({ what: m.hatsWhatRename() });
  expect(answer).toMatchObject({ ran: false, message: words });
  expect(hatNoticeWords()).toBe(words);
});

test("a refused command that never reaches the engine still shows in the status line", async () => {
  clearHatNotice();
  const answer = await runCommandServerRequest("cursorless.nope", [], runner);
  expect(answer.ran).toBe(false);
  expect(hatNoticeWords()).toBe(m.hatsAnswerUnknownCommand({ id: "cursorless.nope" }));
});
