import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConnectorAbility } from "@shared/connector";
import { PRESS_SHOWN_MS, type ScreenShow } from "@shared/screens";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cardTableRecord } from "../../../tests/helpers/connectorRecord";
import type { BrowserViewer } from "../browser/browserViews";
import { Screens } from "../devices/screens";
import { cardHolds } from "./cardGate";
import { Connector } from "./connector";
import { ConnectorGrantRefused } from "./grants";

/**
 * docs/screens.md, "What a program does with them": FORK-403 asks that a
 * program know which card is in front on any computer, the iPhone included,
 * press its choices with the press shown, and that the captain decide which
 * programs may. The real connector, store and screen record; the contract's
 * requests are stood in by one table of cards.
 */

const CARD = {
  id: "card-release",
  title: "Choose the release window",
  body: '<p>Choose when to publish.</p><fieldset><legend>Region</legend><label><input type="radio" name="region" value="us"> us</label><label><input type="radio" name="region" value="eu"> eu</label></fieldset>',
  offerId: "o1",
  lifecycleId: "l1",
  status: "ready",
  actions: [
    { id: "morning", label: "Tomorrow morning", default: true },
    { id: "merge", label: "Merge", effect: { kind: "merge", after: "close" } },
  ],
};
const OTHER = { ...CARD, id: "card-deploy", title: "Deploy the site?", actions: [] };
/** Words past the 1,200 characters card gives without full, so a whole card is told from a cut one. */
const PLAN_WORDS = [
  "The database moves to the new cluster in three steps over one weekend.",
  "First, the replica on the new cluster catches up with the old primary while both keep taking reads.",
  "Second, writes pause for about four minutes while the replica becomes the primary and the app's settings switch to it.",
  "Third, the old primary stays up for a week as a read-only copy, so a rollback is one settings switch away.",
  "Saturday morning is quietest: the last four Saturdays averaged eleven writes a minute between six and eight.",
  "Sunday evening is the fallback, with about three times that traffic but the whole team on call.",
  "Either way the status page says so a day ahead, and support has the reply for customers who write in during the pause.",
  "The cost of the new cluster starts the day the replica is created, so a later weekend costs one more week of both clusters.",
]
  .join(" ")
  .repeat(2)
  .trim();
const PLAN = {
  id: "card-migration",
  title: "Pick the migration weekend",
  body: `<p>${PLAN_WORDS}</p>`,
  offerId: "o2",
  lifecycleId: "l2",
  status: "ready",
  actions: [
    { id: "saturday", label: "Saturday morning", default: true },
    { id: "sunday", label: "Sunday evening" },
  ],
};

let dir: string;
let log: string[];
let screens: Screens;
let phoneFollows: boolean;

const viewer = (): BrowserViewer => ({ show: () => {}, onGone: () => {} });
const phone = viewer();
const home = viewer();

const record = cardTableRecord(() => [CARD, OTHER, PLAN]);

function open(): Connector {
  screens = new Screens({
    devices: () => [
      { id: "dev-phone", name: "Field iPhone", ownName: "Dana's iPhone", system: "ios" },
    ],
    homeName: () => "Office Mac mini",
    homeOwnName: () => "office-mini",
    now: () => 1_797_000_000_000,
    send: (show: ScreenShow) => {
      log.push(`frame ${JSON.stringify(show)}`);
      // The phone follows a show of its own screen, as the app does once the card is on screen.
      if (phoneFollows && show.screen === "phone-a")
        setTimeout(() =>
          screens.shown(phone, "dev-phone", { screen: "phone-a", card: show.card, visible: true }),
        );
    },
  });
  const connector = new Connector({
    dataDir: dir,
    host: {
      note: () => ({}),
      holds: (card) => cardHolds(record, card),
      screens,
      wait: async (ms) => {
        log.push(`wait ${ms}`);
      },
    },
    raiseCard: () => {},
    withdrawCard: () => {},
  });
  connector.bind(async (channel, args) => {
    if (channel === "inf:cards:list") return [CARD, OTHER, PLAN];
    if (channel === "inf:cards:act") {
      const [card, action] = args as [string, string];
      // CardActions refuses a merge to a service holding no merge grant.
      if (action === "merge")
        throw new ConnectorGrantRefused("kiosk", ["merge"], card, action, "Merge");
      log.push(`act ${card} ${action}`);
      return {};
    }
    throw new Error(`unstood channel ${channel}`);
  });
  return connector;
}

const rpc = (id: number, method: string, params: unknown = {}) =>
  JSON.stringify({ jsonrpc: "2.0", id, method, params });

async function connected(abilities: ConnectorAbility[]): Promise<Connector> {
  const connector = open();
  await connector.handle("kiosk", rpc(1, "tools/list"));
  connector.allow("kiosk", [
    { name: "abilities", values: abilities, changed: true },
    { name: "grants", values: [], changed: true },
  ]);
  return connector;
}

async function call(connector: Connector, name: string, args: unknown) {
  const out = JSON.parse(
    await connector.handle("kiosk", rpc(2, "tools/call", { name, arguments: args })),
  );
  const result = out.result ?? out.error;
  const text = result.content?.[0]?.text ?? result.message;
  return { error: result.isError === true || out.error !== undefined, text: String(text) };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-connector-screens-"));
  log = [];
  phoneFollows = true;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("which programs may see and move the screens", () => {
  it("serves screens and show_card only to a service the captain allowed to see screens", async () => {
    const without = await connected(["read", "answer"]);
    const listed = JSON.parse(await without.handle("kiosk", rpc(3, "tools/list")));
    const names = listed.result.tools.map((tool: { name: string }) => tool.name);
    expect(names).not.toContain("screens");
    expect(names).not.toContain("show_card");
    const refused = await call(without, "screens", {});
    expect(refused.error).toBe(true);
    expect(refused.text).toContain("was not allowed to screens");
  });

  it("names a screen's card by id alone to a service that may not read cards", async () => {
    const connector = await connected(["screens"]);
    screens.shown(phone, "dev-phone", { screen: "phone-a", card: "card-release", visible: true });
    const read = JSON.parse((await call(connector, "screens", {})).text);
    expect(read.screens).toEqual([
      {
        screen: "phone-a",
        on: "Field iPhone",
        kind: "phone",
        visible: true,
        since: new Date(1_797_000_000_000).toISOString(),
        card: "card-release",
      },
    ]);
    expect(read.note).toContain("id alone");
  });

  it("gives a reading service the front card's title, buttons and questions", async () => {
    const connector = await connected(["screens", "read"]);
    screens.shown(phone, "dev-phone", { screen: "phone-a", card: "card-release", visible: true });
    const [row] = JSON.parse((await call(connector, "screens", {})).text).screens;
    expect(row.card).toEqual({
      id: "card-release",
      title: "Choose the release window",
      version: "o1/l1",
      actions: [
        { id: "morning", label: "Tomorrow morning", default: true },
        { id: "merge", label: "Merge", effect: "merge", needs_grant: ["merge"] },
      ],
      questions: [
        { name: "region", kind: "radio", options: ["us", "eu"], writeIn: false, required: false },
      ],
    });
  });
});

/**
 * FORK-862, the captain: "the screens tool to take arguments so that you can
 * supply, for example, a machine name, or also a JSON object that says that
 * you want the card, such that you could just have one single call". With no
 * arguments it answers as before (Two), which the tests above hold.
 */
describe("narrowing screens to one machine and asking for the whole card", () => {
  function twoScreens() {
    screens.shown(home, undefined, { screen: "window-a", card: "card-migration", visible: true });
    screens.shown(phone, "dev-phone", { screen: "phone-a", card: "card-release", visible: true });
  }
  const screenIds = (text: string) =>
    (JSON.parse(text).screens as { screen: string }[]).map((one) => one.screen);

  it("lists only the screens on the computer or phone named, by either of its names in any case", async () => {
    const connector = await connected(["screens"]);
    twoScreens();
    expect(screenIds((await call(connector, "screens", { machine: "field iphone" })).text)).toEqual(
      ["phone-a"],
    );
    expect(
      screenIds((await call(connector, "screens", { machine: "DANA'S IPHONE" })).text),
    ).toEqual(["phone-a"]);
    expect(screenIds((await call(connector, "screens", { machine: "Office-Mini" })).text)).toEqual([
      "window-a",
    ]);
  });

  it("says where screens are up when none is on the machine named", async () => {
    const connector = await connected(["screens", "read"]);
    twoScreens();
    const read = JSON.parse((await call(connector, "screens", { machine: "Studio Mac" })).text);
    expect(read.screens).toEqual([]);
    // In the order screens lists them: both on view and said at the same moment, the window first.
    expect(read.note).toBe(
      "No screen is up on Studio Mac; screens are up on Office Mac mini, Field iPhone.",
    );
  });

  it("gives the front card's whole words, buttons and questions in the same call that names the machine", async () => {
    const connector = await connected(["screens", "read"]);
    twoScreens();
    const read = JSON.parse(
      (
        await call(connector, "screens", {
          machine: "Office Mac mini",
          include: { card: true },
        })
      ).text,
    );
    expect(read.screens).toHaveLength(1);
    const card = read.screens[0].card;
    expect(PLAN_WORDS.length).toBeGreaterThan(1200);
    expect(card).toMatchObject({
      id: "card-migration",
      title: "Pick the migration weekend",
      version: "o2/l2",
      words: PLAN_WORDS,
      actions: [
        { id: "saturday", label: "Saturday morning", default: true },
        { id: "sunday", label: "Sunday evening" },
      ],
      questions: [],
    });
  });

  it("refuses the whole card to a program not allowed to read cards", async () => {
    const connector = await connected(["screens"]);
    twoScreens();
    const refused = await call(connector, "screens", { include: { card: true } });
    expect(refused.error).toBe(true);
    expect(refused.text).toContain("kiosk was not allowed to read cards");
    expect(refused.text).not.toContain("migration");
  });
});

describe("bringing a card to the front of a screen", () => {
  it("asks the phone to show the card and answers once the phone says it does", async () => {
    const connector = await connected(["screens"]);
    screens.shown(phone, "dev-phone", { screen: "phone-a", card: "card-release", visible: true });
    const shown = await call(connector, "show_card", { screen: "phone-a", card: "card-deploy" });
    expect(JSON.parse(shown.text)).toEqual({
      screen: "phone-a",
      card: "card-deploy",
      shown: "yes",
    });
    expect(log).toEqual([`frame ${JSON.stringify({ card: "card-deploy", screen: "phone-a" })}`]);
  });

  it("refuses a screen nobody reports and a card that is not open", async () => {
    const connector = await connected(["screens"]);
    screens.shown(phone, "dev-phone", { screen: "phone-a", card: null, visible: true });
    const noScreen = await call(connector, "show_card", {
      screen: "window-z",
      card: "card-deploy",
    });
    expect(noScreen.text).toContain("No screen window-z");
    const noCard = await call(connector, "show_card", { screen: "phone-a", card: "card-gone" });
    expect(noCard.text).toContain("No open card card-gone");
    expect(log).toEqual([]);
  });
});

describe("a program's press on a card a screen shows", () => {
  it("draws the press on the screens first, then presses and lets the button go", async () => {
    const connector = await connected(["answer"]);
    screens.shown(phone, "dev-phone", { screen: "phone-a", card: "card-release", visible: true });
    const pressed = await call(connector, "choose", {
      card: "card-release",
      version: "o1/l1",
      button: "morning",
    });
    expect(pressed.error).toBe(false);
    expect(log).toEqual([
      `frame ${JSON.stringify({ card: "card-release", press: "morning" })}`,
      `wait ${PRESS_SHOWN_MS}`,
      "act card-release morning",
      `frame ${JSON.stringify({ card: "card-release", release: "morning" })}`,
    ]);
  });

  it("draws the button as before when the press is refused", async () => {
    const connector = await connected(["answer"]);
    screens.shown(phone, "dev-phone", { screen: "phone-a", card: "card-release", visible: true });
    const refused = await call(connector, "choose", {
      card: "card-release",
      version: "o1/l1",
      button: "merge",
    });
    expect(refused.error).toBe(true);
    expect(refused.text).toContain("holds no merge grant");
    expect(log).toEqual([
      `frame ${JSON.stringify({ card: "card-release", press: "merge" })}`,
      `wait ${PRESS_SHOWN_MS}`,
      `frame ${JSON.stringify({ card: "card-release", release: "merge" })}`,
    ]);
  });

  it("presses at once when no screen shows the card", async () => {
    const connector = await connected(["answer"]);
    await call(connector, "choose", { card: "card-release", version: "o1/l1", button: "morning" });
    expect(log).toEqual(["act card-release morning"]);
  });
});
