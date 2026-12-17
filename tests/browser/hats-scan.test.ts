import { afterEach, expect, test } from "vitest";
import { scanHatLines } from "../../src/renderer/src/hats/hatTargets";

/**
 * Intent: FORK-25's plan says hats go "only on what is on screen": words cut
 * by an ellipsis or scrolled past an inner pane's edge, and message words
 * under another layer, wear none; and re-hatting has to stay smooth on a busy
 * stage. The page here is a real Chromium layout.
 */

const mounted: HTMLElement[] = [];

function mount(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  document.body.append(root);
  mounted.push(root);
  return root;
}

afterEach(() => {
  for (const root of mounted.splice(0)) root.remove();
});

function wordsOf(lines: { text: string; shown: { from: number; to: number } | null }[]): string[] {
  return lines.map((line) => line.text.slice(line.shown?.from ?? 0, line.shown?.to ?? 0));
}

test("a line cut by an ellipsis keeps only the part that shows", () => {
  mount(
    `<div style="font:16px monospace;width:80px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">alpha beta gamma delta epsilon</div>`,
  );
  const scan = scanHatLines();
  const [line] = scan.lines.filter((l) => l.text.startsWith("alpha"));
  scan.release();
  expect(line?.shown?.to).toBeLessThan(10);
});

test("words past an inner scroller's edge wear no hat, and a paragraph whose first line is under the edge keeps the lines that show", () => {
  const rows = Array.from(
    { length: 30 },
    (_, n) => `<p style="margin:0;height:20px">row${n} word${n}</p>`,
  );
  const root = mount(
    `<div id="pane" style="font:16px monospace;width:300px;height:60px;overflow:auto">${rows.join("")}<p style="margin:0;width:60px;word-break:break-all">firstline secondline thirdline</p></div>`,
  );
  const pane = root.querySelector<HTMLElement>("#pane") as HTMLElement;
  const scan = scanHatLines();
  const seen = wordsOf(scan.lines.filter((l) => l.text.startsWith("row")));
  scan.release();
  expect(seen).toEqual(["row0 word0", "row1 word1", "row2 word2"]);
  pane.scrollTop = pane.scrollHeight;
  const scrolled = scanHatLines();
  const tail = scrolled.lines.find((l) => l.text.startsWith("firstline"));
  scrolled.release();
  expect(tail?.shown?.from).toBeGreaterThan(0);
});

test("message words behind another layer wear no hat", () => {
  const root = mount(
    `<textarea id="box" style="font:16px monospace;width:240px;height:60px">alpha beta</textarea>`,
  );
  const open = scanHatLines();
  expect(open.lines.map((l) => l.text)).toEqual(["alpha beta"]);
  open.release();
  const cover = document.createElement("div");
  cover.style.cssText = "position:fixed;inset:0;background:#000;z-index:9";
  root.append(cover);
  const covered = scanHatLines();
  covered.release();
  expect(covered.lines.filter((l) => l.field)).toEqual([]);
});

/** Intent: re-hatting stays smooth on a busy stage (FORK-25 plan): the work counts, never the clock, so a long thread costs what shows. */
test("a window of thousands of lines measures only the lines that show", () => {
  const rows = Array.from(
    { length: 6000 },
    (_, n) => `<p style="margin:0;height:20px">line${n} river${n} stone${n}</p>`,
  );
  mount(`<div style="font:14px monospace">${rows.join("")}</div>`);
  let measured = 0;
  const count = (original: () => DOMRect) =>
    function counted(this: unknown) {
      measured += 1;
      return original.call(this);
    };
  const range = Range.prototype.getBoundingClientRect;
  Range.prototype.getBoundingClientRect = count(range);
  let kept = 0;
  try {
    const scan = scanHatLines();
    kept = scan.lines.length;
    scan.release();
  } finally {
    Range.prototype.getBoundingClientRect = range;
  }
  expect(kept).toBeGreaterThan(0);
  expect(kept).toBeLessThan(80);
  // Text beyond the window is skipped by one box per element, so only text in view is measured by range.
  expect(measured).toBeLessThan(kept * 8 + 100);
});
