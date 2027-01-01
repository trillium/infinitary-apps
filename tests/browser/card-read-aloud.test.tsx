import type { CardAction } from "@shared/cards";
import type { InvokeResponse } from "@shared/ipc";
import { beforeAll, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { cardBodyMarkup, cardStylesheet } from "../../src/renderer/src/cards/prototypeSrcdoc";
import { readBody } from "../../src/shared/readAloud";
import { type Answers, type FakeBridge, fakeBridge } from "./bridge";
import { command } from "./cardVisual";
import planBody from "./fixtures/plan-card-body.html?raw";
import { seededHome, subscribed } from "./freshHome";
import { answerStack, bodyDrawn, SHOWN_ENTRY, showCard, stageAtRest } from "./stack";
import { openSize, openWindow } from "./window";

/**
 * Reading a card aloud on the Mac (docs/card-authoring.md, "Reading a card aloud"), from INA-167's approved plan and
 * its Mac part: the speaker in the card's head reads the title, the body in drawn order and the choices naming the
 * default, in the Mac's own voice and the card's language; the strip pauses, stops, steps a line and changes the
 * speed; a click on a body line jumps there ("It should allow jumping around via a tap"); it stops at the card's end,
 * and when the card is answered, leaves the front, is revised, its clip plays or Read cards aloud is turned off; ⌥⌘R
 * starts and stops it. The speech engine is stood in at the Web Speech API, the boundary the app speaks through.
 */

const ACTIONS: CardAction[] = [
  { id: "later", label: "Save for later", variant: "secondary" },
  { id: "go", label: "Approve", variant: "primary", default: true },
];

const CLIP = "app-frame://media/narration-0123456789abcdef0123456789abcdef.m4a";

const READ = {
  id: "card-weekly-report",
  title: "The weekly report is ready to send",
  body: `<p>I drafted the weekly report and it is ready to send.</p>
<p>It goes to the <a href="https://example.com/team">team page</a> on Friday morning.</p>
<figure data-inf-sound="${CLIP}" data-inf-sound-duration="2000"><figcaption>Narration: the report in two minutes</figcaption></figure>
<fieldset><legend>Where should it go?</legend>
<label><input type="radio" name="where" value="page" data-inf-recommended> The team page</label>
<label><input type="radio" name="where" value="mail"> An email to the team</label>
</fieldset>`,
  actions: ACTIONS,
};

const OTHER = {
  id: "card-build",
  title: "Tuesday's build passed",
  body: "<p>Every check passed on Tuesday's build.</p>",
  actions: [{ id: "ok", label: "Got it", variant: "primary", default: true }] as CardAction[],
};

/** INA-167's own plan card, the body the phone's reading test reads. */
const PLAN = {
  id: "card-plan",
  title: "Read a card aloud on iPhone and iPad",
  body: planBody,
  actions: ACTIONS,
};

/**
 * What the Mac says for READ, in order: the title, the body as drawn, then the choices as the footer draws them,
 * the app's own Decline beside the card's two.
 */
const LINES = [
  "The weekly report is ready to send",
  "I drafted the weekly report and it is ready to send.",
  "It goes to the team page on Friday morning.",
  "Narration: the report in two minutes",
  "Where should it go?",
  "The team page, recommended",
  "An email to the team",
  "Choices",
  "Decline",
  "Save for later",
  "Approve, the default",
];

type Said = { text: string; lang: string; rate: number; utterance: SpeechSynthesisUtterance };

/** The Web Speech API's engine as the reader reaches it: it records each line and ends one only when the test says. */
function standInSpeech() {
  const engine = { said: [] as Said[], cancels: 0, voicesAsked: 0 };
  const synthesis = {
    speak(utterance: SpeechSynthesisUtterance) {
      engine.said.push({
        text: utterance.text,
        lang: utterance.lang,
        rate: utterance.rate,
        utterance,
      });
    },
    cancel() {
      engine.cancels += 1;
    },
    getVoices() {
      engine.voicesAsked += 1;
      return [];
    },
    pause() {},
    resume() {},
  };
  Object.defineProperty(window, "speechSynthesis", { value: synthesis, configurable: true });
  return {
    engine,
    texts: () => engine.said.map((line) => line.text),
    last: () => engine.said.at(-1),
    /** The line now spoken ends whole, as the engine says when it has spoken it. */
    finish: () => engine.said.at(-1)?.utterance.dispatchEvent(new Event("end")),
  };
}

const region = (title: string) => page.getByRole("region", { name: title, exact: true });
/** The speaker in the shown card's head: its label is Read aloud, or Stop reading while that card reads. */
const speaker = () =>
  document.querySelector<HTMLButtonElement>(`${SHOWN_ENTRY} [data-card-read-aloud]`);
const speakerSays = () => speaker()?.getAttribute("aria-label") ?? null;
const strip = () => document.querySelector<HTMLElement>(`${SHOWN_ENTRY} [data-card-reading]`);
const stripLines = () => strip()?.querySelector("[data-reading-lines]")?.textContent ?? null;
const control = (id: string) =>
  document.querySelector<HTMLButtonElement>(`${SHOWN_ENTRY} [data-reading-control="${id}"]`);
const press = async (part: HTMLElement | null, what: string) => {
  if (!part) throw new Error(`The shown card drew no ${what}`);
  await userEvent.click(part);
};
const speed = () => document.querySelector<HTMLElement>(`${SHOWN_ENTRY} [data-reading-speed]`);
/** Presses the strip's speed once and waits until it reads `label`. */
const pressSpeed = async (label: string) => {
  await press(speed(), "speed");
  await expect.poll(() => speed()?.textContent).toBe(label);
};
const soundStrip = () => document.querySelector(`${SHOWN_ENTRY} [data-card-sound]`);

let home: Answers;
let bridge: FakeBridge;
let speech: ReturnType<typeof standInSpeech>;
/** Every choice the window has sent: reading a card sends none. */
const acted: string[] = [];

// Opening the window takes about half of a case's time limit on a hosted Linux runner, so the cases share one
// window, opened on a hook's own limit. Each case waits for its card itself, since expect.poll throws in a hook.
beforeAll(async () => {
  home = subscribed(await seededHome({ cards: [READ, OTHER, PLAN] }));
  bridge = fakeBridge(home);
  answerStack(bridge, home);
  bridge.answer("inf:cards:act", (_card, action) => {
    acted.push(String(action));
    return {};
  });
  speech = standInSpeech();
  await openSize();
  await openWindow(bridge);
});

/** READ in front with nothing being read, whatever the case before left, and its body's frame. */
async function readyToRead() {
  await showCard(READ.title);
  const body = await bodyDrawn(READ.title);
  if (strip()) await press(control("stop"), "Stop");
  await expect.poll(speakerSays).toBe("Read aloud");
  return page.frameLocator(page.elementLocator(body));
}

async function startReading() {
  await press(speaker(), "Read aloud");
  await expect.poll(() => strip()?.dataset.readingState).toBe("reading");
}

// First, since it reads what the window asked of the speech engine before any press.
test("the speaker reads the title, the body in drawn order and the choices, then stops at the card's end", async () => {
  await readyToRead();
  // A card offering Read aloud asks for the system's voices before any press, so the first line is spoken in the
  // system's default voice rather than Chromium's provisional one.
  expect(speech.engine.voicesAsked).toBeGreaterThan(0);
  expect(speech.engine.said).toEqual([]);

  await startReading();
  await expect.poll(speakerSays).toBe("Stop reading");
  expect(speaker()?.getAttribute("aria-pressed")).toBe("true");
  await expect.poll(stripLines).toBe(`Line 1 of ${LINES.length}`);
  for (let line = 1; line < LINES.length; line++) speech.finish();
  expect(speech.texts()).toEqual(LINES);
  expect(new Set(speech.engine.said.map((said) => `${said.lang} ${said.rate}`))).toEqual(
    new Set(["en 1"]),
  );
  await expect.poll(stripLines).toBe(`Line ${LINES.length} of ${LINES.length}`);
  speech.finish();
  await expect.poll(strip).toBeNull();
  await expect.poll(speakerSays).toBe("Read aloud");
  expect(speech.engine.said.length).toBe(LINES.length);
});

test("the strip pauses and plays, steps a line each way and changes the speed", async () => {
  await readyToRead();

  // Section: Pause stops the voice and Play says the line it was on again.
  await startReading();
  speech.finish();
  expect(speech.last()?.text).toBe(LINES[1]);
  const cancels = speech.engine.cancels;
  const spoken = speech.engine.said.length;
  await press(control("toggle"), "Pause");
  await expect.poll(() => strip()?.dataset.readingState).toBe("paused");
  expect(speech.engine.cancels).toBeGreaterThan(cancels);
  expect(speech.engine.said.length).toBe(spoken);
  // A line that ends after Pause is let go: the reading stays where it was.
  speech.finish();
  expect(speech.engine.said.length).toBe(spoken);
  await press(control("toggle"), "Play");
  await expect.poll(() => strip()?.dataset.readingState).toBe("reading");
  expect(speech.last()?.text).toBe(LINES[1]);

  // Section: the line steps move one line each way, and the first line has none before it.
  await press(control("next"), "Next line");
  expect(speech.last()?.text).toBe(LINES[2]);
  await expect.poll(stripLines).toBe(`Line 3 of ${LINES.length}`);
  await press(control("previous"), "Previous line");
  await press(control("previous"), "Previous line");
  expect(speech.last()?.text).toBe(LINES[0]);
  await expect.poll(() => control("previous")?.disabled).toBe(true);

  // Section: the speed goes 1×, 1.25×, 1.5×, 2× and round, saying the line again at each new speed.
  for (const [label, rate] of [
    ["1.25×", 1.25],
    ["1.5×", 1.5],
    ["2×", 2],
    ["1×", 1],
  ] as const) {
    await pressSpeed(label);
    expect(speed()?.getAttribute("aria-label")).toBe(`Speed ${label}`);
    expect(speech.last()).toMatchObject({ text: LINES[0], rate });
  }
});

test("a click on a body line jumps the reading there until Stop, and ⌥⌘R starts and stops it", async () => {
  const frame = await readyToRead();
  await startReading();
  await pressSpeed("1.25×");

  // Section: a click on a body line jumps the reading there, and a click on a control does only what it does.
  await frame.getByText("Where should it go?", { exact: true }).click();
  await expect.poll(() => speech.last()?.text).toBe(LINES[4]);
  await expect.poll(stripLines).toBe(`Line 5 of ${LINES.length}`);
  const beforeControl = speech.engine.said.length;
  await frame.getByText("An email to the team").click();
  await frame.getByText(LINES[1] as string, { exact: true }).click();
  await expect.poll(() => speech.last()?.text).toBe(LINES[1]);
  expect(speech.texts().slice(beforeControl)).toEqual([LINES[1]]);
  expect(speech.last()?.rate).toBe(1.25);

  // Section: Stop ends the reading; a click on the body then jumps nothing, and the speed stays for the next reading.
  await press(control("stop"), "Stop");
  await expect.poll(strip).toBeNull();
  const afterStop = speech.engine.said.length;
  await frame.getByText("Where should it go?", { exact: true }).click();
  expect(speech.engine.said.length).toBe(afterStop);

  // Section: ⌥⌘R's command reads the shown card, and again stops it.
  command(bridge, "cards.read-aloud");
  await expect.poll(() => speech.engine.said.length).toBe(afterStop + 1);
  expect(speech.last()).toMatchObject({ text: LINES[0], rate: 1.25 });
  await expect.poll(stripLines).toBe(`Line 1 of ${LINES.length}`);
  command(bridge, "cards.read-aloud");
  await expect.poll(strip).toBeNull();
});

test("the card's clip stops the reading, and a reading started stops the clip", async () => {
  const frame = await readyToRead();
  await startReading();
  await frame.getByRole("button", { name: "Listen, 2 seconds", exact: true }).click();
  await expect.poll(soundStrip).not.toBeNull();
  await expect.poll(strip).toBeNull();
  await startReading();
  await expect.poll(soundStrip).toBeNull();
});

test("turning Read cards aloud off stops the reading and takes the speaker away until it is on again", async () => {
  await readyToRead();
  await startReading();
  const preferences = home["inf:shell:preferences"] as InvokeResponse<"inf:shell:preferences">;
  bridge.push("inf:shell:preferences", {
    ...preferences,
    appearance: { ...preferences.appearance, readCardsAloud: false },
  });
  await expect.poll(strip).toBeNull();
  await expect.poll(speaker).toBeNull();
  const whileOff = speech.engine.said.length;
  command(bridge, "cards.read-aloud");
  await stageAtRest();
  expect(speech.engine.said.length).toBe(whileOff);
  bridge.push("inf:shell:preferences", preferences);
  await expect.poll(speakerSays).toBe("Read aloud");
});

// After the cases that read READ's lines, since it leaves the card with a line more.
test("a revision of the card stops a reading of the version before", async () => {
  await readyToRead();
  await startReading();
  // The core mints a new offer for a change to anything the card shows (`offerId`, src/shared/cards.ts).
  const listed = home["inf:cards:list"] as InvokeResponse<"inf:cards:list">;
  const revised = `${READ.body}<p>I added Friday's numbers.</p>`;
  bridge.push(
    "inf:cards",
    listed.map((card) =>
      card.id === READ.id ? { ...card, body: revised, offerId: "offer-weekly-report-2" } : card,
    ),
  );
  await expect.poll(strip).toBeNull();
  await expect.poll(speakerSays).toBe("Read aloud");
});

// This case and the two after it go once round the pager, READ to OTHER to PLAN to READ, so each pays for one step.
test("another card coming to the front stops the reading", async () => {
  await readyToRead();
  await startReading();
  const beforeLeaving = speech.engine.said.length;
  await showCard(OTHER.title);
  await expect.poll(strip).toBeNull();
  speech.finish();
  expect(speech.engine.said.length).toBe(beforeLeaving);
});

test("the Mac reads INA-167's plan card in the lines the phone reads it in", async () => {
  await showCard(PLAN.title);
  await bodyDrawn(PLAN.title);
  const before = speech.engine.said.length;
  await startReading();
  expect(speech.engine.said.length).toBe(before + 1);
  for (let line = 0; line < 1000 && strip() !== null; line++) {
    const count = speech.engine.said.length;
    speech.finish();
    if (speech.engine.said.length === count) break;
  }
  await expect.poll(strip).toBeNull();
  expect(speech.texts().slice(before)).toEqual([
    PLAN.title,
    ...phoneLines(PLAN.body),
    "Choices",
    "Decline",
    "Save for later",
    "Approve, the default",
  ]);
});

// Last, since it answers the card.
test("pressing one of the card's choices stops the reading", async () => {
  await readyToRead();
  // With Move to the next card as soon as you choose off and the choice not yet answered, the card stays in front
  // while it is sent, so the press alone stops the reading.
  const preferences = home["inf:shell:preferences"] as InvokeResponse<"inf:shell:preferences">;
  bridge.push("inf:shell:preferences", {
    ...preferences,
    appearance: { ...preferences.appearance, choiceLeavesAtOnce: false },
  });
  let answerChoice = () => {};
  bridge.answer("inf:cards:act", (_card, action) => {
    acted.push(String(action));
    return new Promise((resolve) => {
      answerChoice = () => resolve({});
    });
  });
  await startReading();
  await userEvent.click(region(READ.title).getByRole("button", { name: "Save for later" }));
  await expect.poll(() => acted).toEqual(["later"]);
  await expect.poll(strip).toBeNull();
  expect(document.querySelector(SHOWN_ENTRY)?.textContent).toContain(READ.title);
  answerChoice();
});

/**
 * The lines the phone reads for `body`: the shared rule over the body as the card frame draws it, under the frame's
 * own stylesheet, as `tests/browser/phone-read-aloud.test.ts` reads it, worded as both apps word a recommended option.
 */
function phoneLines(body: string): string[] {
  const host = document.createElement("div");
  host.attachShadow({ mode: "open" });
  const root = host.shadowRoot as ShadowRoot;
  const style = document.createElement("style");
  style.textContent = cardStylesheet();
  const box = document.createElement("div");
  box.innerHTML = cardBodyMarkup(body).html;
  root.append(style, box);
  document.body.append(host);
  try {
    return readBody(box)
      .lines.map((line) => ({ ...line, text: line.text.replace(/\s+/g, " ").trim() }))
      .filter((line) => line.text)
      .map((line) => (line.recommended ? `${line.text}, recommended` : line.text));
  } finally {
    host.remove();
  }
}
