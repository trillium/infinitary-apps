import type { HandoverOffer } from "@shared/actions";
import { WINDOW_ASK_WORDS } from "@shared/windowAsks";
import { WINDOW_RUN_WORDS } from "@shared/windowRun";
import type { WordsPassed } from "@shared/wordsAuthority";
import { describe, expect, it } from "vitest";
import { LOCAL_CLIENT } from "../connection/connection";
import type { ViewWindows } from "../viewWindows";
import { type OpenWindow, openWindowOn } from "../windowRunChannels";
import { arriveOnWords } from "./arriveOnWords";

// Intent: FORK-737 part 1 - a step asked for in words opens in the one window they spoke from, and the answer names the real screen.
const offer: HandoverOffer = {
  cardId: "app-device-invite",
  title: "Make a link to add a computer",
  paragraphs: [],
  label: "Open Settings",
  decline: "Not now",
  arrival: { section: "devices" },
};
const words = (place?: WordsPassed["place"]): WordsPassed => ({
  words: "add my laptop",
  from: "turn",
  screen: { kind: "window" },
  ...(place ? { place } : {}),
});

function setup(answer: Awaited<ReturnType<OpenWindow>>) {
  const asked: { deviceId: string; name: string }[] = [];
  const filed: { title: string }[] = [];
  const said: { type: string; text?: string }[] = [];
  const host = {
    broadcast: (event: { type: string; text?: string }) => said.push(event),
    openWindow: (async (device) => {
      asked.push(device);
      return answer;
    }) as OpenWindow,
    tasks: { capture: { fileOperation: (op: { title: string }) => filed.push(op) } } as never,
  };
  return { asked, filed, said, host };
}
const took = { ran: true, message: "ran" };
const facts = (place?: WordsPassed["place"]) => ({
  action: "device-invite" as const,
  words: words(place),
});

describe("arriveOnWords", () => {
  it("asks the paired computer's own window and files one line naming it", async () => {
    const { asked, filed, said, host } = setup(took);
    const done = await arriveOnWords(
      host,
      "devices",
      offer,
      facts({ name: "Mac mini", deviceId: "mini-7" }),
    );
    expect(done).toEqual({ opened: true, device: "Mac mini" });
    expect(asked).toEqual([{ deviceId: "mini-7", name: "Mac mini" }]);
    expect(filed).toHaveLength(1);
    expect(filed[0]?.title).toContain("from the window on Mac mini");
    expect(filed[0]?.title).toContain("opened Make a link to add a computer on Mac mini");
    // Activity reads the broadcast line, not the operation row.
    expect(said).toEqual([{ type: "personalized", text: filed[0]?.title, actor: "firstmate" }]);
  });

  it("opens this computer's window for a phone and says the phone opened nothing", async () => {
    const { asked, filed, host } = setup(took);
    const done = await arriveOnWords(
      host,
      "devices",
      offer,
      facts({ name: "iPhone", phone: true }),
    );
    expect(asked).toEqual([{ deviceId: LOCAL_CLIENT, name: "this computer" }]);
    expect(done).toMatchObject({ opened: true, device: "this computer" });
    expect(done.opened && done.note).toContain("they spoke from iPhone");
    expect(filed[0]?.title).toContain("on this computer");
  });

  it("opens this computer's window for words that keep no screen, and says so", async () => {
    const { host } = setup(took);
    const done = await arriveOnWords(host, "devices", offer, facts());
    expect(done.opened && done.note).toContain("keeps no screen");
  });

  it("files nothing when no window was there", async () => {
    const { filed, host } = setup({ ran: false, why: "closed", message: "Not open." });
    expect(await arriveOnWords(host, "devices", offer, facts())).toEqual({
      opened: false,
      message: "Not open.",
    });
    expect(filed).toEqual([]);
  });

  it.each([
    ["the page's own five-second limit", WINDOW_RUN_WORDS.noAnswer],
    ["the 30-second ask limit", WINDOW_ASK_WORDS.noAnswer("this computer")],
    ["an answer the window sent broken", WINDOW_ASK_WORDS.badAnswer("this computer")],
  ])("marks %s as unknown through the real window ask, and files no card", async (_name, words) => {
    const filed: { title: string }[] = [];
    const host = {
      openWindow: openWindowOn({
        ask: () => Promise.reject(new Error(words)),
      } as unknown as ViewWindows),
      tasks: { capture: { fileOperation: (op: { title: string }) => filed.push(op) } } as never,
      broadcast: () => {},
    };
    expect(await arriveOnWords(host, "devices", offer, facts())).toMatchObject({
      opened: false,
      unknown: true,
    });
    expect(filed).toEqual([]);
  });

  it("reports a window's own refusal as nothing run", async () => {
    const { host } = setup({ ran: false, message: "That page is already open." });
    const done = await arriveOnWords(host, "devices", offer, facts());
    expect(done).toEqual({ opened: false, message: "That page is already open." });
  });

  it("says no window is connected when the seat has none to ask", async () => {
    const done = await arriveOnWords(
      { tasks: { capture: { fileOperation: () => {} } } as never, broadcast: () => {} },
      "devices",
      offer,
      facts(),
    );
    expect(done).toEqual({ opened: false, message: "No window is connected." });
  });
});
