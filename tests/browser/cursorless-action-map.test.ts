import { afterEach, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { Position, Range } from "../../src/renderer/src/cursorless/lib-common/index";
import {
  ANNOTATE_UNREACHABLE,
  NO_LABEL,
  setActionRunner,
} from "../../src/renderer/src/hats/hatActionMap";
import type { HatLine } from "../../src/renderer/src/hats/hatTargets";
import { scanHatLines } from "../../src/renderer/src/hats/hatTargets";
import { WindowEditor } from "../../src/renderer/src/hats/windowEditor";
import { ACTION_WORDS, runCommandOn } from "../../src/renderer/src/hats/uiActionRun";
import { trackFrame } from "../../src/renderer/src/plugins/frames/frameFocus";
import { runCommandServerRequest } from "../../src/renderer/src/commandServer/runRequest";
import { clearHatNotice, hatNoticeWords } from "../../src/renderer/src/hats/hatsState";
import { command, hatOn, installDoorPage, mount } from "./cursorlessDoorKit";

installDoorPage();

/**
 * Intent (the captain's Dec 17 words on FORK-25): Cursorless's comment is
 * Annotate on the target with the caret in the note box and says so where it
 * cannot reach; every command id runs on the card or task under the hat; the
 * actions of the plan's part 4 run Infinitary actions.
 */
const ran: string[] = [];
beforeEach(() => {
  ran.length = 0;
  setActionRunner(async (id) => {
    ran.push(id);
    return { ran: true, message: "ok" };
  });
});
afterEach(() => setActionRunner(null));

async function withCard(
  cardId: string,
  run: (editor: WindowEditor, asked: string[]) => Promise<void>,
) {
  const host = mount(
    `<div data-stage-entry-id="${cardId}"><div data-card-body=""><iframe></iframe></div>${
      cardId === "card-1" ? `<button data-card-point-at="card-1">Point at</button>` : ""
    }</div><p>Window words</p>`,
  );
  const scan = scanHatLines();
  const [windowLine] = scan.lines as [HatLine];
  const frame = host.querySelector("iframe") as HTMLIFrameElement;
  const asked: string[] = [];
  const stop = trackFrame({ current: frame }, {
    hatsAct: async (ask: { act: string }) => {
      asked.push(ask.act);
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
    },
  } as never);
  const cardLine = {
    ...windowLine,
    text: "Card words here",
    segments: [],
    inFrame: { frame, seq: 7, index: 0, scale: 1, writable: 0 },
  } as unknown as HatLine;
  try {
    await run(new WindowEditor([windowLine, cardLine], [0, 2 ** 24], 0), asked);
  } finally {
    stop();
    scan.release();
  }
}

test("comment on a card's word opens Annotate with the caret in the note box", async () => {
  await withCard("card-1", async (editor, asked) => {
    editor.goLive();
    await editor.toggleLineComment([new Range(new Position(1, 5), new Position(1, 10))]);
    expect(asked).toEqual(["take", "annotate"]);
    expect(document.activeElement).toBe(document.querySelector(".inf-annotation-popover textarea"));
  });
});

test("comment on the whole card starts Point at to pick its part", async () => {
  await withCard("card-1", async (editor) => {
    editor.goLive();
    await editor.toggleLineComment([new Range(new Position(1, 0), new Position(2, 4))]);
    expect(ran).toEqual(["cards.point-at"]);
  });
});

test("comment where Annotate cannot reach is refused in words, and no box opens", async () => {
  await withCard("card-1", async (editor, asked) => {
    editor.goLive();
    // A word of the window itself, such as a task row or the conversation.
    await expect(
      editor.toggleLineComment([new Range(new Position(0, 0), new Position(0, 6))]),
    ).rejects.toThrow(ANNOTATE_UNREACHABLE);
    expect(asked).toEqual([]);
  });
  await withCard("card-2", async (editor, asked) => {
    editor.goLive();
    await expect(
      editor.toggleLineComment([new Range(new Position(1, 5), new Position(1, 10))]),
    ).rejects.toThrow(ANNOTATE_UNREACHABLE);
    expect(asked).toEqual(["take"]);
  });
});

test("fold closes the section a word sits in and unfold opens it", async () => {
  const host = mount(`<details open><summary>Section</summary><p>Inside words</p></details>`);
  const scan = scanHatLines();
  const editor = new WindowEditor(scan.lines as HatLine[], [0, 2 ** 24, 2 * 2 ** 24], 0);
  const words = host.querySelector("p")?.firstChild as Text;
  window.getSelection()?.setBaseAndExtent(words, 0, words, 6);
  await editor.fold();
  expect(host.querySelector("details")?.open).toBe(false);
  await editor.unfold();
  expect(host.querySelector("details")?.open).toBe(true);
  scan.release();
});

test("the part 4 actions run their Infinitary actions on the target", async () => {
  mount(`<p>Window words</p>`);
  const scan = scanHatLines();
  const editor = new WindowEditor(scan.lines as HatLine[], [0], 0);
  await editor.showReferences();
  await editor.revealDefinition();
  await editor.revealTypeDefinition();
  await editor.showDebugHover();
  await editor.quickFix();
  expect(ran).toEqual([
    "cards.point-at",
    "cards.show-info",
    "project-focus.open",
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
  await editor.showHover();
  const plain = host.querySelector("p")?.firstChild as Text;
  window.getSelection()?.setBaseAndExtent(plain, 0, plain, 5);
  await expect(editor.showHover()).rejects.toThrow(NO_LABEL);
  scan.release();
});

test("a command id runs on the task under the hat, and an id that needs input is refused", async () => {
  const run = vi.fn(async () => ({ ok: true as const }));
  const bridge = window.infinitary;
  Object.assign(window, { infinitary: { ...bridge, task: { run, pin: run } } });
  onTestFinished(() => {
      Object.assign(window, { infinitary: bridge });
    });
  const target = { cardId: null, taskKey: "SCR-1", taskId: "task-1" };
  await runCommandOn("action.task.drop", target, async () => ({ ran: true, message: "" }));
  expect(run).toHaveBeenCalledWith("task-1", "drop-task");
  await expect(
    runCommandOn("action.card.send-reply", target, async () => ({ ran: true, message: "" })),
  ).rejects.toThrow(ACTION_WORDS.needsInput("action.card.send-reply"));
  await expect(
    runCommandOn("cards.nope", target, async () => ({ ran: false, message: "No such command" })),
  ).rejects.toThrow("No such command");
  await expect(
    runCommandOn("action.task.drop", { cardId: null, taskKey: null, taskId: null }, async () => ({
      ran: true,
      message: "",
    })),
  ).rejects.toThrow(ACTION_WORDS.noTask);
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
  expect(comment).toMatchObject({ ran: false, message: ANNOTATE_UNREACHABLE });
  const reference = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "showReferences", target: hatOn("beta") })],
    runner,
  );
  expect(reference.ran).toBe(true);
  const scoutAll = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "findInWorkspace", target: hatOn("beta") })],
    runner,
  );
  expect(scoutAll.ran).toBe(true);
  expect(recorded).toEqual(["cards.point-at", "panel:now/find"]);
});

test("a word tied to an action id runs it on the hat's card, and a refusal reaches the answer", async () => {
  recorded.length = 0;
  mount("<p>alpha beta gamma</p>");
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [
      command({
        name: "executeCommand",
        commandId: "action.chat.send",
        target: hatOn("beta"),
      }),
    ],
    runner,
  );
  expect(answer).toMatchObject({ ran: false });
  expect(answer.message).toContain("action.chat.send needs words");
  expect(recorded).toEqual([]);
});

test("a refusal of the door is left for the status line in the words Talon is told", async () => {
  mount("<p>alpha beta gamma</p>");
  clearHatNotice();
  const answer = await runCommandServerRequest(
    "cursorless.command",
    [command({ name: "rename", target: hatOn("beta") })],
    runner,
  );
  expect(answer).toMatchObject({
    ran: false,
    message: "Rename has no meaning on Infinitary's window",
  });
  expect(hatNoticeWords()).toBe("Rename has no meaning on Infinitary's window");
  clearHatNotice();
});
