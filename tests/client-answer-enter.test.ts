import {
  type Browser,
  type BrowserType,
  chromium,
  type LaunchOptions,
  type Page,
  webkit,
} from "@playwright/test";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { AnswerServer } from "../src/core/connector/answerServer";
import type { Card } from "../src/core/connector/connectorTools";
import { clientCopyStyle } from "../src/main/host/clientCopyStyle";
import { chromiumTempEnv } from "./helpers/browserChromiumTemp";

// FORK-689: on a client's answer page, Enter in a field sends nothing and only
// a press of a button chooses that button. Each case presses Enter where the
// client answered, then presses the card's second choice from the keyboard: the
// one press that arrives is that choice, with the answer still in it. Without
// the form's guard button, a browser answers Enter with the first choice,
// Decline. The listener, page and style are the app's own; the client's tools
// are a table of one card and a record of each call.

const KEY = "k".repeat(43);
const CARD: Card = {
  id: "card-photo-day",
  title: "Pick the photo day",
  body:
    "<p>The studio holds both days until Friday.</p>" +
    '<fieldset><legend>Which day?</legend><label><input type="radio" name="day" value="mon"> Monday</label><label><input type="radio" name="day" value="tue"> Tuesday</label><label><input type="radio" name="day" value="other" data-inf-write-in> Something else</label></fieldset>' +
    '<fieldset><legend>Which rooms?</legend><label><input type="checkbox" name="rooms" value="hall"> Hall</label><label><input type="checkbox" name="rooms" value="studio"> Studio</label></fieldset>' +
    '<label>Who comes along? <input type="text" name="guest"></label>',
  offerId: "o1",
  lifecycleId: "l1",
  status: "ready",
  actions: [
    { id: "decline", label: "Decline" },
    { id: "book", label: "Book it", default: true },
  ],
};

const calls: { tool: string; args: unknown }[] = [];
const server = new AnswerServer({
  store: { byAnswerKey: (key) => (key === KEY ? "photo-client" : undefined) },
  tools: {
    answerCards: async () => [CARD],
    call: async (_service, tool, args) => {
      calls.push({ tool, args });
      return { pressed: "Book it" };
    },
  },
  style: clientCopyStyle,
});
let address: string;
beforeAll(async () => {
  address = `http://127.0.0.1:${await server.listen(0)}/a/${KEY}/c/${CARD.id}`;
});
beforeEach(() => {
  calls.length = 0;
});
afterAll(() => server.close());

const ENGINES: [string, BrowserType, () => LaunchOptions][] = [
  // On Linux Chromium keeps its shared memory as files in TMPDIR, unlinked
  // right after it makes them; one a process ending in between leaves must
  // go with the run's chromium-temp folder, not fail the run's leftover scan
  // (tests/helpers/browserChromiumTemp.ts).
  ["chromium", chromium, () => ({ env: chromiumTempEnv() })],
  ["webkit", webkit, () => ({})],
];

describe.each(ENGINES)("Enter on a client's answer page in %s", (_name, engine, options) => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await engine.launch(options());
  });
  afterAll(async () => {
    await browser.close();
  });

  it.each([
    [
      "in a Something else field",
      (page: Page) => page.getByLabel("Something else"),
      "Wednesday",
      { name: "day", values: [], written: "Wednesday" },
    ],
    [
      "in a text field",
      (page: Page) => page.getByRole("group", { name: "Who comes along?" }).getByRole("textbox"),
      "Sam",
      { name: "guest", values: ["Sam"] },
    ],
    [
      "on a picked option",
      (page: Page) => page.getByRole("radio", { name: "Tuesday" }),
      undefined,
      { name: "day", values: ["tue"] },
    ],
    [
      "on a ticked checkbox",
      (page: Page) => page.getByRole("checkbox", { name: "Studio" }),
      undefined,
      { name: "rooms", values: ["studio"] },
    ],
  ] as const)(
    "%s sends nothing, and the button pressed next sends the answer",
    async (_where, fieldOf, words, answer) => {
      const page = await browser.newPage();
      page.setDefaultTimeout(4000);
      try {
        await page.goto(address);
        const field = fieldOf(page);
        if (words === undefined) await field.check();
        else await field.fill(words);
        await field.press("Enter");
        await page.getByRole("button", { name: "Book it" }).press("Enter");
        await page.getByRole("status").waitFor();
        expect(calls).toEqual([
          {
            tool: "choose",
            args: { card: "card-photo-day", version: "o1/l1", button: "book", answers: [answer] },
          },
        ]);
      } finally {
        await page.close();
      }
    },
  );
});
