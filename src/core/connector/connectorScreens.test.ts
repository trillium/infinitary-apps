import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ConnectorAbility } from "@shared/connector";
import { type CardView, PRESS_SHOWN_MS, type ScreenShow } from "@shared/screens";
import { WINDOW_ASK_WORDS } from "@shared/windowAsks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cardTableRecord } from "../../../tests/helpers/connectorRecord";
import { solidPng } from "../../../tests/helpers/images";
import type { BrowserViewer } from "../browser/browserViews";
import { SCREEN_PICTURE_WORDS, screenPictures } from "../devices/screenPictures";
import { Screens } from "../devices/screens";
import { NoWindow, type ViewWindows } from "../viewWindows";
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
/** What the task's crewmate answers a steer: refused once it stopped running. */
let steerAnswer: { ok: boolean; text?: string };
/** How the phone views its front card, which it says with each word; undefined on a phone built before views. */
let phoneView: CardView | undefined;
/** The pictures in the body of the card on the phone. */
const PICTURES = 3;

const viewer = (): BrowserViewer => ({ show: () => {}, onGone: () => {} });
const phone = viewer();
const home = viewer();

/** The release card's window as Electron draws it on a Retina display, scaled to the cap. */
const DRAWN = { ...solidPng(30, 120, 200), width: 1600, height: 1000 };

/** A window on the first mate's own computer that reports to it in process: it takes its own picture. */
const ownWindow = (drawn = DRAWN): BrowserViewer => ({
  ...viewer(),
  picture: async () => {
    log.push("picture taken");
    return drawn;
  },
});

const record = cardTableRecord(() => [CARD, OTHER, PLAN]);

/** The phone says what it shows, as the app does each time its card or how it views it changes. */
const onPhone = (card: string | null) =>
  screens.shown(phone, "dev-phone", {
    screen: "phone-a",
    card,
    visible: true,
    ...(phoneView ? { view: phoneView } : {}),
  });

/** The phone's card after an ask: a picture number past the card's last opens nothing. */
function viewed(view: CardView, ask: NonNullable<ScreenShow["view"]>): CardView {
  const { picture } = ask;
  return {
    maximized: ask.maximized ?? view.maximized,
    scroll: ask.scroll ?? view.scroll,
    open:
      picture === null
        ? null
        : picture !== undefined && picture <= PICTURES
          ? { kind: "picture", number: picture, of: PICTURES }
          : view.open,
  };
}

function open(): Connector {
  screens = new Screens({
    devices: () => [
      { id: "dev-phone", name: "Field iPhone", ownName: "Dana's iPhone", system: "ios" },
    ],
    homeName: () => "Office Mac mini",
    ownName: "office-mini",
    now: () => 1_797_000_000_000,
    send: (show: ScreenShow) => {
      log.push(`frame ${JSON.stringify(show)}`);
      // The phone follows a show of its own screen, as the app does once the card is on screen.
      if (phoneFollows && show.screen === "phone-a")
        setTimeout(() => {
          if (phoneView && show.view) phoneView = viewed(phoneView, show.view);
          onPhone(show.card);
        });
    },
  });
  const connector = new Connector({
    dataDir: dir,
    host: {
      note: () => ({}),
      holds: (card) => cardHolds(record, card),
      screens,
      now: () => 1_797_000_000_000,
      wait: async (ms) => {
        log.push(`wait ${ms}`);
      },
    },
    raiseCard: () => {},
    withdrawCard: () => {},
  });
  // Every window here reports in process and takes its own picture; the paired phone keeps no
  // connection that takes window asks, so ViewWindows refuses it as it refuses every phone.
  const noConnection: Pick<ViewWindows, "ask"> = {
    ask: (device) => Promise.reject(new NoWindow(WINDOW_ASK_WORDS.noWindow(device.name))),
  };
  connector.picturesThrough(screenPictures(screens, noConnection));
  connector.bind(async (channel, args) => {
    if (channel === "inf:cards:list") return [CARD, OTHER, PLAN];
    if (channel === "inf:converse") {
      const [turn] = args as [{ text: string; images?: unknown[]; visibleCardId?: string }];
      log.push(`converse ${JSON.stringify(turn)}`);
      said = turn.text;
      return { ok: true };
    }
    // inf:converse answers only ok; the round it makes shows in last-turn, as in the core.
    if (channel === "inf:conversation:last-turn")
      return said === undefined
        ? null
        : { you: said, askId: "ask-1", reply: { text: "ok", words: "Looking at it now." } };
    if (channel === "inf:tasks:keys") {
      const [[key]] = args as [[string]];
      return key === "FORK-12"
        ? [{ id: "task-12", key: "FORK-12", title: "Fix the merge button" }]
        : [];
    }
    if (channel === "inf:task:steer") {
      log.push(`steer ${JSON.stringify(args)}`);
      return steerAnswer;
    }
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

let said: string | undefined;

/** A call's whole answer: its text, read as JSON, and each picture beside it. */
async function pictured(connector: Connector, args: unknown, name = "screenshot") {
  const out = JSON.parse(
    await connector.handle("kiosk", rpc(2, "tools/call", { name, arguments: args })),
  );
  const content = out.result.content as { type: string; text?: string }[];
  return {
    error: out.result.isError === true,
    text: String(content[0]?.text),
    images: content.slice(1),
  };
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "infinitary-connector-screens-"));
  log = [];
  phoneFollows = true;
  said = undefined;
  steerAnswer = { ok: true };
  phoneView = undefined;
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
 * arguments it answers as before, which the tests above hold.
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

/**
 * FORK-844, the captain: "have the ability to like control the position of
 * the card on the screen ... so the idea is that the mobile application can
 * be like a little side viewer where we can guide it from the MCP tools".
 */
describe("how a screen views its card", () => {
  const AT_TOP: CardView = { maximized: false, scroll: 0, open: null };

  it("is read by a program that sees the screens, beside the card", async () => {
    const connector = await connected(["screens"]);
    phoneView = {
      maximized: true,
      scroll: 0.5,
      open: { kind: "picture", number: 2, of: PICTURES },
    };
    onPhone("card-release");
    const [row] = JSON.parse((await call(connector, "screens", {})).text).screens;
    expect(row).toMatchObject({
      card: "card-release",
      view: { maximized: true, scroll: 0.5, open: { kind: "picture", number: 2, of: 3 } },
    });
  });

  it("is set on the card already in front, and answered once the screen says it views it so", async () => {
    const connector = await connected(["screens"]);
    phoneView = AT_TOP;
    onPhone("card-release");
    const ask = { maximized: true, scroll: 0.5, picture: 2 };
    const set = await call(connector, "show_card", {
      screen: "phone-a",
      card: "card-release",
      ...ask,
    });
    expect(JSON.parse(set.text)).toEqual({
      screen: "phone-a",
      card: "card-release",
      shown: "yes",
      view: { maximized: true, scroll: 0.5, open: { kind: "picture", number: 2, of: 3 } },
    });
    expect(log).toEqual([
      `frame ${JSON.stringify({ card: "card-release", screen: "phone-a", view: ask })}`,
    ]);
    const same = await call(connector, "show_card", {
      screen: "phone-a",
      card: "card-release",
      ...ask,
    });
    expect(JSON.parse(same.text).shown).toBe("already");
    expect(log).toHaveLength(1);
  });

  it("is set together with another card brought to the front", async () => {
    const connector = await connected(["screens"]);
    phoneView = AT_TOP;
    onPhone("card-release");
    const set = await call(connector, "show_card", {
      screen: "phone-a",
      card: "card-deploy",
      scroll: 1,
    });
    expect(JSON.parse(set.text)).toMatchObject({
      card: "card-deploy",
      shown: "yes",
      view: { maximized: false, scroll: 1, open: null },
    });
  });

  it("says a picture the card does not have was not opened, and how the card is viewed", async () => {
    const connector = await connected(["screens"]);
    phoneView = AT_TOP;
    onPhone("card-release");
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      const asked = call(connector, "show_card", {
        screen: "phone-a",
        card: "card-release",
        picture: 9,
      });
      await vi.advanceTimersByTimeAsync(6_000);
      const answer = JSON.parse((await asked).text);
      expect(answer).toMatchObject({ shown: "not yet", view: AT_TOP });
      expect(answer.note).toContain("picture number the card does not have");
    } finally {
      vi.useRealTimers();
    }
  });

  it("is not asked of a screen whose Infinitary is older, which still takes a card", async () => {
    const connector = await connected(["screens"]);
    onPhone("card-release");
    const refused = await call(connector, "show_card", {
      screen: "phone-a",
      card: "card-deploy",
      maximized: true,
    });
    expect(refused.error).toBe(true);
    expect(refused.text).toContain("runs an older Infinitary");
    expect(refused.text).toContain("Field iPhone");
    expect(log).toEqual([]);
    const plain = await call(connector, "show_card", { screen: "phone-a", card: "card-deploy" });
    expect(JSON.parse(plain.text)).toEqual({
      screen: "phone-a",
      card: "card-deploy",
      shown: "yes",
    });
  });
});

// FORK-844, the captain's standing ask: each feature ships behind a setting that is on until they turn it off.
describe("the switch over the screens", () => {
  it("starts on, refuses screens, show_card and screenshot by its name in Settings while off, and stays off across a restart", async () => {
    const connector = await connected(["screens", "read"]);
    expect(connector.store.screensOn()).toBe(true);
    onPhone("card-release");
    screens.shown(ownWindow(), undefined, {
      screen: "window-office",
      card: "card-release",
      visible: true,
    });
    connector.store.setScreensOn(false);
    const show = { screen: "phone-a", card: "card-deploy" };
    for (const refused of [
      await call(connector, "screens", {}),
      await call(connector, "screens", { include: { screenshot: true } }),
      await call(connector, "show_card", show),
      await call(connector, "screenshot", { screen: "window-office" }),
    ]) {
      expect(refused.error).toBe(true);
      expect(refused.text).toContain("Let programs see and guide your screens is off");
    }
    expect(log).toEqual([]);

    const restarted = open();
    onPhone("card-release");
    expect(restarted.store.screensOn()).toBe(false);
    expect((await call(restarted, "screens", {})).error).toBe(true);
    restarted.store.setScreensOn(true);
    expect((await call(restarted, "screens", {})).error).toBe(false);
    expect(open().store.screensOn()).toBe(true);
  });

  it("stays off when an agent writes a copy of the file from before it was turned off", async () => {
    const connector = await connected(["screens"]);
    const file = join(dir, "connector", "connector.json");
    const older = JSON.parse(readFileSync(file, "utf8"));
    connector.store.setScreensOn(false);
    writeFileSync(file, JSON.stringify(older, null, 2));
    expect(connector.store.screensOn()).toBe(false);
    writeFileSync(file, JSON.stringify({ ...older, screensOff: false }, null, 2));
    expect(connector.store.screensOn()).toBe(true);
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

describe("a picture of what a screen draws now", () => {
  // FORK-861: "take a screenshot of the card that's presently being viewed ... so we can use it
  // in a response to Infinitary", and attach it to a first mate message or a task.
  const WORDS = "Why does this card offer no merge button?";

  it("serves screenshot with screens, and takes no picture for a service that may not read", async () => {
    const connector = await connected(["screens"]);
    const listed = JSON.parse(await connector.handle("kiosk", rpc(3, "tools/list")));
    expect(listed.result.tools.map((tool: { name: string }) => tool.name)).toContain("screenshot");
    screens.shown(ownWindow(), undefined, { screen: "window-office", card: null, visible: true });

    const refused = await pictured(connector, { screen: "window-office" });

    expect(refused).toMatchObject({ error: true, images: [] });
    expect(refused.text).toContain("kiosk was not allowed to read");
    expect(log).toEqual([]);
  });

  it("answers the picture as an image beside the screen, its computer and its front card", async () => {
    const connector = await connected(["screens", "read"]);
    screens.shown(ownWindow(), undefined, {
      screen: "window-office",
      card: "card-release",
      visible: true,
    });

    const taken = await pictured(connector, { screen: "window-office" });

    expect(taken.error).toBe(false);
    expect(JSON.parse(taken.text)).toEqual({
      screen: "window-office",
      on: "Office Mac mini",
      kind: "window",
      visible: true,
      card: { id: "card-release", title: "Choose the release window" },
      picture: {
        mime_type: "image/png",
        width: 1600,
        height: 1000,
        taken_at: new Date(1_797_000_000_000).toISOString(),
      },
    });
    expect(taken.images).toEqual([{ type: "image", data: DRAWN.data, mimeType: "image/png" }]);
  });

  it("takes the screen on view on a computer named by either of its names in any case, and lists the computers up for a name it lacks", async () => {
    const connector = await connected(["screens", "read"]);
    screens.shown(ownWindow(), undefined, { screen: "window-back", card: null, visible: false });
    screens.shown(ownWindow(), undefined, { screen: "window-front", card: null, visible: true });
    screens.shown(phone, "dev-phone", { screen: "phone-a", card: null, visible: true });

    const taken = await pictured(connector, { screen: "office mac MINI" });
    expect(JSON.parse(taken.text).screen).toBe("window-front");
    const byOwnName = await pictured(connector, { screen: "Office-Mini" });
    expect(JSON.parse(byOwnName.text).screen).toBe("window-front");

    const missing = await pictured(connector, { screen: "Kitchen iPad" });
    expect(missing.error).toBe(true);
    expect(missing.text).toBe(
      "No screen Kitchen iPad; screens lists the screens up now, on Office Mac mini, Field iPhone",
    );
  });

  it("sends the same picture with words to the first mate, about the card the screen shows", async () => {
    const connector = await connected(["screens", "read", "talk"]);
    screens.shown(ownWindow(), undefined, {
      screen: "window-office",
      card: "card-release",
      visible: true,
    });

    const taken = await pictured(connector, {
      screen: "window-office",
      words: WORDS,
      wait_seconds: 0,
    });

    const sent = {
      text: WORDS,
      images: [{ mimeType: "image/png", data: DRAWN.data, name: "Office Mac mini screen.png" }],
      visibleCardId: "card-release",
    };
    expect(log).toEqual(["picture taken", `converse ${JSON.stringify(sent)}`]);
    expect(JSON.parse(taken.text).sent).toEqual({
      sent: "yes",
      message: "ask-1",
      reply: "Looking at it now.",
      cards: [],
    });
    expect(taken.images).toEqual([{ type: "image", data: DRAWN.data, mimeType: "image/png" }]);
  });

  it("refuses words from a service that may not talk, before any picture is taken", async () => {
    const connector = await connected(["screens", "read"]);
    screens.shown(ownWindow(), undefined, { screen: "window-office", card: null, visible: true });

    const refused = await pictured(connector, { screen: "window-office", words: WORDS });

    expect(refused.error).toBe(true);
    expect(refused.text).toContain("kiosk was not allowed to talk");
    expect(log).toEqual([]);
  });

  it("steers a task's crewmate with the words and the same picture, and says when the steer is refused", async () => {
    const connector = await connected(["screens", "read", "talk"]);
    screens.shown(ownWindow(), undefined, { screen: "window-office", card: null, visible: true });
    const image = { mimeType: "image/png", data: DRAWN.data, name: "Office Mac mini screen.png" };

    const steered = await pictured(connector, {
      screen: "window-office",
      words: WORDS,
      to: "FORK-12",
    });
    expect(JSON.parse(steered.text).sent).toEqual({ task: "FORK-12", steered: "yes" });
    expect(log).toEqual([
      "picture taken",
      `steer ${JSON.stringify(["task-12", WORDS, { images: [image] }])}`,
    ]);

    steerAnswer = { ok: false, text: "FORK-12 is not running." };
    const refused = await pictured(connector, {
      screen: "window-office",
      words: WORDS,
      to: "FORK-12",
    });
    expect(JSON.parse(refused.text).sent).toEqual({
      task: "FORK-12",
      steered: "no",
      why: "FORK-12 is not running.",
    });
    expect(refused.images).toHaveLength(1);

    log = [];
    const unknown = await pictured(connector, {
      screen: "window-office",
      words: WORDS,
      to: "FORK-99",
    });
    expect(unknown.error).toBe(true);
    expect(log).toEqual([]);
  });
});

/**
 * Filed when FORK-862 merged: screens takes include {"screenshot": true} and
 * answers each screen's picture in the same call as its card, the captain's
 * "one single call that has a bit of flexibility".
 */
describe("each screen's picture in the same screens call as its card", () => {
  /** The second window's drawing, its own colour, so a picture answered for the wrong row shows. */
  const BACK = { ...solidPng(200, 60, 30), width: 1200, height: 800 };
  const screensWith = (connector: Connector, args: unknown) => pictured(connector, args, "screens");

  it("answers every picture after the list, each row naming its own image, and says why a phone has none", async () => {
    const connector = await connected(["screens", "read"]);
    screens.shown(ownWindow(), undefined, {
      screen: "window-front",
      card: "card-release",
      visible: true,
    });
    screens.shown(ownWindow(BACK), undefined, {
      screen: "window-back",
      card: "card-migration",
      visible: false,
    });
    screens.shown(phone, "dev-phone", { screen: "phone-a", card: "card-release", visible: true });

    const answer = await screensWith(connector, { include: { screenshot: true } });

    expect(answer.error).toBe(false);
    const rows = JSON.parse(answer.text).screens as {
      screen: string;
      picture: { image?: number; not_taken?: string };
    }[];
    const imageOf = (screen: string) => {
      const at = rows.find((row) => row.screen === screen)?.picture.image;
      return at === undefined ? undefined : answer.images[at - 1];
    };
    expect(imageOf("window-front")).toEqual({
      type: "image",
      data: DRAWN.data,
      mimeType: "image/png",
    });
    expect(imageOf("window-back")).toEqual({
      type: "image",
      data: BACK.data,
      mimeType: "image/png",
    });
    expect(rows.find((row) => row.screen === "window-back")?.picture).toEqual({
      image: expect.any(Number),
      mime_type: "image/png",
      width: 1200,
      height: 800,
      taken_at: new Date(1_797_000_000_000).toISOString(),
    });
    expect(rows.find((row) => row.screen === "phone-a")?.picture).toEqual({
      not_taken: SCREEN_PICTURE_WORDS.phone("Field iPhone"),
    });
    expect(answer.images).toHaveLength(2);
  });

  it("answers one computer's screen, its whole card and its picture alone in one call", async () => {
    const connector = await connected(["screens", "read"]);
    screens.shown(ownWindow(), undefined, {
      screen: "window-a",
      card: "card-migration",
      visible: true,
    });
    screens.shown(phone, "dev-phone", { screen: "phone-a", card: "card-release", visible: true });

    const answer = await screensWith(connector, {
      machine: "office mac mini",
      include: { card: true, screenshot: true },
    });

    const [row, ...others] = JSON.parse(answer.text).screens;
    expect(others).toEqual([]);
    expect(row.screen).toBe("window-a");
    expect(row.card).toMatchObject({ id: "card-migration", words: PLAN_WORDS });
    expect(row.picture).toEqual({
      image: 1,
      mime_type: "image/png",
      width: 1600,
      height: 1000,
      taken_at: new Date(1_797_000_000_000).toISOString(),
    });
    expect(answer.images).toEqual([{ type: "image", data: DRAWN.data, mimeType: "image/png" }]);
  });

  // The review of this change: a picture waits up to 10 seconds, and a revision read after it
  // would mark a change made meanwhile as read, so a program's next after would never hear it.
  it("answers the revision its list was read at, so a screen that changes while its picture is taken is heard after it", async () => {
    const connector = await connected(["screens", "read"]);
    const turning: BrowserViewer = {
      ...viewer(),
      picture: async () => {
        screens.shown(turning, undefined, {
          screen: "window-a",
          card: "card-deploy",
          visible: true,
        });
        return DRAWN;
      },
    };
    screens.shown(turning, undefined, { screen: "window-a", card: "card-release", visible: true });
    const listed = screens.revision();

    const read = JSON.parse((await screensWith(connector, { include: { screenshot: true } })).text);

    expect(read.screens[0].card.id).toBe("card-release");
    expect(read.revision).toBe(listed);
    expect(screens.revision()).toBeGreaterThan(listed);
  });

  it("takes no picture for a program not allowed to read cards", async () => {
    const connector = await connected(["screens"]);
    screens.shown(ownWindow(), undefined, { screen: "window-a", card: null, visible: true });

    const refused = await screensWith(connector, { include: { screenshot: true } });

    expect(refused).toMatchObject({ error: true, images: [] });
    expect(refused.text).toContain("kiosk was not allowed to read cards, which include screenshot");
    expect(log).toEqual([]);
  });

  it("takes no picture and adds none to the answer when the call does not ask for one", async () => {
    const connector = await connected(["screens", "read"]);
    screens.shown(ownWindow(), undefined, {
      screen: "window-a",
      card: "card-migration",
      visible: true,
    });

    for (const args of [{}, { include: { card: true } }]) {
      const answer = await screensWith(connector, args);
      expect(answer.images).toEqual([]);
      expect(JSON.parse(answer.text).screens[0]).not.toHaveProperty("picture");
    }
    expect(log).toEqual([]);
  });
});
