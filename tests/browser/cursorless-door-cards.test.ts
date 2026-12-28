import { DEFAULT_HATS } from "@shared/hats";
import { expect, test, vi } from "vitest";
import {
  Position,
  Range,
  RevealLineAt,
  Selection,
} from "../../src/renderer/src/cursorless/lib-common/index";
import { cardRectsNow } from "../../src/renderer/src/hats/frameActs";
import { allocateOver, editorsOver } from "../../src/renderer/src/hats/hatAllocator";
import type { HatLine } from "../../src/renderer/src/hats/hatTargets";
import { scanHatLines } from "../../src/renderer/src/hats/hatTargets";
import {
  beginCommand,
  endCommand,
  MOVED_WORDS,
  NO_CARET_WORDS,
  NOTHING_TO_FOLLOW,
  ONE_SELECTION_WORDS,
  READ_ONLY_WORDS,
  WindowEditor,
} from "../../src/renderer/src/hats/windowEditor";
import { trackFrame } from "../../src/renderer/src/plugins/frames/frameFocus";
import { installDoorPage, mount } from "./cursorlessDoorKit";

installDoorPage();

/**
 * Intent (the captain's answer on the review of FORK-57, "build Talon on card
 * words into this change"): a Talon command on a card word runs through the
 * card's own page, which reads, selects, scrolls to, follows and edits it.
 * Crown names the word itself to the page, not its line's start (the captain:
 * "I can crown jury ... that will move the screens area to ... the J token").
 */
/** The read of the card page the stand-in has last answered, which a card's measured places belong to. */
let readSeq = 7;

async function withCardPage(
  run: (editor: WindowEditor, asked: Record<string, unknown>[]) => Promise<void>,
  writable: 0 | 1 = 1,
  answer: string = "done",
) {
  readSeq = 7;
  mount(`<p>Window words here.</p>`);
  const scan = scanHatLines();
  const [windowLine] = scan.lines as [HatLine];
  const frame = document.createElement("iframe");
  document.body.append(frame);
  const asked: Record<string, unknown>[] = [];
  const stop = trackFrame({ current: frame }, {
    hatsAct: async (ask: Record<string, unknown>) => {
      asked.push(ask);
      return answer;
    },
    hatsMeasure: async () => [[[10, 20, 30, 12]]],
    hatsReadSeq: () => readSeq,
    returnFocus: () => {},
  } as never);
  const cardLine = {
    ...windowLine,
    text: "Card words",
    segments: [],
    inFrame: { frame, seq: 7, index: 3, scale: 1, writable },
  } as unknown as HatLine;
  try {
    const next = { ...cardLine, inFrame: { ...cardLine.inFrame, index: 4 } } as HatLine;
    await run(new WindowEditor([windowLine, cardLine, next], [0, 1, 2], 0), asked);
  } finally {
    stop();
    frame.remove();
    scan.release();
  }
}

test("a card page's word is selected, followed, scrolled to and edited through its page", async () => {
  await withCardPage(async (editor, asked) => {
    editor.goLive();
    await editor.setSelections([new Selection(1, 5, 1, 10)]);
    await editor.openLink(new Range(1, 0, 1, 4));
    await editor.revealRange(new Range(1, 5, 1, 10));
    await editor.revealLine(1, RevealLineAt.bottom);
    await editor.revealRangeAt(new Range(1, 5, 1, 10), RevealLineAt.top);
    await editor.edit([{ range: new Range(1, 0, 1, 5), text: "" }]);
    expect(
      asked.map(({ act, from, to, word, block, text, seq, line }) => ({
        act,
        from,
        to,
        word,
        block,
        text,
        seq,
        line,
      })),
    ).toEqual([
      {
        act: "take",
        from: 5,
        to: 10,
        word: "words",
        block: undefined,
        text: undefined,
        seq: 7,
        line: 3,
      },
      {
        act: "follow",
        from: 0,
        to: 4,
        word: "Card",
        block: undefined,
        text: undefined,
        seq: 7,
        line: 3,
      },
      {
        act: "scroll",
        from: 5,
        to: 10,
        word: "words",
        block: undefined,
        text: undefined,
        seq: 7,
        line: 3,
      },
      {
        act: "scroll",
        from: 0,
        to: 10,
        word: "Card words",
        block: "end",
        text: undefined,
        seq: 7,
        line: 3,
      },
      {
        act: "scroll",
        from: 5,
        to: 10,
        word: "words",
        block: "start",
        text: undefined,
        seq: 7,
        line: 3,
      },
      { act: "edit", from: 0, to: 5, word: "Card ", block: undefined, text: "", seq: 7, line: 3 },
    ]);
  });
});

test("a card page's refusals are in true words: moved, nothing to follow, read-only", async () => {
  await withCardPage(
    async (editor) => {
      await expect(editor.setSelections([new Selection(1, 0, 1, 4)])).rejects.toThrow(
        MOVED_WORDS(),
      );
    },
    1,
    "moved",
  );
  await withCardPage(
    async (editor) => {
      await expect(editor.openLink(new Range(1, 0, 1, 4))).rejects.toThrow(NOTHING_TO_FOLLOW());
    },
    1,
    "none",
  );
  await withCardPage(async (editor) => {
    await expect(editor.edit([{ range: new Range(1, 0, 1, 4), text: "" }])).rejects.toThrow(
      READ_ONLY_WORDS(),
    );
  }, 0);
});

/**
 * Intent (the review of FORK-57, build-now: "edits of a card's text boxes"): pre,
 * post, bring and a chuck of several words work in a card's text box, each
 * edit checked by the page against its own read, last first.
 */
test("a caret, an insertion and several chucks in a card's text box go through its page, last first", async () => {
  await withCardPage(async (editor, asked) => {
    editor.goLive();
    await editor.setSelections([new Selection(1, 5, 1, 5)]);
    await editor.edit([{ range: new Range(1, 5, 1, 5), text: "new " }]);
    await editor.edit([
      { range: new Range(1, 0, 1, 4), text: "" },
      { range: new Range(1, 5, 1, 10), text: "" },
    ]);
    expect(asked.map(({ act, from, to, word, text }) => ({ act, from, to, word, text }))).toEqual([
      { act: "caret", from: 5, to: 5, word: " w", text: undefined },
      { act: "edit", from: 5, to: 5, word: " w", text: "new " },
      { act: "edit", from: 5, to: 10, word: "words", text: "" },
      { act: "edit", from: 0, to: 4, word: "Card", text: "" },
    ]);
  });
});

test("a caret in a card's read-only words puts nothing in the page", async () => {
  await withCardPage(async (editor, asked) => {
    editor.goLive();
    await editor.setSelections([new Selection(1, 5, 1, 5)]);
    expect(asked).toEqual([]);
  }, 0);
});

/**
 * Intent (the review of FORK-57): a Talon command on a card word does not take
 * the window's focus from where the command began: a scroll takes none, and a
 * chuck gives the cursor back to the message box it was said from.
 */
test("a scroll leaves focus where it was and a card edit gives the cursor back to the box it began in", async () => {
  const box = document.createElement("textarea");
  document.body.append(box);
  try {
    await withCardPage(async (editor) => {
      editor.goLive();
      box.focus();
      box.value = "draft";
      box.setSelectionRange(2, 4);
      beginCommand();
      try {
        await editor.revealRange(new Range(1, 5, 1, 10));
        expect(document.activeElement).toBe(box);
        await editor.edit([{ range: new Range(1, 0, 1, 5), text: "" }]);
        expect(document.activeElement).toBe(box);
        expect([box.selectionStart, box.selectionEnd]).toEqual([2, 4]);
      } finally {
        endCommand();
      }
    });
  } finally {
    box.remove();
  }
});

/** Intent (docs/talon-door.md: a command that leaves one cursor per target is refused before any text changes): "change" at two card words sends the page no edit. */
test("change at two words of a card's text box is refused before the page receives an edit", async () => {
  await withCardPage(async (editor, asked) => {
    editor.goLive();
    beginCommand("clearAndSetSelection");
    try {
      await expect(
        editor.edit([
          { range: new Range(1, 0, 1, 4), text: "" },
          { range: new Range(1, 5, 1, 10), text: "" },
        ]),
      ).rejects.toThrow(ONE_SELECTION_WORDS());
      expect(asked).toEqual([]);
    } finally {
      endCommand();
    }
  });
});

/** Intent (the review of FORK-57, build-now: flash and highlight): card words are drawn where the page measured them by the frame's place now, and not once the page has read again. */
test("a card word's rectangles follow the frame and are dropped once the page reads again", async () => {
  await withCardPage(async (editor) => {
    const [frame] = document.querySelectorAll("iframe");
    const at = frame?.getBoundingClientRect() as DOMRect;
    const [held] = await editor.cardBoxesOf({
      type: "character",
      start: new Position(1, 0),
      end: new Position(1, 4),
    });
    const [rect] = cardRectsNow(held as never);
    expect([rect?.left, rect?.top, rect?.width, rect?.height]).toEqual([
      at.left + 10,
      at.top + 20,
      30,
      12,
    ]);
    (frame as HTMLElement).style.marginLeft = "50px";
    expect(cardRectsNow(held as never)[0]?.left).toBe(
      (frame as HTMLElement).getBoundingClientRect().left + 10,
    );
    readSeq = 8;
    expect(cardRectsNow(held as never)).toEqual([]);
    expect(await editor.cardBoxesOf({ type: "line", start: 0, end: 0 })).toEqual([]);
  });
});

/** Intent (the review of FORK-57): "change" on a card word removes it and the cursor lands in the card's box, with no refusal; a caret in read-only card words is refused in words. */
test("change on a card word gives the card's box focus back, and a caret in read-only words is refused", async () => {
  await withCardPage(async (editor, asked) => {
    editor.goLive();
    const [frame] = document.querySelectorAll("iframe");
    const giveBack = vi.spyOn(frame as HTMLElement, "focus");
    beginCommand();
    try {
      await editor.edit([{ range: new Range(1, 0, 1, 5), text: "" }]);
      giveBack.mockClear();
      await editor.setSelections([new Selection(1, 0, 1, 5)], { focusEditor: true });
      expect(giveBack).toHaveBeenCalled();
      expect(asked.filter(({ act }) => act === "take")).toEqual([]);
    } finally {
      endCommand();
    }
  });
  await withCardPage(async (editor) => {
    editor.goLive();
    await expect(
      editor.setSelections([new Selection(1, 5, 1, 5)], { focusEditor: true }),
    ).rejects.toThrow(NO_CARET_WORDS());
  }, 0);
});

/** Intent (the review of FORK-1411): a card page's editor holds a selection the window made up, so Cursorless's put-back after a command never acts on the page, even when the command began in the card. */
test("a put-back on a card page's editor leaves the page's caret alone", async () => {
  await withCardPage(async (editor, asked) => {
    const [frame] = document.querySelectorAll("iframe");
    const page = new WindowEditor(editor.lines.slice(1), [1, 2], 0);
    page.goLive();
    (frame as HTMLIFrameElement).focus();
    beginCommand();
    try {
      await page.setSelections(page.selections);
      expect(asked).toEqual([]);
    } finally {
      endCommand();
    }
  });
});

test("a selection over window text and a card page keeps the window's, and one over two card lines is refused", async () => {
  await withCardPage(async (editor, asked) => {
    editor.goLive();
    await editor.setSelections([new Selection(0, 0, 1, 4)]);
    expect(window.getSelection()?.toString()).toBe("Window words here.");
    expect(asked).toEqual([]);
    await expect(editor.setSelections([new Selection(1, 0, 2, 4)])).rejects.toThrow();
  });
});

/**
 * Intent (FORK-909, the captain: "I can crown jury, for example, and that will move the screens area to the
 * center of the J token"): Talon names the hats drawn when its phrase began, and the card may be read again
 * before the crown lands, so the window still moves its own list to where the page just measured the word:
 * the word's top at the list's top less its --space-6 reading margin, 32 pixels here.
 */
test("crown on a card word of a read the page has since replaced still moves the window's list", async () => {
  const root = mount(
    `<p>Window words here.</p><div id="list" style="height:200px;overflow:auto;--space-6:32px"><div style="height:400px"></div><div id="slot"></div><div style="height:900px"></div></div>`,
  );
  const scan = scanHatLines();
  const [windowLine] = scan.lines as [HatLine];
  const list = root.querySelector("#list") as HTMLElement;
  const frame = document.createElement("iframe");
  frame.style.cssText = "display:block;height:300px;border:0";
  root.querySelector("#slot")?.append(frame);
  const stop = trackFrame({ current: frame }, {
    hatsAct: async () => "done",
    // The page measures the word 20 pixels down its own view.
    hatsMeasure: async () => [[[10, 20, 30, 12]]],
    // The line below belongs to read 7, and the page has answered read 8 since.
    hatsReadSeq: () => 8,
    returnFocus: () => {},
  } as never);
  const cardLine = {
    ...windowLine,
    text: "Card words",
    segments: [],
    inFrame: { frame, seq: 7, index: 3, scale: 1, writable: 0 },
  } as unknown as HatLine;
  try {
    const editor = new WindowEditor([windowLine, cardLine], [0, 2 ** 24], 0);
    editor.goLive();
    await editor.revealRangeAt(new Range(1, 5, 1, 10), RevealLineAt.top);
    const wordTop = frame.getBoundingClientRect().top + 20;
    expect(Math.abs(wordTop - (list.getBoundingClientRect().top + 32))).toBeLessThanOrEqual(1);
  } finally {
    stop();
    scan.release();
  }
});

/** Intent (the review of FORK-57): with a card focused, the cursor hats are ranked from stays on a line of the window's own text. */
test("the reference cursor stays off a card page's line even when it is the nearest", () => {
  mount(`<p>Window words here.</p>`);
  const scan = scanHatLines();
  const [windowLine] = scan.lines as [HatLine];
  const frame = document.createElement("iframe");
  const cardLine = {
    ...windowLine,
    text: "Card words",
    segments: [],
    inFrame: { frame, seq: 7, index: 0, scale: 1, writable: 0 },
    left: windowLine.left + 400,
    top: windowLine.top + 400,
  } as unknown as HatLine;
  window.getSelection()?.removeAllRanges();
  const editors = editorsOver([cardLine, windowLine], { x: cardLine.left, y: cardLine.top });
  expect(editors.nearest).toBe(editors.page);
  const at = editors.page?.selections[0]?.active.line ?? -1;
  expect(editors.page?.lines[at]).toBe(windowLine);
  scan.release();
});

/**
 * Intent (FORK-909, the captain: "we will need to recalculate hats based on cursor position ... I like
 * greedy hat reallocation in cursorless"): hats rank from the cursor. While a card holds focus, that is
 * where its page said its cursor is, so the word there wears the gray hat; with no cursor in the page,
 * the window's own text nearest the focused control does.
 */
test("while a card holds focus, the word at its page's cursor wears the gray hat", () => {
  mount(`<p>Window words here.</p>`);
  const scan = scanHatLines();
  const [windowLine] = scan.lines as [HatLine];
  const frame = document.createElement("iframe");
  document.body.append(frame);
  // Each card line is its own text, as the page reads it, so it takes its own place in the window's document.
  const owners = [{}, {}, {}];
  const cardLine = (index: number, cursor?: number) =>
    ({
      ...windowLine,
      owner: owners[index],
      ownerBase: 0,
      ownerText: "aa",
      text: "aa",
      segments: [],
      inFrame: {
        frame,
        seq: 7,
        index,
        scale: 1,
        writable: 0,
        ...(cursor === undefined ? {} : { cursor }),
      },
    }) as unknown as HatLine;
  // A card's page is an editor of its own, so a hat's line is named by its place in `lines`, whichever editor holds it.
  const grayOn = (lines: HatLine[]) =>
    allocateOver(lines, DEFAULT_HATS, { x: windowLine.left, y: windowLine.top })
      .filter((hat) => hat.hatStyle === "default" && hat.token.text === "aa")
      .map((hat) =>
        lines.indexOf(
          (hat.token.editor as WindowEditor).lines[hat.token.range.start.line] as HatLine,
        ),
      );
  try {
    frame.focus();
    expect(document.activeElement).toBe(frame);
    expect(grayOn([windowLine, cardLine(0), cardLine(1), cardLine(2, 1)])).toEqual([3]);
    expect(grayOn([windowLine, cardLine(0), cardLine(1), cardLine(2)])).toEqual([1]);
  } finally {
    frame.remove();
    scan.release();
  }
});

/**
 * Intent (FORK-1411's review of the rebase onto the cursor ranking; docs/hats.md, "a command's own cursor stays on a
 * line of the window's own text"): a card's page is an editor of its own, yet while the card's cursor is on its prose
 * a command with no hat runs in the window's page, as before the split; on a card's block of code it runs in the block.
 */
test("a card's cursor on its prose leaves a command in the window's page, and on its code in the block", () => {
  mount(`<p>Window words here.</p>`);
  const scan = scanHatLines();
  const [windowLine] = scan.lines as [HatLine];
  const frame = document.createElement("iframe");
  document.body.append(frame);
  const block = {};
  const owners = [{}, {}];
  const cardLine = (index: number, cursor?: number, inBlock = false) =>
    ({
      ...windowLine,
      owner: owners[index],
      ownerBase: 0,
      ownerText: "aa",
      text: "aa",
      segments: [],
      ...(inBlock ? { code: { block, language: "typescript" } } : {}),
      inFrame: {
        frame,
        seq: 7,
        index,
        scale: 1,
        writable: 0,
        ...(cursor === undefined ? {} : { cursor }),
      },
    }) as unknown as HatLine;
  const at = { x: windowLine.left, y: windowLine.top };
  try {
    frame.focus();
    expect(document.activeElement).toBe(frame);
    const prose = editorsOver([windowLine, cardLine(0), cardLine(1, 1)], at);
    expect(prose.nearest).toBe(prose.page);
    const inCode = editorsOver([windowLine, cardLine(0), cardLine(1, 1, true)], at);
    expect(inCode.nearest).toBe(inCode.code?.[0]);
  } finally {
    frame.remove();
    scan.release();
  }
});

/**
 * Intent (FORK-909, as above): a card's block of code is a file of its own (docs/hats.md, "Code scopes"),
 * and its words still rank from the page's cursor beside the window's prose, so the word at the cursor in
 * the block wears the gray hat, not the block's word nearest the window's text.
 */
test("while a card holds focus, the word at its page's cursor in a block of code wears the gray hat", () => {
  mount(`<p>Window words here.</p>`);
  const scan = scanHatLines();
  const [windowLine] = scan.lines as [HatLine];
  const frame = document.createElement("iframe");
  document.body.append(frame);
  const block = {};
  const owners = [{}, {}, {}];
  const codeLine = (index: number, cursor?: number) =>
    ({
      ...windowLine,
      owner: owners[index],
      ownerBase: 0,
      ownerText: "aa",
      text: "aa",
      segments: [],
      code: { block, language: "typescript" },
      inFrame: {
        frame,
        seq: 7,
        index,
        scale: 1,
        writable: 0,
        ...(cursor === undefined ? {} : { cursor }),
      },
    }) as unknown as HatLine;
  try {
    frame.focus();
    expect(document.activeElement).toBe(frame);
    const gray = allocateOver(
      [windowLine, codeLine(0), codeLine(1), codeLine(2, 1)],
      DEFAULT_HATS,
      { x: windowLine.left, y: windowLine.top },
    )
      .filter((hat) => hat.hatStyle === "default" && hat.token.text === "aa")
      .map(
        (hat) =>
          `${hat.token.editor.id.startsWith("code") ? "code" : "page"} ${hat.token.range.start.line}`,
      );
    expect(gray).toEqual(["code 2"]);
  } finally {
    frame.remove();
    scan.release();
  }
});

/**
 * Intent (FORK-909, as above): while a text box holds focus, its hats rank from its caret, not from its
 * first line, and its words come before the window's, even when a line of the window is nearer.
 */
test("while a text box holds focus, the word at its caret wears the gray hat", () => {
  mount(`<p>aa</p><textarea rows="4" style="width:300px">aa\naa\naa</textarea>`);
  const box = document.querySelector("textarea") as HTMLTextAreaElement;
  box.focus();
  // The third line starts at character 6 of "aa\naa\naa".
  box.setSelectionRange(7, 7);
  const scan = scanHatLines();
  try {
    const paragraph = document.querySelector("p")?.getBoundingClientRect() as DOMRect;
    const gray = allocateOver(scan.lines, DEFAULT_HATS, { x: paragraph.left, y: paragraph.top })
      .filter((hat) => hat.hatStyle === "default" && hat.token.text === "aa")
      .map(
        (hat) => `${"field" in hat.token.editor ? "box" : "page"} ${hat.token.range.start.line}`,
      );
    expect(gray).toEqual(["box 2"]);
  } finally {
    scan.release();
  }
});
