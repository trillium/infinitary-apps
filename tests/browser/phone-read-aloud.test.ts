import { beforeAll, expect, test } from "vitest";
import { commands } from "vitest/browser";
import { cardBodyMarkup, cardStylesheet } from "../../src/renderer/src/cards/prototypeSrcdoc";
import { type ReadLine, type ReadMap, readBody, shownWords } from "../../src/shared/readAloud";
import fixture from "./fixtures/plan-card-body.html?raw";

/**
 * INA-167's approved plan, "reads": the phone reads a card's drawn body in drawn order, a figure's label then the
 * sentence beside it, a question's legend then its options with the recommended ones marked, a table row by row, and a
 * folded section by its name only. The body here is a real plan card (the one that asked for this feature), and the
 * script is the bundle the phone injects (`CardRead.generated.js`). The captain's ask, "The read aloud should highlight
 * the section being read, sentence per sentence", is the light's tests: what is lit for a stretch of a line.
 */

let script = "";
// When the install wrote no phone files, the generator writes them first, longer than a hook's default 10 s.
beforeAll(async () => {
  script = await commands.phoneReadScript("ios");
}, 180_000);

/** A body as the card frame draws it: through `cardBodyMarkup`, under the frame's own stylesheet. */
function read(body: string): ReadMap {
  const style = document.createElement("style");
  style.textContent = cardStylesheet();
  const box = document.createElement("div");
  box.innerHTML = cardBodyMarkup(body).html;
  document.head.replaceChildren(style);
  document.body.replaceChildren(box);
  return readBody(box);
}
const lines = (body: string): ReadLine[] => read(body).lines;
const texts = (read: ReadLine[]) => read.map((line) => line.text);

test("a real plan card reads in drawn order, figure label before the next sentence", () => {
  const read = texts(lines(fixture));
  expect(read.slice(0, 6)).toEqual([
    "I plan a speaker button on each iPhone and iPad card that reads the card aloud in the phone's own voice.",
    "People will notice it: this is an app change that every Infinitary phone user gets.",
    "Nothing speaks a card today: the phone and the Mac only play sound clips an author attached, and voice only goes in.",
    "What exists today and what the plan uses: zero places speak a card; six existing pieces, four reused and two left alone",
    "It reads the card top to bottom as drawn, then the choices, and skips the machinery around it.",
    "Reading order: a sample card with six numbered parts beside the words you would hear for each",
  ]);
});

test("a drawing's own labels are never read", () => {
  expect(texts(lines(fixture)).join("\n")).not.toContain("a drawing label that is not read");
});

test("a question reads its legend then each option, the recommended ones marked, and its table row by row", () => {
  const read = lines(fixture);
  const at = texts(read).indexOf("Where should reading aloud ship?");
  expect(read.slice(at, at + 7)).toEqual([
    { text: "Where should reading aloud ship?" },
    { text: "iPhone and iPad only, recorded as an approved exception", recommended: true },
    { text: "iPhone, iPad and the Mac, the Mac as a second part" },
    { text: "Something else" },
    { text: "Ship fast, Same everywhere" },
    { text: "Phone only, one app to build and check, the Mac stays silent" },
    { text: "Phone and Mac, two apps, two parts, reads aloud on every device" },
  ]);
  expect(read.filter((line) => line.recommended).length).toBe(7);
  // The fold the card draws under a tradeoff chart is its table's only words: read, and its name left out.
  expect(texts(read)).not.toContain("The tradeoff as a table");
});

test("a select's options are read whether the select sits bare in a fieldset, beside a label for it, or inside a label", () => {
  const read = lines(`
    <fieldset><legend>Which voice?</legend>
      <select name="voice"><option value="">Choose</option><option value="a">Phone voice</option><option value="b" data-inf-recommended>Seam voice</option></select>
    </fieldset>
    <label for="speed">Speed</label>
    <select id="speed" name="speed"><option value="1">Normal</option><option value="2">Fast</option></select>
    <label>Language <select name="lang"><option value="en">English</option></select></label>`);
  expect(read).toEqual([
    { text: "Which voice?" },
    { text: "Phone voice" },
    { text: "Seam voice", recommended: true },
    { text: "Speed" },
    { text: "Normal" },
    { text: "Fast" },
    { text: "Language" },
    { text: "English" },
  ]);
});

test("a select in a paragraph is read, and one that is hidden or inside something hidden is not", () => {
  const read = lines(`
    <p>Pick one <select name="a"><option value="1">Alpha</option></select></p>
    <label>Hidden own <select name="b" hidden><option value="1">Bravo</option></select></label>
    <label>Hidden parent <span aria-hidden="true"><select name="c"><option value="1">Charlie</option></select></span></label>
    <fieldset><legend>Q</legend><div hidden><select name="d"><option value="1">Delta</option></select></div></fieldset>`);
  expect(texts(read)).toEqual(["Pick one", "Alpha", "Hidden own", "Hidden parent", "Q"]);
});

test("a folded section is named only, its words left unread", () => {
  const read = lines(fixture);
  expect(texts(read)).toEqual(
    expect.arrayContaining([
      "How this fits",
      "Builder's spec (phone part)",
      "What I read: files and evidence",
      "Considered and not recommended",
    ]),
  );
  expect(texts(read).join("\n")).not.toContain("SCR-258");
});

test("an open section reads through, and hidden and empty parts read nothing", () => {
  const read = texts(
    lines(`
    <details open><summary>Open</summary><p>Inside.</p></details>
    <p hidden>Hidden.</p><p aria-hidden="true">Also hidden.</p><p style="display:none">None.</p><p>   </p>
    <figure aria-label="A picture"><img alt="A cat on a mat" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></figure>
    <ul><li>One</li><li>Two with <b>bold</b></li></ul>`),
  );
  expect(read).toEqual(["Open", "Inside.", "A picture", "A cat on a mat", "One", "Two with bold"]);
});

type FrameWin = Omit<Window, "webkit"> & {
  webkit?: unknown;
  MouseEvent: typeof MouseEvent;
  eval(source: string): unknown;
  CSS: typeof CSS;
  infRead: {
    lines(): ReadLine[];
    reading(on: boolean): void;
    light(line: number, from: number, to: number): { top: number; height: number } | null;
    unlight(): void;
  };
};

function mountFrame(markup: string): { frame: HTMLIFrameElement; said: unknown[] } {
  const frame = document.createElement("iframe");
  frame.srcdoc = `<body>${markup}</body>`;
  document.body.replaceChildren(frame);
  const said: unknown[] = [];
  const win = frame.contentWindow as unknown as FrameWin;
  win.webkit = {
    messageHandlers: { cardRead: { postMessage: (message: unknown) => said.push(message) } },
  };
  return { frame, said };
}

test("the injected script names the tapped line only while reading, and never stops the tap", async () => {
  const { frame, said } = mountFrame(`<p id="a">First.</p><fieldset><legend id="q">Pick one</legend>
    <label id="l"><input type="radio" id="r" name="x"> Yes</label></fieldset>`);
  await new Promise((done) => frame.addEventListener("load", done, { once: true }));
  const win = frame.contentWindow as unknown as FrameWin;
  win.webkit = {
    messageHandlers: { cardRead: { postMessage: (message: unknown) => said.push(message) } },
  };
  win.eval(script);
  expect(said).toEqual([{ hello: true }]);
  expect(texts(win.infRead.lines())).toEqual(["First.", "Pick one", "Yes"]);

  const doc = win.document;
  doc.getElementById("a")?.click();
  expect(said.length).toBe(1);

  win.infRead.reading(true);
  const tap = new win.MouseEvent("click", { bubbles: true, cancelable: true });
  doc.getElementById("q")?.dispatchEvent(tap);
  expect(said.at(-1)).toEqual({ jump: 1 });
  expect(tap.defaultPrevented).toBe(false);

  doc.getElementById("a")?.click();
  expect(said.at(-1)).toEqual({ jump: 0 });

  const before = said.length;
  doc.getElementById("l")?.click();
  expect(said.length).toBe(before);
});

/** The card's page with the phone's script in it, as a body frame draws one. */
async function drawn(body: string): Promise<FrameWin> {
  const { frame } = mountFrame(`<style>${cardStylesheet()}</style>${cardBodyMarkup(body).html}`);
  await new Promise((done) => frame.addEventListener("load", done, { once: true }));
  const win = frame.contentWindow as unknown as FrameWin;
  win.webkit = { messageHandlers: { cardRead: { postMessage: () => undefined } } };
  win.eval(script);
  return win;
}

/** The words lit in the page, and the elements lit whole. */
function lit(win: FrameWin): { words: string; whole: string[] } {
  const ranges = Array.from(win.CSS.highlights.get("inf-read") ?? []) as Range[];
  return {
    words: ranges.map(String).join(""),
    whole: Array.from(win.document.querySelectorAll("[data-inf-read-lit]")).map(
      (each) => each.localName,
    ),
  };
}

test("only the sentence being said is lit, through bold and links, as a mark is, and it goes out when reading ends", async () => {
  const win = await drawn(
    `<p>The <b>footer</b> moved.
      Nothing <a href="#x">else</a> did.</p><p id="next">Merge it?</p><p><mark>Noted</mark></p>`,
  );
  expect(texts(win.infRead.lines()).slice(0, 2)).toEqual([
    "The footer moved. Nothing else did.",
    "Merge it?",
  ]);
  const root = win.document.documentElement;
  const tint = () => win.getComputedStyle(root, "::highlight(inf-read)").backgroundColor;

  win.infRead.light(0, 18, 35);
  expect(lit(win)).toEqual({ words: "Nothing else did.", whole: [] });
  expect(tint()).toBe(
    win.getComputedStyle(win.document.querySelector("mark") as Element).backgroundColor,
  );

  const place = win.infRead.light(1, 0, 9);
  expect(lit(win)).toEqual({ words: "Merge it?", whole: [] });
  const next = win.document.getElementById("next")?.getBoundingClientRect() as DOMRect;
  expect(place?.top).toBeGreaterThanOrEqual(next.top);
  expect((place?.top ?? 0) + (place?.height ?? 0)).toBeLessThanOrEqual(next.bottom);

  win.infRead.unlight();
  expect(lit(win)).toEqual({ words: "", whole: [] });
});

test("a picture and a closed select, whose words show nowhere as text, are lit whole", async () => {
  const win = await drawn(
    `<p>Before.</p><img alt="The footer, now below the last card" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="40">
     <label for="v">Voice</label> <select id="v" name="v"><option value="a">Phone voice</option></select>`,
  );
  const said = texts(win.infRead.lines());
  win.infRead.light(said.indexOf("The footer, now below the last card"), 0, 35);
  expect(lit(win)).toEqual({ words: "", whole: ["img"] });
  win.infRead.light(said.indexOf("Phone voice"), 0, 11);
  expect(lit(win)).toEqual({ words: "", whole: ["select"] });
  win.infRead.light(0, 0, 7);
  expect(lit(win)).toEqual({ words: "Before.", whole: [] });
});

test("a section folded since the reading began is lit by its name", async () => {
  const win = await drawn(`<details open><summary>How it fits</summary><p>Inside.</p></details>`);
  const at = texts(win.infRead.lines()).indexOf("Inside.");
  win.infRead.light(at, 0, 7);
  expect(lit(win).words).toBe("Inside.");
  win.document.querySelector("details")?.removeAttribute("open");
  win.infRead.light(at, 0, 7);
  expect(lit(win)).toEqual({ words: "", whole: ["summary"] });
});

test("a charted option and its row of the folded table are lit at the option's mark on the chart", () => {
  const { lines: said, spots } = read(fixture);
  const shown = (text: string) => {
    const at = texts(said).indexOf(text);
    return shownWords(spots[at] ?? [], 0, text.length).map((part) =>
      part instanceof Element ? part.getAttribute("data-inf-tradeoff-pick") : String(part),
    );
  };
  const option = shown("iPhone and iPad only, recorded as an approved exception");
  expect(option).toEqual(["phone"]);
  expect(shown("Phone only, one app to build and check, the Mac stays silent")).toEqual(option);
  // The legend above them stands as text.
  expect(shown("Where should reading aloud ship?")).toEqual(["Where should reading aloud ship?"]);
});
