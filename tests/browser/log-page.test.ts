import {
  LOG_CONVERSATION_PATH,
  LOG_HOST_PATH,
  LOG_PASS_PATH,
  type LogConversationAnswer,
  type LogHostAnswer,
} from "@shared/logLinks";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import page from "../../src/renderer/log.html?raw";
import {
  LOG_KEY_STORAGE,
  LOG_POLL_MS,
  startLogPage,
  takeKey,
} from "../../src/renderer/src/logPage/page";

// FORK-732, the captain's ask to read the first mate's log in a web page: the page keeps the
// key out of the address bar, sends it only as a bearer, forgets it on a 401, and is
// driven by the keys 1, 2, / and End.

const KEY = "k".repeat(32);

function answer(n: number): LogConversationAnswer {
  return {
    entries: Array.from({ length: n }, (_, i) => ({
      n: i,
      id: `e${i}`,
      at: 1_700_000_000_000 + i,
      kind: i % 2 ? "assistant" : "user",
      text: `entry ${i}`,
    })),
    cursor: null,
    total: n,
    live: false,
  };
}

function store(initial: Record<string, string> = {}) {
  const held = new Map(Object.entries(initial));
  return {
    held,
    getItem: (k: string) => held.get(k) ?? null,
    setItem: (k: string, v: string) => void held.set(k, v),
    removeItem: (k: string) => void held.delete(k),
  };
}

const respond = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

let running: { stop: () => void } | null = null;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  document.body.innerHTML =
    /<body>([\s\S]*)<\/body>/.exec(page)?.[1]?.replace(/<script[\s\S]*?<\/script>/, "") ?? "";
});
afterEach(() => {
  running?.stop();
  running = null;
  vi.useRealTimers();
});

function start(options: {
  storage: ReturnType<typeof store>;
  hash?: string;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
}) {
  const replaced: string[] = [];
  running = startLogPage({
    doc: document,
    storage: options.storage,
    fetch: ((url: string, init: RequestInit) => options.fetch(String(url), init)) as typeof fetch,
    history: { replaceState: (_s, _t, url) => void replaced.push(String(url)) },
    location: { hash: options.hash ?? "", pathname: "/log", search: "" },
  });
  return replaced;
}

const rows = () => document.querySelectorAll("#log-rows > li");
// A response body reads on real turns of the event loop, which the fake timers do not run.
const turn = () =>
  new Promise<void>((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => resolve();
    channel.port2.postMessage(0);
  });
const settle = async () => {
  for (let i = 0; i < 8; i++) await turn();
};
const later = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
  await settle();
};

describe("the log page", () => {
  it("takes the key out of the address and keeps it in storage", () => {
    const storage = store();
    const replaced: string[] = [];
    const found = takeKey({
      storage,
      history: { replaceState: (_s, _t, url) => void replaced.push(String(url)) },
      location: { hash: `#key=${KEY}`, pathname: "/log", search: "" },
    });
    expect(found).toBe(KEY);
    expect(storage.held.get(LOG_KEY_STORAGE)).toBe(KEY);
    expect(replaced).toEqual(["/log"]);
  });

  it("sends the key only as a bearer header, and draws what it reads, newest at the bottom", async () => {
    const seen: { url: string; auth: string | null }[] = [];
    start({
      storage: store({ [LOG_KEY_STORAGE]: KEY }),
      fetch: async (url, init) => {
        seen.push({ url, auth: new Headers(init.headers).get("authorization") });
        return respond(200, answer(3));
      },
    });
    await settle();
    expect(seen[0]?.url.startsWith(LOG_CONVERSATION_PATH)).toBe(true);
    expect(seen[0]?.url).not.toContain(KEY);
    expect(seen[0]?.auth).toBe(`Bearer ${KEY}`);
    expect([...rows()].map((row) => row.querySelector("pre")?.textContent?.trim())).toEqual([
      "entry 0",
      "entry 1",
      "entry 2",
    ]);
  });

  it("forgets the key on a 401 and asks for nothing more", async () => {
    const storage = store({ [LOG_KEY_STORAGE]: KEY });
    const asked: string[] = [];
    start({
      storage,
      fetch: async (url) => {
        asked.push(url);
        return respond(401);
      },
    });
    await settle();
    expect(storage.held.has(LOG_KEY_STORAGE)).toBe(false);
    expect(document.querySelector("#log-message")?.hasAttribute("hidden")).toBe(false);
    await later(LOG_POLL_MS * 3);
    expect(asked).toHaveLength(1);
  });

  // The captain refused making links by hand, so a device with none is first told to ask.
  it("tells a device with no link to ask for the log first, and asks the server nothing", async () => {
    const asked: string[] = [];
    start({
      storage: store(),
      fetch: async (url) => {
        asked.push(url);
        return respond(401);
      },
    });
    await settle();
    const message = document.querySelector<HTMLElement>("#log-message");
    expect(message?.hidden).toBe(false);
    expect(message?.textContent).toContain("Ask your first mate to open the log on this device");
    expect(asked).toEqual([]);
  });

  it("leaves the rows alone when a poll brings nothing new, and adds what is new", async () => {
    let count = 2;
    start({
      storage: store({ [LOG_KEY_STORAGE]: KEY }),
      fetch: async () => respond(200, answer(count)),
    });
    await settle();
    const first = rows()[0];
    await later(LOG_POLL_MS);
    expect(rows()[0]).toBe(first);
    count = 3;
    await later(LOG_POLL_MS);
    expect(rows()).toHaveLength(3);
  });

  it("switches tabs with 1 and 2, focuses the filter with /, and filters rows", async () => {
    const hosts: string[] = [];
    start({
      storage: store({ [LOG_KEY_STORAGE]: KEY }),
      fetch: async (url) => {
        if (url.startsWith(LOG_HOST_PATH)) {
          hosts.push(url);
          const body: LogHostAnswer = {
            lines: ["[crew] alpha", "[crew] beta"],
            note: null,
            truncated: false,
          };
          return respond(200, body);
        }
        return respond(200, answer(2));
      },
    });
    await settle();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "2" }));
    await settle();
    expect(hosts[0]).toContain("timing=0");
    expect(document.querySelector("#tab-host")?.getAttribute("aria-selected")).toBe("true");
    expect(rows()).toHaveLength(2);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "/" }));
    const filter = document.querySelector<HTMLInputElement>("#log-filter");
    expect(document.activeElement).toBe(filter);
    if (filter) {
      filter.value = "beta";
      filter.dispatchEvent(new Event("input"));
    }
    expect(rows()).toHaveLength(1);
    filter?.blur();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "1" }));
    await settle();
    expect(document.querySelector("#tab-conversation")?.getAttribute("aria-selected")).toBe("true");
  });

  // Intent: the captain's ask that a device get its own log link with nothing to copy: the page
  // swaps the one-time pass its address carried, and its browser keeps the key.
  describe("opened with a one-time pass", () => {
    const PASS = "p".repeat(32);
    const opened = (
      answerPass: () => Response | Promise<Response>,
      initial: Record<string, string> = {},
    ) => {
      const storage = store(initial);
      const asked: { path: string; method: string; auth: string | null }[] = [];
      const replaced = start({
        storage,
        hash: `#open=${PASS}`,
        fetch: async (url, init) => {
          const path = url.split("?")[0] ?? "";
          asked.push({
            path,
            method: init.method ?? "GET",
            auth: new Headers(init.headers).get("authorization"),
          });
          return path === LOG_PASS_PATH ? answerPass() : respond(200, answer(2));
        },
      });
      return { storage, asked, replaced };
    };
    const message = () => document.querySelector<HTMLElement>("#log-message");
    let hidden = false;
    beforeEach(() => {
      hidden = false;
      Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    });
    afterEach(() => {
      Reflect.deleteProperty(document, "hidden");
    });

    it("takes the pass out of the address, keeps the key it swapped it for and reads the log", async () => {
      const { storage, asked, replaced } = opened(() => respond(200, { key: KEY }));
      await settle();
      expect(replaced).toEqual(["/log"]);
      expect(asked.slice(0, 2)).toEqual([
        { path: LOG_PASS_PATH, method: "POST", auth: `Bearer ${PASS}` },
        { path: LOG_CONVERSATION_PATH, method: "GET", auth: `Bearer ${KEY}` },
      ]);
      expect([...storage.held]).toEqual([[LOG_KEY_STORAGE, KEY]]);
      expect(rows()).toHaveLength(2);
    });

    it("swaps and reads once behind another tab, then waits to be looked at", async () => {
      hidden = true;
      const { storage, asked } = opened(() => respond(200, { key: KEY }));
      await settle();
      await later(LOG_POLL_MS * 3);
      expect(storage.held.get(LOG_KEY_STORAGE)).toBe(KEY);
      expect(asked.map((one) => one.path)).toEqual([LOG_PASS_PATH, LOG_CONVERSATION_PATH]);
    });

    it("presents the pass once when the tab is shown while the swap is under way", async () => {
      let release = (_: Response) => {};
      const { asked } = opened(
        () =>
          new Promise<Response>((resolve) => {
            release = resolve;
          }),
      );
      await settle();
      document.dispatchEvent(new Event("visibilitychange"));
      await settle();
      release(respond(200, { key: KEY }));
      await settle();
      expect(asked.filter((one) => one.path === LOG_PASS_PATH)).toHaveLength(1);
      expect(rows()).toHaveLength(2);
    });

    it("tries again after a lost connection", async () => {
      let tries = 0;
      const { storage } = opened(() => {
        tries++;
        if (tries === 1) throw new TypeError("Failed to fetch");
        return respond(200, { key: KEY });
      });
      await settle();
      expect(message()?.hidden).toBe(true);
      await later(LOG_POLL_MS);
      expect(storage.held.get(LOG_KEY_STORAGE)).toBe(KEY);
      expect(rows()).toHaveLength(2);
    });

    it("says a used pass opens nothing, and how to open the log again", async () => {
      const { storage, asked } = opened(() => respond(401));
      await settle();
      expect(message()?.hidden).toBe(false);
      expect(message()?.textContent).toContain("Ask your first mate to open the log again");
      expect(storage.held.size).toBe(0);
      await later(LOG_POLL_MS * 3);
      expect(asked).toHaveLength(1);
    });

    it("reads on with the link this browser already has when the pass was used", async () => {
      const { storage } = opened(() => respond(401), { [LOG_KEY_STORAGE]: KEY });
      await settle();
      expect(storage.held.get(LOG_KEY_STORAGE)).toBe(KEY);
      expect(rows()).toHaveLength(2);
    });
  });

  it("jumps to the newest with End", async () => {
    start({
      storage: store({ [LOG_KEY_STORAGE]: KEY }),
      fetch: async () => respond(200, answer(200)),
    });
    await settle();
    const scroll = document.querySelector<HTMLElement>("#log-scroll");
    if (scroll) {
      scroll.style.cssText = "height:100px;overflow:auto";
      scroll.scrollTop = 0;
    }
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "End" }));
    expect(scroll?.scrollTop).toBeGreaterThan(0);
  });
  it("keeps one poll loop when a tab is switched while a read is pending", async () => {
    let reads = 0;
    const held: (() => void)[] = [];
    start({
      storage: store({ [LOG_KEY_STORAGE]: KEY }),
      fetch: (url) => {
        reads++;
        if (reads > 1 && reads <= 3)
          return new Promise<Response>((resolve) =>
            held.push(() =>
              resolve(respond(200, url.includes("host") ? { lines: [], note: null } : answer(1))),
            ),
          );
        return Promise.resolve(
          respond(200, url.includes("host") ? { lines: [], note: null } : answer(1)),
        );
      },
    });
    await settle();
    // Two switches while reads are held open, then both answers arrive.
    await later(LOG_POLL_MS);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "2" }));
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "1" }));
    for (const release of held) release();
    await settle();
    const before = reads;
    for (let i = 0; i < 4; i++) await later(LOG_POLL_MS);
    // One loop reads once per interval; stale loops would add one read each.
    expect(reads - before).toBe(4);
  });
});
