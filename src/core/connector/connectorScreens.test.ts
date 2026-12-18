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

let dir: string;
let log: string[];
let screens: Screens;
let phoneFollows: boolean;

const viewer = (): BrowserViewer => ({ show: () => {}, onGone: () => {} });
const phone = viewer();

const record = cardTableRecord(() => [CARD, OTHER]);

function open(): Connector {
  screens = new Screens({
    devices: () => [{ id: "dev-phone", name: "Field iPhone", system: "ios" }],
    homeName: () => "Office Mac mini",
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
    reviseCard: () => {},
    withdrawCard: () => {},
  });
  connector.bind(async (channel, args) => {
    if (channel === "inf:cards:list") return [CARD, OTHER];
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
