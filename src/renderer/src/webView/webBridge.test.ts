import { WEB_VIEW_NO_LINK_WORDS, WEB_VIEW_SOCKET_PATH } from "@shared/webView";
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
