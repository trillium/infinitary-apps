import { afterEach, expect, test } from "vitest";
import { pointIn, scanHatLines } from "../../src/renderer/src/hats/hatTargets";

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

/** Intent: the captain's Dec 17 answer (a): a hat's line is the unit Annotate lights, a paragraph, a bullet or a table row, across bold words and links, not each text node. */
test("a bullet with a bold word and a link is one line, and so is a table row", () => {
  mount(`<div style="font:16px monospace">
    <ul><li>Ship the <b>hat engine</b> with a <a href="#x">docs page</a> today</li></ul>
    <p>Plain paragraph</p>
    <table><tr><td>Alpha</td><td>Beta</td><td>Gamma</td></tr></table>
    <button type="button">Press go</button>
    <pre>one line
two line</pre></div>`);
  const scan = scanHatLines();
  const texts = scan.lines.map((line) => line.text);
  scan.release();
  expect(texts).toEqual([
    "Ship the hat engine with a docs page today",
    "Plain paragraph",
    "Alpha Beta Gamma",
    "Press go",
    "one line",
    "two line",
  ]);
});

test("a character of a joined line is found in the piece that holds it, so a hat after a bold word still sits on its own word", () => {
  mount(`<p style="font:16px monospace">Ship the <b>hat engine</b> with <a href="#x">docs</a></p>`);
  const scan = scanHatLines();
  const [line] = scan.lines;
  scan.release();
  const at = (word: string) => pointIn(line as never, (line?.text ?? "").indexOf(word), "start");
  expect(at("Ship")?.node.data).toBe("Ship the ");
  expect(at("engine")?.node.data).toBe("hat engine");
  expect(at("engine")?.offset).toBe(4);
  expect(at("docs")?.element.localName).toBe("a");
  expect(pointIn(line as never, (line?.text ?? "").length, "end")?.element.localName).toBe("a");
});

test("a button inside a paragraph splits it into two lines that each keep their own hat identity", () => {
  mount(
    `<div style="font:16px monospace"><p>Press <button type="button">Go</button> now</p></div>`,
  );
  const scan = scanHatLines();
  const lines = scan.lines;
  scan.release();
  const press = lines.find((line) => line.text.trim() === "Press");
  const now = lines.find((line) => line.text.trim() === "now");
  expect(press && now).toBeTruthy();
  expect(press?.owner).not.toBe(now?.owner);
});

test("a line break between two words is a space, never one glued word", () => {
  mount(`<p style="font:16px monospace">one<br>two</p>`);
  const scan = scanHatLines();
  const texts = scan.lines.map((line) => line.text);
  scan.release();
  expect(texts).toEqual(["one two"]);
});

test("words inside a closed details wear no hat, and its summary does", () => {
  mount(
    `<details style="font:16px monospace"><summary>Summary</summary><p>hidden words</p></details>`,
  );
  const scan = scanHatLines();
  const texts = scan.lines.map((line) => line.text);
  scan.release();
  expect(texts).toEqual(["Summary"]);
});

test("bare words inside a closed details wear no hat", () => {
  mount(`<details style="font:16px monospace"><summary>Summary</summary>plain words</details>`);
  const scan = scanHatLines();
  const texts = scan.lines.map((line) => line.text);
  scan.release();
  expect(texts).toEqual(["Summary"]);
});

test("a link scrolled out of a showing paragraph leaves the words after it where they were", () => {
  mount(
    `<div id="box" style="font:16px/20px monospace;width:200px;height:40px;overflow:auto"><p style="margin:0;width:200px"><a href="#x">first link text here</a> and then the rest of the paragraph</p></div>`,
  );
  const first = scanHatLines();
  const whole = first.lines.map((line) => line.text);
  first.release();
  (document.getElementById("box") as HTMLElement).scrollTop = 20;
  const next = scanHatLines();
  const after = next.lines.map((line) => line.text);
  next.release();
  expect(after).toEqual(whole);
  expect(whole.join(" ")).toContain("first link text here and then");
});
