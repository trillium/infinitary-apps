import {
  LOG_CONVERSATION_PATH,
  LOG_HOST_PATH,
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
