import type { HandoverOffer } from "@shared/actions";
import type { ShellEffect } from "@shared/cards";
import { logLines } from "@shared/logActions";
import type { WordsPassed } from "@shared/wordsAuthority";
import { describe, expect, it, vi } from "vitest";
import { fakeCrewmate, fakeCrewTimersEachTest, setup } from "../../../tests/helpers/crewHarness";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { asAView } from "../askedFromAView";
import { LOCAL_CLIENT } from "../connection/connection";
import { type OpenWindow, UnknownScreen } from "../windowRunChannels";
import { LOG_TAKE_WAIT_MS, openLogCard, openLogOnWords, startHomeLog } from "./openLog";

fakeCrewTimersEachTest();

// Intent: the captain's ask that the log open on each of their devices without them making links:
// their words open it on a computer, one press opens it on the device that presses, and no link is
// made or shown any other way.
const devices = {
  list: () => [
    { id: "mb-1", name: "MacBook", system: "macos" },
    { id: "ip-1", name: "iPhone", system: "ios" },
  ],
  homeName: () => "Studio",
};
const ACTION = "open-log" as const;
const words = (place?: WordsPassed["place"]): { action: typeof ACTION; words: WordsPassed } => ({
  action: ACTION,
  words: {
    words: "find a way to do this for me",
    from: "turn",
    screen: { kind: "window" },
    ...(place ? { place } : {}),
  },
});
const passOf = (effect: unknown) =>
  ((effect as ShellEffect & { cardPage: { address: string } }).cardPage.address.split(
    "#open=",
  )[1] ?? "") as string;

function home(page: { at: string | null } = { at: "desk:47624" }) {
  const h = setup(fakeCrewmate());
  const log = startHomeLog({
    paths: { userData: scratchDir("open-log-") },
    host: { webViewPage: () => page.at },
    devices,
    homeName: devices.homeName,
    supervisor: h.supervisor,
  });
  const asked: { deviceId: string; effect: ShellEffect | null }[] = [];
  const filed: { id: string; title: string }[] = [];
  const recorded: [string, string][] = [];
  /** What the named window does with the address: a browser that loads the page swaps its pass. */
  const window = { answer: { ran: true, message: "ran" }, loads: true };
  const openWindow = (async (device, effect) => {
    asked.push({ deviceId: device.deviceId, effect });
    if (window.answer.ran && window.loads) log.passes.swap(passOf(effect));
    return window.answer;
  }) as OpenWindow;
  const open = (on: string | undefined, place?: WordsPassed["place"]) =>
    openLogOnWords(
      {
        openWindow,
        passes: log.passes,
        devices,
        tasks: {
          capture: {
            fileOperation: (op: { id: string; title: string }) => {
              filed.push(op);
              return { id: op.id };
            },
          },
        } as never,
        broadcast: () => {},
        recorded: (id: string, action: string) => recorded.push([id, action]),
      },
      on,
      words(place),
    );
  const names = () => log.links.view().links.map((link) => link.name);
  return { h, log, page, asked, filed, recorded, window, open, names };
}

describe("openLogOnWords", () => {
  it.each([
    ["the computer named", "macbook", undefined, "mb-1", "MacBook"],
    [
      "the computer they spoke from",
      undefined,
      { name: "MacBook", deviceId: "mb-1" },
      "mb-1",
      "MacBook",
    ],
    [
      "this computer by its name",
      "studio",
      { name: "iPhone", phone: true },
      LOCAL_CLIENT,
      "Studio",
    ],
    ["this computer when nothing names one", undefined, undefined, LOCAL_CLIENT, "Studio"],
  ] as const)(
    "opens on %s, whose browser then keeps a link",
    async (_what, on, place, id, name) => {
      const { asked, filed, names, open } = home();
      expect(await open(on, place as WordsPassed["place"])).toEqual({ opened: true, device: name });
      expect(asked).toEqual([
        {
          deviceId: id,
          effect: {
            kind: "open",
            target: "card-page",
            cardPage: { address: expect.stringMatching(/^http:\/\/desk:47624\/log#open=/) },
          },
        },
      ]);
      expect(names()).toEqual([name]);
      expect(filed).toHaveLength(1);
      expect(filed[0]?.title).toContain(`opened the log in the browser on ${name}`);
      expect(JSON.stringify(filed)).not.toContain(passOf(asked[0]?.effect));
    },
  );

  // Intent: FORK-894 - the log opened on the captain's words counts for their
  // message, so the answer check never reads it as nothing done after them.
  it("counts the opened log for the message by the operation it filed", async () => {
    const { filed, recorded, open } = home();
    await open("macbook");
    expect(filed).toHaveLength(1);
    expect(recorded).toEqual([[filed[0]?.id, "open-log"]]);
  });

  it("replaces the link the same computer had, and leaves another's", async () => {
    const { log, names, open } = home();
    await open("macbook");
    const first = log.links.view().links[0]?.id;
    await open("studio");
    await open("macbook");
    expect(names().sort()).toEqual(["MacBook", "Studio"]);
    expect(log.links.view().links.map((link) => link.id)).not.toContain(first);
  });

  it.each([
    ["iphone", undefined],
    ["phone:iPhone", undefined],
    [undefined, { name: "iPhone", phone: true as const }],
  ])("asks no window for a phone (%s), which opens a page only from a press", async (on, place) => {
    const { asked, names, open } = home();
    expect(await open(on, place)).toMatchObject({
      opened: false,
      message: expect.stringContaining("iPhone"),
    });
    expect(asked).toEqual([]);
    expect(names()).toEqual([]);
  });

  it("says no browser loaded the page, and that address then opens nothing", async () => {
    const { asked, filed, log, names, open, recorded, window } = home();
    window.loads = false;
    const waiting = open("macbook");
    await vi.advanceTimersByTimeAsync(LOG_TAKE_WAIT_MS);
    expect(await waiting).toMatchObject({
      opened: false,
      message: expect.stringContaining("no browser there loaded the page"),
    });
    expect(log.passes.swap(passOf(asked[0]?.effect))).toBeNull();
    expect(names()).toEqual([]);
    expect(filed).toEqual([]);
    expect(recorded).toEqual([]);
  });

  it("passes on why a window did not take it, and that address then opens nothing", async () => {
    const { asked, log, open, window } = home();
    window.answer = { ran: false, message: "Infinitary is not open on MacBook." };
    expect(await open("macbook")).toEqual({
      opened: false,
      message: "Infinitary is not open on MacBook.",
    });
    expect(log.passes.swap(passOf(asked[0]?.effect))).toBeNull();
  });

  it("refuses a name no connected device has, and a browser, which is no device", async () => {
    const { asked, open } = home();
    await expect(open("toaster")).rejects.toThrow(UnknownScreen);
    await expect(open("browser")).rejects.toThrow(UnknownScreen);
    expect(asked).toEqual([]);
  });
});

describe("the card's Open the log", () => {
  const offerFor = (page: string | null) =>
    logLines[ACTION].offer({}, { links: [], page }) as HandoverOffer;

  it("opens on the device that pressed, and its address rides that answer alone", async () => {
    const { h, log, names } = home();
    const card = openLogCard(offerFor("desk:47624"));
    h.supervisor.cards.hostCards.raiseHostCard(card);
    h.supervisor.cards.flushBroadcast();
    const pressed = asAView(() => h.supervisor.cardActions.act(card.id, "open-log", "chrome"), {
      view: "ip-1",
    });
    const pass = passOf(pressed.effect);
    expect(pass).toHaveLength(32);
    const key = log.passes.swap(pass)?.key ?? "";
    expect(names()).toEqual(["iPhone"]);
    await new Promise((turned) => setImmediate(turned));
    h.supervisor.cards.flushBroadcast();
    const sent = JSON.stringify(h.cardBroadcasts);
    expect(sent).toContain(card.id);
    expect(sent).not.toContain(pass);
    expect(sent).not.toContain(key);
  });

  it("refuses a press while the web view is off and stays up, so a later press opens it", () => {
    const { h, page } = home();
    const card = openLogCard(offerFor("desk:47624"));
    h.supervisor.cards.hostCards.raiseHostCard(card);
    page.at = null;
    expect(() => h.supervisor.cardActions.act(card.id, "open-log", "chrome")).toThrow("web view");
    expect(h.supervisor.cards.get(card.id)).toBeDefined();
    page.at = "desk:47624";
    expect(h.supervisor.cardActions.act(card.id, "open-log", "chrome").effect).toMatchObject({
      target: "card-page",
    });
  });

  it("is not offered while the web view is off, and no link is made", () => {
    expect(() => offerFor(null)).toThrow("Settings → General → Web view");
  });
});
