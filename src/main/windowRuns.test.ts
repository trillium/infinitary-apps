import type { ViewWindows } from "@core/viewWindows";
import { windowRunChannels } from "@core/windowRunChannels";
import { WINDOW_RUN_WORDS, type WindowRunAsk, type WindowRunAsked } from "@shared/windowRun";
import { describe, expect, it } from "vitest";
import { askOf, type RunPage, WindowRuns } from "./windowRuns";

/**
 * A window command asked from outside goes to the shell page as one live
 * frame, and only that page's own answer, by the ask's id, resolves it.
 */
function page() {
  const sent: { channel: string; payload: WindowRunAsked }[] = [];
  const own: RunPage = {
    isDestroyed: () => false,
    send: (channel, payload) => sent.push({ channel, payload: payload as WindowRunAsked }),
  };
  return { own, sent };
}

describe("window commands asked of the shell page", () => {
  it("sends the ask to the page and resolves with the page's answer for that id", async () => {
    const { own, sent } = page();
    const runs = new WindowRuns({ page: () => own });
    const asked = runs.ask({ kind: "run", command: "settings.open" });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.channel).toBe("inf:keyboard:run-asked");
    expect(sent[0]?.payload.ask).toEqual({ kind: "run", command: "settings.open" });
    // An answer for another id, and one that is no answer, change nothing.
    runs.answered("other", { ran: false, message: "forged" });
    runs.answered(sent[0]?.payload.id ?? "", { ran: "yes" });
    runs.answered(sent[0]?.payload.id ?? "", { ran: true, message: "ran" });
    await expect(asked).resolves.toEqual({ ran: true, message: "ran" });
  });

  it("brings the window to the front before the ask only when the ask names front", async () => {
    const { own, sent } = page();
    const order: string[] = [];
    const runs = new WindowRuns({
      page: () => ({
        isDestroyed: own.isDestroyed,
        send: (channel, payload) => {
          order.push("sent");
          own.send(channel, payload);
        },
      }),
      front: () => order.push("front"),
      // The asks are never answered here, so none may time out into a rejection.
      wait: () => {},
    });
    void runs.ask({ kind: "run", command: "settings.open" });
    void runs.ask({ kind: "list" });
    expect(order).toEqual(["sent", "sent"]);
    void runs.ask({ kind: "run", command: "settings.open", front: true });
    expect(order).toEqual(["sent", "sent", "front", "sent"]);
    expect(sent).toHaveLength(3);
  });

  it("does not front a window that is not there to ask", async () => {
    let fronted = false;
    const runs = new WindowRuns({ page: () => undefined, front: () => (fronted = true) });
    await expect(
      runs.ask({ kind: "run", command: "settings.open", front: true }),
    ).rejects.toThrow();
    expect(fronted).toBe(false);
  });

  it("says there is no page to run it in when no window is open", async () => {
    const runs = new WindowRuns({ page: () => undefined });
    await expect(runs.ask({ kind: "list" })).rejects.toThrow(WINDOW_RUN_WORDS.noPage);
  });

  it("rejects an ask the page does not answer in time, and hears its late answer as nothing", async () => {
    const { own, sent } = page();
    let timeout: () => void = () => {};
    const runs = new WindowRuns({
      page: () => own,
      wait: (_ms, then) => {
        timeout = then;
      },
    });
    const asked = runs.ask({ kind: "run", command: "settings.open" });
    timeout();
    await expect(asked).rejects.toThrow(WINDOW_RUN_WORDS.noAnswer);
    runs.answered(sent[0]?.payload.id ?? "", { ran: true, message: "ran" });
  });
});

describe("window commands asked of a browser page", () => {
  it("sends the ask to the browser page alone, and a watching page takes only what moves or shows", async () => {
    const { own, sent } = page();
    const browser = page();
    const runs = new WindowRuns({
      page: () => own,
      browser: () => ({ page: browser.own, reach: "watch" }),
      wait: () => {},
    });
    const asked = runs.ask({ kind: "run", command: "cards.next", screen: "browser" });
    expect(sent).toEqual([]);
    expect(browser.sent).toHaveLength(1);
    runs.answered(browser.sent[0]?.payload.id ?? "", { ran: true, message: "ran" });
    await expect(asked).resolves.toEqual({ ran: true, message: "ran" });
    await expect(
      runs.ask({ kind: "run", command: "cards.done", screen: "browser" }),
    ).resolves.toEqual({ ran: false, message: WINDOW_RUN_WORDS.watchOnly("cards.done") });
    expect(browser.sent).toHaveLength(1);
  });

  // The review of the commands work: the window's refusal for a browser with no page must be one
  // the core reads as a closed screen, so `window run --on browser` answers why instead of failing.
  it("says Infinitary is not open on a browser when no page is connected, through the core", async () => {
    const { own } = page();
    const runs = new WindowRuns({ page: () => own, browser: () => undefined });
    // As ViewWindows does, the window's refusal reaches the core as an error with its words.
    const windows = {
      ask: async (_window: unknown, channel: string, args: unknown[]) => {
        const ask: WindowRunAsk =
          channel === "inf:window:run"
            ? { kind: "run", command: String(args[0]), screen: "browser" }
            : { kind: "list", screen: "browser" };
        try {
          return { result: await runs.ask(ask) };
        } catch (error) {
          throw new Error((error as Error).message);
        }
      },
    } as unknown as ViewWindows;
    const core = windowRunChannels(windows, { devices: () => [], ownName: () => "Studio" });
    expect(await core["inf:window:run"]("cards.next", false, "browser")).toEqual({
      ran: false,
      why: "closed",
      message: "Infinitary is not open on a browser.",
    });
    await expect(core["inf:window:commands"]("browser")).rejects.toThrow(
      "Infinitary is not open on a browser.",
    );
  });
});

// Source: FORK-1806 part page-screens: a run names one page, or one window, by its screen id.
describe("window commands asked of one screen by its id", () => {
  it("sends a page's run to that page alone, and a watching page still takes only what moves or shows", async () => {
    const { own, sent } = page();
    const first = page();
    const second = page();
    const runs = new WindowRuns({
      page: () => own,
      browser: (id) =>
        id === "page-one"
          ? { page: first.own, reach: "watch" }
          : id === "page-two"
            ? { page: second.own, reach: "full" }
            : undefined,
      wait: () => {},
    });
    void runs.ask({ kind: "run", command: "cards.next", screen: "page-two" });
    expect(second.sent).toHaveLength(1);
    expect(first.sent).toEqual([]);
    expect(sent).toEqual([]);
    await expect(
      runs.ask({ kind: "run", command: "cards.done", screen: "page-one" }),
    ).resolves.toEqual({ ran: false, message: WINDOW_RUN_WORDS.watchOnly("cards.done") });
    await expect(runs.ask({ kind: "list", screen: "page-gone" })).rejects.toThrow(
      WINDOW_RUN_WORDS.noBrowser,
    );
  });

  it("sends a window's run to the window that reported that id, never the focused one, and fronts that window", async () => {
    const focused = page();
    const other = page();
    const fronted: (unknown | undefined)[] = [];
    const runs = new WindowRuns({
      page: () => focused.own,
      windowPage: (screen) => (screen === "window-b" ? other.own : undefined),
      front: (window) => fronted.push(window),
      wait: () => {},
    });
    void runs.ask({ kind: "run", command: "cards.next", screen: "window-b", front: true });
    expect(other.sent).toHaveLength(1);
    expect(focused.sent).toEqual([]);
    expect(fronted).toEqual([other.own]);
    await expect(runs.ask({ kind: "list", screen: "window-gone" })).rejects.toThrow(
      WINDOW_RUN_WORDS.noPage,
    );
  });

  it("reads a page's or a window's id in the ask's words, and no other word but the browser", () => {
    expect(askOf("inf:window:run", ["cards.next", false, "page-a"])).toMatchObject({
      screen: "page-a",
    });
    expect(askOf("inf:window:commands", ["window-a"])).toEqual({
      kind: "list",
      screen: "window-a",
    });
    expect(askOf("inf:window:run", ["cards.next", false, "here"])).not.toHaveProperty("screen");
    expect(askOf("inf:window:run", ["cards.next", false, "Mini"])).not.toHaveProperty("screen");
  });
});

// Source: FORK-1806 part screen-moves: a watching page takes all four moves, since they change nothing.
describe("screen moves asked of a watching page", () => {
  it("sends each move to the page, where a press stays refused", async () => {
    const browser = page();
    const runs = new WindowRuns({
      page: () => page().own,
      browser: () => ({ page: browser.own, reach: "watch" }),
      wait: () => {},
    });
    for (const command of ["screen.show", "screen.place", "screen.scroll"]) {
      const asked = runs.ask({
        kind: "run",
        command,
        screen: "page-a",
        target: '{"move":"place"}',
      });
      runs.answered(browser.sent.at(-1)?.payload.id ?? "", { ran: true, message: "ran" });
      await expect(asked).resolves.toEqual({ ran: true, message: "ran" });
    }
    expect(browser.sent).toHaveLength(3);
    await expect(
      runs.ask({ kind: "run", command: "cards.done", screen: "page-a" }),
    ).resolves.toMatchObject({ ran: false });
  });
});
