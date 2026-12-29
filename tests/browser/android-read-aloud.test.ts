import { beforeAll, expect, test } from "vitest";
import { commands } from "vitest/browser";

/**
 * The Android app reads a card aloud as the iPhone does (INA-167's approved plan, "reads", carried to Android): the
 * script the card body starts in its frame (`CardRead.generated.js`) says it is there, answers an ask with the body's
 * lines in drawn order, and while reading is on names the line a tap landed in without stopping the tap. It talks to
 * its parent page by message, as the Android card's opaque frame can only do.
 */

let script = "";
// When the install wrote no phone files, the generator writes them first, longer than a hook's default 10 s.
beforeAll(async () => {
  script = await commands.phoneReadScript("android");
}, 180_000);

type FrameWin = Window & { eval(source: string): unknown; MouseEvent: typeof MouseEvent };

/**
 * A card frame under this page, with the script started in it, and what it says to the page in order. Messages from
 * one window to another arrive in the order they were posted, so an answer to a later ask arriving next shows that the
 * frame said nothing in between.
 */
async function mountFrame(markup: string) {
  const frame = document.createElement("iframe");
  frame.srcdoc = `<body>${markup}</body>`;
  const loaded = new Promise((done) => frame.addEventListener("load", done, { once: true }));
  document.body.replaceChildren(frame);
  await loaded;
  const win = frame.contentWindow as unknown as FrameWin;
  const heard: unknown[] = [];
  const waiting: ((said: unknown) => void)[] = [];
  addEventListener("message", (event) => {
    const read = (event.data as { cardRead?: unknown } | null)?.cardRead;
    if (event.source !== win || !read) return;
    const waiter = waiting.shift();
    if (waiter) waiter(read);
    else heard.push(read);
  });
  const said = () =>
    heard.length > 0
      ? Promise.resolve(heard.shift())
      : new Promise<unknown>((done) => waiting.push(done));
  const ask = (seq: number) => win.postMessage({ cardReadAsk: seq }, "*");
  win.eval(script);
  return { win, said, ask };
}

test("the frame says it is there and answers the page's ask with the body's lines in drawn order", async () => {
  const { win, said, ask } = await mountFrame(`<p>First.</p><fieldset><legend>Pick one</legend>
    <label><input type="radio" name="x"> Yes</label></fieldset>`);
  expect(await said()).toEqual({ hello: true });

  // An ask the frame posts to itself is not the page's, so it goes unanswered.
  win.eval(`postMessage({ cardReadAsk: 7 }, "*")`);
  ask(8);
  expect(await said()).toEqual({
    seq: 8,
    lines: [{ text: "First." }, { text: "Pick one" }, { text: "Yes" }],
  });
});

test("a tap names its line only while reading is on, never on a control, and still does what it does", async () => {
  const { win, said, ask } =
    await mountFrame(`<p id="a">First.</p><fieldset><legend id="q">Pick one</legend>
    <label id="l"><input type="radio" id="r" name="x"> Yes</label></fieldset>`);
  await said();
  ask(1);
  await said();
  const doc = win.document;

  doc.getElementById("a")?.click();
  ask(2);
  expect(await said()).toMatchObject({ seq: 2 });

  win.postMessage({ cardReading: true }, "*");
  ask(3);
  await said();
  const tap = new win.MouseEvent("click", { bubbles: true, cancelable: true });
  doc.getElementById("q")?.dispatchEvent(tap);
  expect(await said()).toEqual({ jump: 1 });
  expect(tap.defaultPrevented).toBe(false);

  doc.getElementById("a")?.click();
  expect(await said()).toEqual({ jump: 0 });

  doc.getElementById("l")?.click();
  expect((doc.getElementById("r") as HTMLInputElement).checked).toBe(true);
  ask(4);
  expect(await said()).toMatchObject({ seq: 4 });

  win.postMessage({ cardReading: false }, "*");
  ask(5);
  await said();
  doc.getElementById("a")?.click();
  ask(6);
  expect(await said()).toMatchObject({ seq: 6 });
});
