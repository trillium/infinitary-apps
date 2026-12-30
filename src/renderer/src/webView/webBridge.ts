import type { ComputerNames } from "@shared/linkify";
import { isAllowedOpenExternalUrl } from "@shared/openExternal";
import {
  WEB_VIEW_NO_LINK_WORDS,
  WEB_VIEW_REFUSED_WORDS,
  WEB_VIEW_SOCKET_PATH,
  WEB_VIEW_TOKEN_KEY,
  type WebViewReplyFrame,
  webViewReplyFrame,
} from "@shared/webView";
import type { FirstmateApi } from "@shared/windowApi";
import { type BridgeIpc, createApi } from "../../../preload/api";
import { type ClientLog, startClientLog } from "./clientLog";
import { pageComputerNames } from "./pageComputers";
import { markWebViewPage } from "./webViewPage";

/**
 * The window's API in a browser (docs/web-view.md): the preload's own
 * `createApi` over a WebSocket to the Mac that served this page, in place of
 * Electron's IPC. Every answer and push is read against the contract by the
 * same code the desktop window runs.
 */

type Handler = (event: unknown, raw: unknown) => void;

const RETRY_MS = 2000;

/**
 * Where a tab keeps the token the Mac welcomed: its session storage, which a
 * browser holds for this tab and this address alone and drops when the tab
 * closes. The token leaves the address once it is used and the link is shown
 * once a run, so without it a reload, the person's or the page's own after a
 * dropped connection, would find no token.
 */
const KEPT_TOKEN = "infinitary-web-view-token";

/** The token the address carries after `#`, which a browser sends nowhere. */
export function tokenFromAddress(hash: string): string | null {
  const value = new URLSearchParams(hash.replace(/^#/, "")).get(WEB_VIEW_TOKEN_KEY);
  return value && value.length > 0 ? value : null;
}

/** Whether the Mac refused the token, as against a connection that failed. */
function refusedToken(caught: unknown): boolean {
  return caught instanceof Error && caught.message === WEB_VIEW_REFUSED_WORDS;
}

/**
 * The tab's session storage, or none where the browser refuses the page
 * storage: reading `sessionStorage` itself throws there, and so can a write.
 */
const tabStorage = {
  read(): string | null {
    try {
      return window.sessionStorage.getItem(KEPT_TOKEN);
    } catch {
      return null;
    }
  },
  keep(token: string): void {
    try {
      window.sessionStorage.setItem(KEPT_TOKEN, token);
    } catch {
      // Nothing kept: a reload in this browser needs the link again.
    }
  },
  forget(): void {
    try {
      window.sessionStorage.removeItem(KEPT_TOKEN);
    } catch {
      // Nothing was kept.
    }
  },
};

/** A page with no link and no kept token says hello with no token: the Mac lets in a device its check admits. */
function openSocket(token: string | null): Promise<WebSocket> {
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`${scheme}//${location.host}${WEB_VIEW_SOCKET_PATH}`);
    socket.onopen = () =>
      socket.send(JSON.stringify(token === null ? { kind: "hello" } : { kind: "hello", token }));
    socket.onmessage = (message) => {
      try {
        const frame = webViewReplyFrame.parse(JSON.parse(String(message.data)));
        if (frame.kind === "welcome") resolve(socket);
      } catch {
        // Not a frame: the next one, or the close, says more.
      }
    };
    socket.onclose = (event) =>
      reject(new Error(event.code === 4401 ? WEB_VIEW_REFUSED_WORDS : "The connection closed."));
    socket.onerror = () => reject(new Error("The connection failed."));
  });
}

/** The first connection, tried again for a few seconds: the computer may still be starting. */
async function openWithRetries(token: string | null): Promise<WebSocket> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await openSocket(token);
    } catch (caught) {
      if (refusedToken(caught) || attempt >= 7) throw caught;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

/**
 * The first connection. A key the Mac refuses is tried once more with no key:
 * a device its check admits needs none, and a kept key may be an earlier run's.
 * Returns the token the connection used.
 */
async function firstSocket(
  token: string | null,
): Promise<{ socket: WebSocket; usedToken: string | null }> {
  try {
    return { socket: await openWithRetries(token), usedToken: token };
  } catch (caught) {
    if (token === null || !refusedToken(caught)) throw caught;
    return { socket: await openWithRetries(null), usedToken: null };
  }
}

/**
 * `inf:app:open-external` in a page: the address opens in this page's own
 * browser, in a new tab, never on the computer serving the page. It runs
 * before the request's first await, inside the press that made it, because
 * Mobile Safari blocks a tab opened after the press's gesture has passed.
 * One of the person's computers by its short name opens as the window's
 * card links read them.
 */
export function openInThisBrowser(
  url: unknown,
  computers: ComputerNames = pageComputerNames(),
): { ok: true } | { ok: false; refused: true } {
  if (typeof url !== "string" || !isAllowedOpenExternalUrl(url, computers))
    return { ok: false, refused: true };
  const tab = window.open(url, "_blank");
  // A tab the browser refused to open rejects. The home's own sign-in step then offers the address to copy; a computer's Open the link shows nothing.
  if (!tab)
    // i18n-exempt: read by the caller, which shows its own words
    throw new Error("The browser did not open a new tab.");
  // The opened page gets no handle back to this one, which holds the token.
  tab.opener = null;
  return { ok: true };
}

export async function connectWebBridge(
  givenToken: string | null,
  log?: ClientLog,
): Promise<BridgeIpc & { usedToken: string | null }> {
  const first = await firstSocket(givenToken);
  const socket = first.socket;
  // The token this page's connections use: none when the Mac let the page in without one.
  const token = first.usedToken;
  const listeners = new Map<string, Set<Handler>>();
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  let next = 0;

  const follow = (open: WebSocket) => {
    open.onmessage = (message) => {
      let frame: WebViewReplyFrame;
      try {
        frame = webViewReplyFrame.parse(JSON.parse(String(message.data)));
      } catch {
        return;
      }
      if (frame.kind === "answer") {
        const waiting = pending.get(frame.id);
        if (!waiting) return;
        pending.delete(frame.id);
        if (frame.ok) waiting.resolve(frame.value);
        else waiting.reject(new Error(frame.error));
      } else if (frame.kind === "logs-wanted") {
        log?.resend();
      } else if (frame.kind === "push") {
        for (const handler of [...(listeners.get(frame.channel) ?? [])])
          handler(undefined, frame.payload);
      }
    };
    open.onclose = () => {
      for (const waiting of pending.values())
        waiting.reject(new Error("The connection to the computer closed."));
      pending.clear();
      void comeBack();
    };
  };

  // The page holds state from the old connection, and pushes were missed
  // while it was away, so a connection that returns reloads the page. A
  // refused token reloads too: the reload's first connection tries no key
  // once, or shows the no-link words when the page had none.
  async function comeBack(): Promise<void> {
    for (;;) {
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      try {
        const again = await openSocket(token);
        again.close();
        location.reload();
        return;
      } catch (caught) {
        if (refusedToken(caught)) {
          location.reload();
          return;
        }
      }
    }
  }

  follow(socket);
  // Said at most once a second, so the host knows which page was used last.
  let toldAt = 0;
  const active = () => {
    const now = Date.now();
    if (now - toldAt < 1000 || socket.readyState !== WebSocket.OPEN) return;
    toldAt = now;
    socket.send(JSON.stringify({ kind: "active" }));
  };
  for (const event of ["keydown", "pointerdown", "focus"] as const)
    window.addEventListener(event, active, { capture: true, passive: true });
  active();
  log?.attach((page, entries) => {
    if (socket.readyState === WebSocket.OPEN)
      socket.send(JSON.stringify({ kind: "log", page, entries }));
  });
  return {
    usedToken: token,
    invoke: (channel, ...args) =>
      new Promise((resolve, reject) => {
        if (channel === "inf:app:open-external") {
          try {
            return resolve(openInThisBrowser(args[0]));
          } catch (caught) {
            return reject(caught);
          }
        }
        if (socket.readyState !== WebSocket.OPEN)
          return reject(new Error("The connection to the computer is closed."));
        const id = next++;
        pending.set(id, { resolve, reject });
        socket.send(JSON.stringify({ kind: "invoke", id, channel, args }));
      }),
    on: (channel, handler) => {
      const set = listeners.get(channel) ?? new Set<Handler>();
      set.add(handler);
      listeners.set(channel, set);
    },
    off: (channel, handler) => {
      listeners.get(channel)?.delete(handler);
    },
  };
}

/**
 * Gives the page its `window.infinitary` when Electron's preload did not. A
 * link's token wins over the one the tab kept, since a new link follows a new
 * run. On a page with neither it connects once with no key, which the Mac
 * admits only from a device its check lets in, and says the no-link words when refused.
 */
export async function installWebBridge(): Promise<boolean> {
  const linked = tokenFromAddress(location.hash);
  const kept = linked ? null : tabStorage.read();
  // With neither a link nor a kept token the page connects once with no key.
  const token = linked ?? kept;
  const root = document.getElementById("root");
  // Before the socket opens, so an error while the page starts is held and sent.
  const log = startClientLog(token ?? "");
  try {
    const ipc = await connectWebBridge(token, log);
    // A kept token the Mac refused and a keyless connection then admitted is stale: forget it.
    if (ipc.usedToken) tabStorage.keep(ipc.usedToken);
    else tabStorage.forget();
    if (token) {
      // Kept in the tab, the token leaves the address bar and history.
      history.replaceState(null, "", location.pathname);
    }
    const api: FirstmateApi = createApi(ipc, {
      pathForFile: () => {
        throw new Error("A browser does not know a file's place on the computer.");
      },
      pressForSound: () => {},
    });
    Object.defineProperty(window, "infinitary", { value: api, configurable: false });
    Object.defineProperty(window, "firstmate", { value: api, configurable: false });
    markWebViewPage();
    return true;
  } catch (caught) {
    // A kept token the Mac refuses is an earlier run's: forget it, so the
    // next load asks for a link instead of offering it again.
    if (kept && refusedToken(caught)) tabStorage.forget();
    if (root)
      // i18n-exempt: shown before the window's own code, and so its catalog, has loaded; a browser page with no link or no connection
      root.textContent =
        token === null && refusedToken(caught)
          ? WEB_VIEW_NO_LINK_WORDS
          : caught instanceof Error
            ? caught.message
            : "The connection failed.";
    return false;
  }
}
