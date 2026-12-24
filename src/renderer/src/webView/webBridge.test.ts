import {
  WEB_VIEW_NO_LINK_WORDS,
  WEB_VIEW_REFUSED_WORDS,
  WEB_VIEW_SOCKET_PATH,
} from "@shared/webView";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connectWebBridge, installWebBridge, openInThisBrowser } from "./webBridge";

/**
 * INA-441's plan, part web-view-sign-in: a page's Open link opens the
 * address in the page's own browser, in a new tab, from the press itself.
 */
describe("a page opening an address in its own browser", () => {
  const open = vi.fn();
  beforeEach(() => {
    open.mockReset();
    vi.stubGlobal("window", { open });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("opens an https address in a new tab and cuts the tab's handle back to the page", () => {
    const tab = { opener: "the page" } as unknown as Window;
    open.mockReturnValue(tab);
    const page =
      "https://claude.com/cai/oauth/authorize?code=true&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback";
    expect(openInThisBrowser(page)).toEqual({ ok: true });
    expect(open).toHaveBeenCalledWith(page, "_blank");
    expect(tab.opener).toBeNull();
  });

  it("refuses an address the window refuses, and opens nothing", () => {
    for (const refused of ["javascript:alert(1)", "file:///etc/passwd", "http://example.com/"])
      expect(openInThisBrowser(refused)).toEqual({ ok: false, refused: true });
    expect(open).not.toHaveBeenCalled();
  });

  // FORK-712: the captain asked that a computer's address such as macbook:4380/card-layouts/
  // in a card open with no agent work; a page opens it in its own browser for one of the
  // person's computers alone, as the window's card links read them.
  it("opens one of the person's computers by its short name, and refuses a name it does not hold", () => {
    open.mockReturnValue({ opener: {} });
    const computers = new Set(["macbook", "mini1"]);
    expect(openInThisBrowser("http://macbook:4380/card-layouts/", computers)).toEqual({ ok: true });
    expect(open).toHaveBeenCalledWith("http://macbook:4380/card-layouts/", "_blank");
    open.mockClear();
    expect(openInThisBrowser("http://buildbox:8300/", computers)).toEqual({
      ok: false,
      refused: true,
    });
    expect(openInThisBrowser("http://macbook:4380/card-layouts/")).toEqual({
      ok: false,
      refused: true,
    });
    expect(open).not.toHaveBeenCalled();
  });

  it("throws when the browser blocks the tab, so the sign-in step that asked can say so", () => {
    open.mockReturnValue(null);
    expect(() => openInThisBrowser("https://claude.com/x")).toThrow("did not open a new tab");
  });
});

/** A socket stand-in: a test opens it, answers it, or closes it with a code, as the Mac would. */
class FakeSocket {
  static OPEN = 1;
  static instances: FakeSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((message: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.instances.push(this);
  }
  send(data: string): void {
    this.sent.push(data);
  }
  close(): void {}
}

// Source: FORK-738's plan for the page with no key: it says hello with no token, connects once,
// and shows the no-link words when the Mac refuses it.
describe("a page with no link and no key", () => {
  const root = { textContent: "" };
  beforeEach(() => {
    FakeSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeSocket);
    vi.stubGlobal("location", {
      hash: "",
      host: "ultra:47624",
      protocol: "http:",
      reload: vi.fn(),
    });
    vi.stubGlobal("document", { getElementById: () => root });
    vi.stubGlobal("window", { addEventListener: vi.fn(), removeEventListener: vi.fn() });
    root.textContent = "";
  });
  afterEach(() => vi.unstubAllGlobals());

  it("says hello with no token, and shows the no-link words when the Mac refuses it", async () => {
    const page = installWebBridge();
    const socket = FakeSocket.instances[0] as FakeSocket;
    expect(socket.url).toBe(`ws://ultra:47624${WEB_VIEW_SOCKET_PATH}`);
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
    expect(JSON.parse(socket.sent[0] as string)).toEqual({ kind: "hello" });
    socket.onclose?.({ code: 4401 });
    expect(await page).toBe(false);
    expect(root.textContent).toBe(WEB_VIEW_NO_LINK_WORDS);
  });

  it("connects with no token when the Mac lets the device in", async () => {
    const connected = connectWebBridge(null);
    const socket = FakeSocket.instances[0] as FakeSocket;
    socket.readyState = FakeSocket.OPEN;
    socket.onopen?.();
    expect(JSON.parse(socket.sent[0] as string)).toEqual({ kind: "hello" });
    socket.onmessage?.({ data: JSON.stringify({ kind: "welcome" }) });
    await expect(connected).resolves.toBeDefined();
  });
});

// Source: FORK-804's finding on a stale key: a kept token the Mac refuses is tried once with no key.
describe("a page with a key the Mac refuses", () => {
  const root = { textContent: "" };
  const KEPT = "infinitary-web-view-token";
  let stored: Map<string, string>;
  beforeEach(() => {
    FakeSocket.instances = [];
    stored = new Map([[KEPT, "stale"]]);
    vi.stubGlobal("WebSocket", FakeSocket);
    vi.stubGlobal("location", {
      hash: "",
      host: "ultra:47624",
      protocol: "http:",
      pathname: "/",
      reload: vi.fn(),
    });
    vi.stubGlobal("history", { replaceState: vi.fn() });
    vi.stubGlobal("document", {
      getElementById: () => root,
      documentElement: { setAttribute: vi.fn() },
    });
    vi.stubGlobal("window", {
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      sessionStorage: {
        getItem: (key: string) => stored.get(key) ?? null,
        setItem: (key: string, value: string) => void stored.set(key, value),
        removeItem: (key: string) => void stored.delete(key),
      },
    });
    root.textContent = "";
  });
  afterEach(() => vi.unstubAllGlobals());

  it("tries no key once, and forgets the stale key when the Mac lets the device in", async () => {
    const page = installWebBridge();
    const refused = FakeSocket.instances[0] as FakeSocket;
    refused.readyState = FakeSocket.OPEN;
    refused.onopen?.();
    expect(JSON.parse(refused.sent[0] as string)).toEqual({ kind: "hello", token: "stale" });
    refused.onclose?.({ code: 4401 });
    await vi.waitFor(() => expect(FakeSocket.instances.length).toBe(2));
    const retried = FakeSocket.instances[1] as FakeSocket;
    retried.readyState = FakeSocket.OPEN;
    retried.onopen?.();
    expect(JSON.parse(retried.sent[0] as string)).toEqual({ kind: "hello" });
    retried.onmessage?.({ data: JSON.stringify({ kind: "welcome" }) });
    expect(await page).toBe(true);
    expect(stored.has(KEPT)).toBe(false);
  });

  it("shows the refused words when no key is admitted either", async () => {
    const page = installWebBridge();
    const refused = FakeSocket.instances[0] as FakeSocket;
    refused.readyState = FakeSocket.OPEN;
    refused.onopen?.();
    refused.onclose?.({ code: 4401 });
    await vi.waitFor(() => expect(FakeSocket.instances.length).toBe(2));
    (FakeSocket.instances[1] as FakeSocket).onclose?.({ code: 4401 });
    expect(await page).toBe(false);
    expect(root.textContent).toBe(WEB_VIEW_REFUSED_WORDS);
    expect(stored.has(KEPT)).toBe(false);
  });
});
