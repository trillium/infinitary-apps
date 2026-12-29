import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { networkInterfaces } from "node:os";
import { join } from "node:path";
import type { BrowserViewer } from "@core/browser/browserViews";
import { readHostLog } from "@core/logLinks/hostLog";
import { LogPasses } from "@core/logLinks/passes";
import { LogLinkStore } from "@core/logLinks/store";
import { phoneCodeModules } from "@shared/phoneCode";
import { afterEach, describe, expect, it, vi } from "vitest";
import WebSocket from "ws";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { terminalCode } from "../linkCommand";
import {
  keylessPeerFor,
  OWNER_COMMAND_MS,
  ownerCheck,
  runTailscale,
  tailscaleCli,
} from "./tailnetOwner";
import {
  hostIsOurs,
  keylessAdmitted,
  linkAnswerWithCode,
  onTailnet,
  peerIsOurs,
  reachAllows,
  startWebView,
  tailnetAddress,
  tailnetInterfaceAddresses,
  type WebView,
  webViewAddress,
  webViewAsked,
  webViewAsksAllTailnet,
  webViewLink,
  webViewReach,
} from "./webView";

const open: WebView[] = [];
afterEach(async () => {
  for (const web of open.splice(0)) await web.close();
});

type Options = Parameters<typeof startWebView>[0];

async function serve(
  local: Options["local"] = {},
  more: Partial<Omit<Options, "local">> = { reach: "full" },
) {
  const dir = scratchDir("web-view-");
  writeFileSync(join(dir, "index.html"), "<p>page</p>");
  const pushes = new Set<(c: never, p: unknown) => void>();
  const dispatched: unknown[][] = [];
  const lines: string[] = [];
  const web = await startWebView({
    dispatch: async (channel, args) => {
      dispatched.push([channel, args]);
      return { echoed: channel };
    },
    onPush: (listener) => {
      pushes.add(listener as never);
      return () => pushes.delete(listener as never);
    },
    local,
    rendererDir: dir,
    setting: "1",
    port: 0,
    token: "secret-token",
    log: (line) => lines.push(line),
    ...more,
  });
  open.push(web);
  return {
    web,
    dir,
    dispatched,
    lines,
    push: (c: string, p: unknown) => {
      for (const l of pushes) l(c as never, p);
    },
  };
}

function connect(web: WebView, headers: Record<string, string> = {}) {
  const host = web.addresses[0] as string;
  return new WebSocket(`ws://${host}/web-view/socket`, {
    headers: { origin: `http://${host}`, ...headers },
  });
}

function frames(ws: WebSocket): Promise<unknown[]> {
  return new Promise((resolve) => {
    const seen: unknown[] = [];
    ws.on("message", (raw) => seen.push(JSON.parse(raw.toString())));
    ws.on("close", () => resolve(seen));
  });
}

const opened = (ws: WebSocket) =>
  new Promise<void>((resolve, reject) => {
    ws.on("open", resolve);
    ws.on("unexpected-response", (_r, res) => reject(new Error(String(res.statusCode))));
    ws.on("error", reject);
  });
const next = (ws: WebSocket) =>
  new Promise<Record<string, unknown>>((resolve) =>
    ws.once("message", (raw) => resolve(JSON.parse(raw.toString()))),
  );

describe("the settings", () => {
  it("reads the setting", () => {
    expect(webViewAsked(undefined)).toBe(false);
    expect(webViewAsked("0")).toBe(false);
    expect(webViewAsked("1")).toBe(true);
    expect(webViewAddress("1")).toBeUndefined();
    expect(webViewAddress("100.64.1.2")).toBe("100.64.1.2");
  });
  it("knows the hosts it answers to", () => {
    for (const ok of ["127.0.0.1:47624", "localhost", "[::1]:1", "mac", "mac.tail1234.ts.net"])
      expect(hostIsOurs(ok), ok).toBe(true);
    for (const bad of [undefined, "evil.example.com", "a.b.c"])
      expect(hostIsOurs(bad), String(bad)).toBe(false);
  });
});

describe("the page", () => {
  it("serves the bundle and nothing outside it", async () => {
    const { web } = await serve();
    const host = web.addresses[0];
    expect((await fetch(`http://${host}/`)).status).toBe(200);
    expect(await (await fetch(`http://${host}/index.html`)).text()).toContain("page");
    expect((await fetch(`http://${host}/..%2f..%2fetc/passwd`)).status).toBe(404);
    expect((await fetch(`http://${host}/missing.js`)).status).toBe(404);
    // The tab's icon a browser asks for unprompted is not an error in its console.
    expect((await fetch(`http://${host}/favicon.ico`)).status).toBe(204);
    expect((await fetch(`http://${host}/`, { method: "POST" })).status).toBe(405);
  });
  it("refuses another site's name for this Mac", async () => {
    const { web } = await serve();
    const [address, port] = (web.addresses[0] as string).split(":");
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const request = httpRequest(
        { host: address, port: Number(port), path: "/", headers: { host: "evil.example.com" } },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      );
      request.on("error", reject);
      request.end();
    });
    expect(status).toBe(421);
  });
});

describe("the socket", () => {
  it("answers a request after the right token and no earlier", async () => {
    const { web, dispatched } = await serve();
    const ws = connect(web);
    await opened(ws);
    ws.send(JSON.stringify({ kind: "hello", token: "secret-token" }));
    expect(await next(ws)).toEqual({ kind: "welcome" });
    ws.send(JSON.stringify({ kind: "invoke", id: 1, channel: "inf:app:healthcheck", args: [] }));
    expect(await next(ws)).toEqual({
      kind: "answer",
      id: 1,
      ok: true,
      value: { echoed: "inf:app:healthcheck" },
    });
    expect(dispatched).toHaveLength(1);
    ws.close();
  });
  it("closes on a wrong token, and on a request before hello", async () => {
    const { web, dispatched } = await serve();
    const wrong = connect(web);
    await opened(wrong);
    const seenWrong = frames(wrong);
    wrong.send(JSON.stringify({ kind: "hello", token: "nope" }));
    expect(await seenWrong).toEqual([]);
    const early = connect(web);
    await opened(early);
    const seenEarly = frames(early);
    early.send(JSON.stringify({ kind: "invoke", id: 1, channel: "inf:app:healthcheck", args: [] }));
    expect(await seenEarly).toEqual([]);
    expect(dispatched).toHaveLength(0);
  });
  it("refuses a page from another origin", async () => {
    const { web } = await serve();
    const ws = connect(web, { origin: "http://evil.example.com" });
    await expect(opened(ws)).rejects.toThrow("403");
  });
  it("refuses channels that are the desktop window's or the program's, and answers the local ones", async () => {
    const { web, dispatched } = await serve({ "inf:window:state": () => ({ maximized: false }) });
    const ws = connect(web);
    await opened(ws);
    ws.send(JSON.stringify({ kind: "hello", token: "secret-token" }));
    await next(ws);
    for (const [id, channel] of [
      [1, "inf:app:quit"],
      [2, "inf:devices:link-at"],
      [3, "inf:not:a:channel"],
    ] as const) {
      ws.send(JSON.stringify({ kind: "invoke", id, channel, args: [] }));
      const reply = await next(ws);
      expect(reply).toMatchObject({ id, ok: false });
    }
    ws.send(JSON.stringify({ kind: "invoke", id: 4, channel: "inf:window:state", args: [] }));
    expect(await next(ws)).toEqual({
      kind: "answer",
      id: 4,
      ok: true,
      value: { maximized: false },
    });
    expect(dispatched).toHaveLength(0);
    ws.close();
  });
  it("sends the window's pushes to welcomed pages", async () => {
    const { web, push } = await serve();
    const ws = connect(web);
    await opened(ws);
    ws.send(JSON.stringify({ kind: "hello", token: "secret-token" }));
    await next(ws);
    const heard = next(ws);
    push("inf:tasks", { rows: [] });
    expect(await heard).toEqual({ kind: "push", channel: "inf:tasks", payload: { rows: [] } });
    ws.close();
  });
});

// FORK-657: what a page in a sleeping computer or a frozen tab does not read
// waited in the home's own process without a limit, gigabytes of it, until
// clearing it froze every computer's connection.
describe("a page that stopped reading", () => {
  it("is let go once 32 MB of pushes wait for it, while a page that reads hears every push", async () => {
    const { web, push } = await serve();
    const reading = await welcomed(web);
    const stopped = await welcomed(web);
    let heard = 0;
    stopped.on("message", () => heard++);
    let closed = false;
    stopped.on("close", () => {
      closed = true;
    });
    stopped.pause();

    const pushes = 64;
    const text = "x".repeat(1024 * 1024);
    for (let n = 0; n < pushes; n++) {
      const arrived = next(reading);
      push("inf:tasks", { n, text });
      expect(await arrived).toMatchObject({ kind: "push", payload: { n } });
    }

    stopped.resume();
    await until(() => closed || heard === pushes);
    expect(closed).toBe(true);
    expect(heard).toBeLessThan(pushes / 2);
    reading.close();
  });
  it("keeps a page that has more than that waiting in answers it asked for", async () => {
    const picture = "x".repeat(20 * 1024 * 1024);
    let asked = 0;
    const { web, push } = await serve({
      "inf:keyboard:keymap": () => {
        asked++;
        return picture;
      },
    });
    const slow = await welcomed(web);
    const heard: string[] = [];
    let closed = false;
    slow.on("message", (raw) => heard.push((JSON.parse(raw.toString()) as { kind: string }).kind));
    slow.on("close", () => {
      closed = true;
    });
    slow.pause();
    for (let id = 1; id <= 3; id++)
      slow.send(JSON.stringify({ kind: "invoke", id, channel: "inf:keyboard:keymap", args: [] }));
    await until(() => asked === 3);
    for (let n = 0; n < 5; n++) push("inf:tasks", { n });
    slow.resume();
    await until(() => closed || heard.length === 8);
    expect(heard).toEqual(["answer", "answer", "answer", "push", "push", "push", "push", "push"]);
    slow.close();
  });
});

it("listens on loopback only unless an address is named", async () => {
  const { web } = await serve();
  expect(web.addresses).toHaveLength(1);
  expect(web.addresses[0]).toMatch(/^127\.0\.0\.1:\d+$/);
  const port = Number(web.addresses[0]?.split(":")[1]);
  expect(port).toBeGreaterThan(0);
});

async function welcomed(web: WebView, headers: Record<string, string> = {}) {
  const ws = connect(web, headers);
  await opened(ws);
  ws.send(JSON.stringify({ kind: "hello", token: "secret-token" }));
  await next(ws);
  return ws;
}

const sent = (ws: WebSocket, page: string, entries: unknown[]) =>
  ws.send(JSON.stringify({ kind: "log", page, entries }));
const entry = (seq: number, text: string, level = "error") => ({ seq, at: 1, level, text });
const read = async (web: WebView, query = "", token = "secret-token") =>
  fetch(`http://${web.addresses[0]}/web-view/client-logs${query}`, {
    headers: { authorization: `Bearer ${token}` },
  });
const until = async (check: () => boolean) => {
  for (let i = 0; i < 100 && !check(); i++) await new Promise((r) => setTimeout(r, 10));
};

describe("the page's own console and errors", () => {
  it("writes what a page reports to the log with its address and id, token redacted", async () => {
    const { web, lines } = await serve();
    const ws = await welcomed(web);
    sent(ws, "page-1", [
      entry(1, "TypeError: boom"),
      entry(2, "bad link http://x/#token=secret-token and Bearer abcdefgh12345678 here", "warn"),
      entry(3, `secret-token ${"a".repeat(40)} line one\nline two`),
    ]);
    await until(() => web.clientLogs().length === 3);
    const kept = web.clientLogs();
    expect(kept.map((l) => l.page)).toEqual(["page-1", "page-1", "page-1"]);
    expect(kept[0]?.client).toBe("127.0.0.1");
    expect(kept[0]).toMatchObject({ level: "error", text: "TypeError: boom" });
    const joined = JSON.stringify(kept) + lines.join("\n");
    expect(joined).not.toContain("secret-token");
    expect(joined).not.toContain("abcdefgh12345678");
    expect(joined).not.toContain("a".repeat(40));
    expect(joined).not.toContain("\\n");
    expect(
      lines.some((l) =>
        l.includes("web view client [127.0.0.1 page=page-1] error: TypeError: boom"),
      ),
    ).toBe(true);
    ws.close();
  });
  it("keeps a line sent twice once, cuts long lines, and limits a flood", async () => {
    const { web } = await serve();
    const ws = await welcomed(web);
    sent(ws, "p", [entry(1, "x".repeat(3500))]);
    sent(ws, "p", [entry(1, "x".repeat(3500))]);
    await until(() => web.clientLogs().length >= 1);
    expect(web.clientLogs()).toHaveLength(1);
    expect(web.clientLogs()[0]?.text.length).toBeLessThanOrEqual(2000);
    for (let b = 0; b < 5; b++)
      sent(
        ws,
        "p",
        Array.from({ length: 20 }, (_, i) => entry(100 + b * 20 + i, `n${b}-${i}`)),
      );
    await new Promise((r) => setTimeout(r, 150));
    expect(web.clientLogs(500).length).toBeLessThanOrEqual(61);
    ws.close();
  });
  it("refuses a report before hello, and a malformed one", async () => {
    const { web } = await serve();
    const early = connect(web);
    await opened(early);
    const seen = frames(early);
    sent(early, "p", [entry(1, "early")]);
    expect(await seen).toEqual([]);
    const ws = await welcomed(web);
    const closed = frames(ws);
    ws.send(JSON.stringify({ kind: "log", page: "p", entries: [{ seq: 0 }] }));
    await closed;
    expect(web.clientLogs()).toHaveLength(0);
  });
  it("reads them over HTTP for the token alone, and asks open pages to send again", async () => {
    const { web } = await serve();
    expect((await fetch(`http://${web.addresses[0]}/web-view/client-logs`)).status).toBe(401);
    expect((await read(web, "", "wrong")).status).toBe(401);
    const ws = await welcomed(web);
    sent(ws, "p", [entry(1, "one"), entry(2, "two")]);
    await until(() => web.clientLogs().length === 2);
    const answer = (await (await read(web, "?limit=1")).json()) as {
      clients: number;
      lines: { text: string }[];
    };
    expect(answer.clients).toBe(1);
    expect(answer.lines.map((l) => l.text)).toEqual(["two"]);
    const asked = next(ws);
    const refreshed = read(web, "?refresh=1");
    expect(await asked).toEqual({ kind: "logs-wanted" });
    expect((await refreshed).status).toBe(200);
    ws.close();
  });
  it("sets no header that lets another site read the lines", async () => {
    const { web } = await serve();
    const answer = await read(web);
    expect(answer.headers.get("access-control-allow-origin")).toBeNull();
  });
});

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID_PHONE =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36";
const ANDROID_TABLET =
  "Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
const IPAD =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const FIREFOX_PHONE = "Mozilla/5.0 (Android 14; Mobile; rv:128.0) Gecko/128.0 Firefox/128.0";

describe("the tailnet alone", () => {
  it("listens on loopback or this Mac's Tailscale address, and refuses every other address", () => {
    expect(tailnetAddress(undefined)).toBeUndefined();
    expect(tailnetAddress("127.0.0.1")).toBeUndefined();
    expect(tailnetAddress("100.101.102.103")).toBe("100.101.102.103");
    expect(tailnetAddress("fd7a:115c:a1e0::1")).toBe("fd7a:115c:a1e0::1");
    for (const refused of [
      "192.168.1.20",
      "10.0.0.5",
      "172.16.4.4",
      "fd00::1",
      "169.254.1.1",
      "8.8.8.8",
      "100.63.255.255",
      "100.128.0.1",
      "0.0.0.0",
      "::",
      "mac.local",
    ])
      expect(() => tailnetAddress(refused), refused).toThrow(/not a Tailscale address/);
  });
  it("refuses to start on a home or office address", async () => {
    await expect(serve({}, { setting: "192.168.1.20" })).rejects.toThrow(/not a Tailscale address/);
  });
  it("answers a peer on loopback or the tailnet alone", () => {
    for (const ok of ["127.0.0.1", "::1", "::ffff:127.0.0.1", "100.64.0.1", "::ffff:100.100.1.2"])
      expect(peerIsOurs(ok), ok).toBe(true);
    for (const bad of [undefined, "", "192.168.1.9", "10.1.1.1", "8.8.8.8", "fe80::1", "fd00::2"])
      expect(peerIsOurs(bad), String(bad)).toBe(false);
    expect(onTailnet("100.127.255.255")).toBe(true);
    expect(onTailnet("100.128.0.0")).toBe(false);
  });
});

describe("every tailnet address", () => {
  const entry = (address: string, internal = false) =>
    ({ address, internal, family: address.includes(":") ? "IPv6" : "IPv4" }) as never;
  const interfaces = {
    lo0: [entry("127.0.0.1", true), entry("::1", true)],
    en0: [entry("192.168.1.20"), entry("fe80::1")],
    utun4: [entry("fd7a:115c:a1e0::5"), entry("100.101.102.103"), entry("fd7a:115c:a1e0::5")],
    utun5: [entry("100.64.0.9")],
  };
  it("takes the word `tailnet` for every Tailscale address, not one", () => {
    expect(webViewAsksAllTailnet("tailnet")).toBe(true);
    expect(webViewAsksAllTailnet(" Tailnet ")).toBe(true);
    expect(webViewAsksAllTailnet("1")).toBe(false);
    expect(webViewAsksAllTailnet("100.101.102.103")).toBe(false);
    expect(webViewAddress("tailnet")).toBeUndefined();
  });
  it("lists this Mac's Tailscale addresses once each, IPv4 before IPv6, and no other", () => {
    expect(tailnetInterfaceAddresses(interfaces)).toEqual([
      "100.101.102.103",
      "100.64.0.9",
      "fd7a:115c:a1e0::5",
    ]);
    expect(tailnetInterfaceAddresses({ en0: interfaces.en0, lo0: interfaces.lo0 })).toEqual([]);
  });
  it("starts on loopback and says which tailnet address would not bind, rather than refusing", async () => {
    const { web, lines } = await serve({}, { setting: "tailnet", interfaces });
    expect(web.addresses).toHaveLength(1);
    expect(web.addresses[0]).toMatch(/^127\.0\.0\.1:/);
    expect(web.phoneLink).toBeNull();
    expect(lines.filter((line) => line.includes("could not listen at"))).toHaveLength(3);
  });
  it("listens on loopback alone when this Mac has no tailnet address", async () => {
    const { web } = await serve({}, { setting: "tailnet", interfaces: {} });
    expect(web.addresses).toHaveLength(1);
    expect(web.phoneLink).toBeNull();
  });
  it("lets a Tailscale address name one address still, as before", async () => {
    await expect(serve({}, { setting: "192.168.1.20", interfaces })).rejects.toThrow(
      /not a Tailscale address/,
    );
  });
});

// Source: the captain's ask that phones be fine in the web view (FORK-30): a
// phone's browser is answered like any other; the other checks still apply.
describe("phones are let in", () => {
  it("answers a phone's browser the page and the socket", async () => {
    const { web } = await serve();
    const host = web.addresses[0];
    for (const phone of [IPHONE, ANDROID_PHONE, FIREFOX_PHONE, IPAD, ANDROID_TABLET]) {
      expect(
        (await fetch(`http://${host}/`, { headers: { "user-agent": phone } })).status,
        phone,
      ).toBe(200);
      const ws = await welcomed(web, { "user-agent": phone });
      ws.close();
    }
  });
  it("still refuses a phone a page of another site and a Host of another name", async () => {
    const { web } = await serve();
    const host = web.addresses[0];
    const other = await fetch(`http://${host}/`, {
      headers: { "user-agent": IPHONE, origin: "http://evil.example.com" },
    });
    expect(other.status).toBe(403);
    const ws = connect(web, { "user-agent": IPHONE, origin: "http://evil.example.com" });
    await expect(opened(ws)).rejects.toThrow("403");
    const [address, port] = (host as string).split(":");
    const status = await new Promise<number | undefined>((resolve, reject) => {
      const request = httpRequest(
        {
          host: address,
          port: Number(port),
          path: "/",
          headers: { host: "evil.example.com", "user-agent": IPHONE },
        },
        (response) => {
          response.resume();
          resolve(response.statusCode);
        },
      );
      request.on("error", reject);
      request.end();
    });
    expect(status).toBe(421);
  });
});

describe("the token and the Origin", () => {
  it("refuses another site's page the log endpoint, even with the token", async () => {
    const { web } = await serve();
    const answer = await fetch(`http://${web.addresses[0]}/web-view/client-logs`, {
      headers: { authorization: "Bearer secret-token", origin: "http://evil.example.com" },
    });
    expect(answer.status).toBe(403);
  });
  it("refuses a socket with no Origin", async () => {
    const { web } = await serve();
    const host = web.addresses[0] as string;
    const ws = new WebSocket(`ws://${host}/web-view/socket`);
    await expect(opened(ws)).rejects.toThrow("403");
  });
});

describe("the link, shown once on demand", () => {
  const ask = (web: WebView, headers: Record<string, string>) =>
    fetch(`http://${web.addresses[0]}/web-view/link`, { method: "POST", headers });
  const keyOf = (file: string) => {
    const [name, value] = readFileSync(file, "utf8").trim().split(": ");
    return { [name as string]: value as string };
  };

  it("never writes the link or the token to the log", async () => {
    const file = join(scratchDir("web-view-key-"), "web-view", "key");
    const { lines } = await serve({}, { reach: "full", linkKeyFile: file });
    expect(lines.join("\n")).not.toContain("secret-token");
    expect(lines.join("\n")).toContain(file);
  });
  it("shows the link once, to the key from this Mac, and removes the key on close", async () => {
    const file = join(scratchDir("web-view-key-"), "web-view", "key");
    const { web } = await serve({}, { reach: "full", linkKeyFile: file });
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect((await ask(web, {})).status).toBe(401);
    expect((await ask(web, { "x-infinitary-web-view-key": "wrong" })).status).toBe(401);
    expect((await ask(web, { ...keyOf(file), origin: `http://${web.addresses[0]}` })).status).toBe(
      403,
    );
    const shown = await ask(web, keyOf(file));
    expect(shown.status).toBe(200);
    expect(await shown.text()).toContain("#token=secret-token");
    expect((await ask(web, keyOf(file))).status).toBe(410);
    expect(
      (await fetch(`http://${web.addresses[0]}/web-view/link`, { headers: keyOf(file) })).status,
    ).toBe(405);
    await web.close();
    expect(existsSync(file)).toBe(false);
  });
  // Source: the approved FORK-30 plan's way to get the link onto a phone.
  it("answers ?qr=1 once, says no code can be made when no tailnet address listens, and logs no token", async () => {
    const file = join(scratchDir("web-view-key-"), "web-view", "key");
    const { web, lines } = await serve({}, { reach: "full", linkKeyFile: file });
    const asked = await fetch(`http://${web.addresses[0]}/web-view/link?qr=1`, {
      method: "POST",
      headers: keyOf(file),
    });
    expect(asked.status).toBe(200);
    // Loopback alone listens here, so the answer says no code can be made.
    expect(await asked.text()).toContain("No tailnet address is listening");
    expect(
      (
        await fetch(`http://${web.addresses[0]}/web-view/link?qr=1`, {
          method: "POST",
          headers: keyOf(file),
        })
      ).status,
    ).toBe(410);
    expect(lines.join("\n")).not.toContain("secret-token");
  });
  it("draws the tailnet link as a code under the links", () => {
    const loop = "http://127.0.0.1:9/#token=t";
    const tail = "http://100.64.0.7:9/#token=t";
    const out = linkAnswerWithCode([loop, tail], tail).split("\n");
    expect(out.slice(0, 3)).toEqual([loop, tail, ""]);
    // The code lines are the link command's own drawing of the tailnet link.
    expect(out.slice(3, -3)).toEqual(terminalCode(phoneCodeModules(tail)));
    expect(out.at(-2)).toBe(tail);
  });
  // Source: an IPv6 Tailscale setting (fd7a:115c:a1e0::/48) gave the link
  // http://fd7a:115c:a1e0::5:47624/#token=..., which no browser opens.
  it("brackets an IPv6 tailnet address in its link, so a browser opens it", () => {
    const link = webViewLink("fd7a:115c:a1e0::5", 47624, "t");
    expect(link).toBe("http://[fd7a:115c:a1e0::5]:47624/#token=t");
    expect(new URL(link).host).toBe("[fd7a:115c:a1e0::5]:47624");
    expect(webViewLink("100.64.0.7", 47624, "t")).toBe("http://100.64.0.7:47624/#token=t");
  });
  it("serves no link when the run wrote no key", async () => {
    const { web } = await serve();
    expect((await ask(web, { "x-infinitary-web-view-key": "anything" })).status).toBe(401);
  });
});

describe("watch unless the run asks for full reach", () => {
  it("reads the reach setting: full alone is full", () => {
    expect(webViewReach(undefined)).toBe("watch");
    expect(webViewReach("1")).toBe("watch");
    expect(webViewReach("view")).toBe("watch");
    expect(webViewReach(" FULL ")).toBe("full");
    expect(reachAllows("watch", "inf:app:healthcheck")).toBe(true);
    expect(reachAllows("watch", "inf:converse")).toBe(false);
    expect(reachAllows("full", "inf:converse")).toBe(true);
  });
  it("watches by default: answers reads, refuses changes and local answers that change this Mac", async () => {
    const { web, dispatched } = await serve(
      { "inf:keyboard:panels": () => ({ ok: true }), "inf:window:state": () => ({}) },
      { localChanges: new Set(["inf:keyboard:panels"]) },
    );
    expect(web.reach).toBe("watch");
    const ws = await welcomed(web);
    ws.send(JSON.stringify({ kind: "invoke", id: 1, channel: "inf:app:healthcheck", args: [] }));
    expect(await next(ws)).toMatchObject({ id: 1, ok: true });
    ws.send(JSON.stringify({ kind: "invoke", id: 2, channel: "inf:converse", args: [] }));
    expect(await next(ws)).toMatchObject({
      id: 2,
      ok: false,
      error: expect.stringMatching(/only watches/),
    });
    ws.send(JSON.stringify({ kind: "invoke", id: 3, channel: "inf:keyboard:panels", args: [] }));
    expect(await next(ws)).toMatchObject({
      id: 3,
      ok: false,
      error: expect.stringMatching(/only watches/),
    });
    ws.send(JSON.stringify({ kind: "invoke", id: 4, channel: "inf:window:state", args: [] }));
    expect(await next(ws)).toMatchObject({ id: 4, ok: true });
    expect(dispatched.map(([channel]) => channel)).toEqual(["inf:app:healthcheck"]);
    ws.close();
  });
  it("answers a change when the run asks for full reach", async () => {
    const { web, dispatched } = await serve({}, { reach: "full" });
    const ws = await welcomed(web);
    ws.send(JSON.stringify({ kind: "invoke", id: 1, channel: "inf:converse", args: [] }));
    expect(await next(ws)).toMatchObject({ id: 1, ok: true });
    expect(dispatched.map(([channel]) => channel)).toEqual(["inf:converse"]);
    ws.close();
  });
});

// Source: FORK-1806 part page-screens: a page that only watches may send the one report that
// names it as a screen, and its connection, never the page, says its reach and its computer.
describe("a watching page as a screen", () => {
  const report = (id: number, screen: string) =>
    JSON.stringify({
      kind: "invoke",
      id,
      channel: "inf:screens:shown",
      args: [{ screen, card: null, visible: true, reach: "full", computer: "forged" }],
    });

  it("may send its screen report while every other change stays refused", async () => {
    const { web, dispatched } = await serve({}, { reach: "watch" });
    expect(reachAllows("watch", "inf:screens:shown")).toBe(true);
    expect(reachAllows("watch", "inf:cards:draft")).toBe(false);
    const ws = await welcomed(web);
    ws.send(report(1, "page-abc"));
    expect(await next(ws)).toMatchObject({ id: 1, ok: true });
    ws.send(JSON.stringify({ kind: "invoke", id: 2, channel: "inf:converse", args: [] }));
    expect(await next(ws)).toMatchObject({ id: 2, ok: false });
    expect(dispatched.map(([channel]) => channel)).toEqual(["inf:screens:shown"]);
    ws.close();
  });

  it("hands its viewer the host's reach, leaves a loopback page's computer for the first mate to name, and finds the page by the id it reported", async () => {
    const viewers: BrowserViewer[] = [];
    const { web } = await serve(
      {},
      {
        reach: "watch",
        pageComputer: async () => "Studio",
        dispatch: async (_channel, _args, viewer) => {
          viewers.push(viewer);
          return { ok: true };
        },
      },
    );
    const ws = await welcomed(web);
    ws.send(report(1, "page-abc"));
    await next(ws);
    // Loopback is the computer serving the page, which the first mate names itself.
    expect(viewers[0]?.page).toEqual({ reach: "watch", computer: undefined });
    expect(web.activePage("page-abc")?.reach).toBe("watch");
    expect(web.activePage("page-other")).toBeUndefined();
    ws.close();
  });
});

describe("the page a browser command goes to", () => {
  const settle = () => new Promise((r) => setTimeout(r, 20));

  it("is undefined with no page, then the page the person used last, which a page's own requests and logs do not change", async () => {
    const { web } = await serve();
    expect(web.activePage()).toBeUndefined();
    const first = await welcomed(web);
    await settle();
    const second = await welcomed(web);
    const toSecond = next(second);
    web.activePage()?.page.send("inf:probe", { n: 1 });
    expect(await toSecond).toEqual({ kind: "push", channel: "inf:probe", payload: { n: 1 } });

    await settle();
    first.send(JSON.stringify({ kind: "active" }));
    await settle();
    const toFirst = next(first);
    web.activePage()?.page.send("inf:probe", { n: 2 });
    expect(await toFirst).toEqual({ kind: "push", channel: "inf:probe", payload: { n: 2 } });

    // The second page's request and log lines are not a person's use of it.
    await settle();
    const answered = next(second);
    second.send(
      JSON.stringify({ kind: "invoke", id: 1, channel: "inf:app:healthcheck", args: [] }),
    );
    expect(await answered).toMatchObject({ kind: "answer", ok: true });
    sent(second, "p2", [entry(1, "boom")]);
    await settle();
    const stillFirst = next(first);
    web.activePage()?.page.send("inf:probe", { n: 3 });
    expect(await stillFirst).toMatchObject({ payload: { n: 3 } });
    first.close();
    second.close();
  });
});

// FORK-732: the log page and its two reads, behind the web view's peer, Host and Origin checks.
describe("the log page", () => {
  async function withLinks() {
    const dataDir = scratchDir("log-page-");
    const links = new LogLinkStore(dataDir);
    const clock = { now: 0 };
    const passes = new LogPasses({ links, page: () => "desk:47624", now: () => clock.now });
    const file = join(dataDir, "run.log");
    writeFileSync(
      file,
      [
        "[crew] let 0e003ac9 go",
        "[ticker] 12ms",
        "curl -H 'Authorization: Bearer abcdefghij1234567890' https://api.example.test/user",
        "password: hunter2-example",
        "[connection] phone caught up",
      ].join("\n"),
    );
    const asked: unknown[] = [];
    const served = await serve(
      {},
      {
        reach: "watch",
        logPage: {
          open: (key) => links.open(key),
          swap: (pass) => passes.swap(pass),
          conversation: async (query) => {
            asked.push(query);
            return { entries: [], cursor: null, total: 0, live: false };
          },
          host: (query) => readHostLog({ file, ...query }),
        },
      },
    );
    writeFileSync(join(served.dir, "log.html"), "<p>log page</p>");
    return { ...served, links, passes, clock, asked, base: `http://${served.web.addresses[0]}` };
  }

  const bearer = (key: string) => ({ headers: { authorization: `Bearer ${key}` } });

  // Intent: the captain's ask that a device's browser take its own link: a pass works once, only as a POST's bearer.
  it("swaps a pass once for a key that reads the log, and answers no other request with one", async () => {
    const { base, links, passes } = await withLinks();
    const pass = passes.make({ name: "MacBook" })?.address.split("#open=")[1] ?? "";
    const opened = (init: RequestInit) => fetch(`${base}/log/api/open`, init);
    expect((await opened(bearer(pass))).status).toBe(405);
    expect((await opened({ method: "POST" })).status).toBe(401);
    expect((await opened({ method: "POST", ...bearer("x".repeat(32)) })).status).toBe(401);
    expect((await fetch(`${base}/log/api/open?open=${pass}`, { method: "POST" })).status).toBe(401);
    expect(links.view().links).toEqual([]);

    const answer = await opened({ method: "POST", ...bearer(pass) });
    expect(answer.status).toBe(200);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    expect(answer.headers.get("access-control-allow-origin")).toBeNull();
    const { key } = (await answer.json()) as { key: string };
    expect((await fetch(`${base}/log/api/conversation`, bearer(key))).status).toBe(200);
    expect((await fetch(`${base}/log/api/conversation`, bearer(pass))).status).toBe(401);
    expect((await opened({ method: "POST", ...bearer(pass) })).status).toBe(401);
    expect(links.view().links).toHaveLength(1);
  });

  it("answers a pass older than 5 minutes like no pass, and makes no link", async () => {
    const { base, clock, links, passes } = await withLinks();
    const pass = passes.make({ name: "MacBook" })?.address.split("#open=")[1] ?? "";
    clock.now += 5 * 60_000;
    const answer = await fetch(`${base}/log/api/open`, { method: "POST", ...bearer(pass) });
    expect(answer.status).toBe(401);
    expect(links.view().links).toEqual([]);
  });

  it("serves its static page to anyone, and nothing of the log", async () => {
    const { base } = await withLinks();
    const page = await fetch(`${base}/log`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("log page");
    expect(page.headers.get("cache-control")).toBe("no-store");
  });

  it("answers no key, a wrong key and an ended key with the same 401 and no CORS header", async () => {
    const { base, links } = await withLinks();
    const { id, key } = links.make("MacBook");
    links.end(id);
    const wrong = "A".repeat(32);
    const answers = await Promise.all(
      [
        {},
        bearer(wrong),
        bearer(key),
        bearer("short"),
        { headers: { authorization: `Basic ${key}` } },
      ].flatMap((init) =>
        ["/log/api/conversation", "/log/api/host"].map(async (path) => {
          const response = await fetch(`${base}${path}`, init);
          return {
            status: response.status,
            body: await response.text(),
            cors: response.headers.get("access-control-allow-origin"),
            cache: response.headers.get("cache-control"),
          };
        }),
      ),
    );
    for (const answer of answers) expect(answer).toEqual(answers[0]);
    expect(answers[0]).toMatchObject({ status: 401, cors: null, cache: "no-store" });
    expect(answers[0]?.body).not.toContain(key);
  });

  it("reads the host log for a link's key, hiding timing lines unless asked and credentials always", async () => {
    const { base, links } = await withLinks();
    const { key } = links.make("iPhone");
    const hidden = (await (
      await fetch(`${base}/log/api/host?lines=50&timing=0`, bearer(key))
    ).json()) as {
      lines: string[];
    };
    expect(hidden.lines).toEqual([
      "[crew] let 0e003ac9 go",
      "curl -H [redacted credential]",
      "[redacted credential]",
      "[connection] phone caught up",
    ]);
    const shown = (await (await fetch(`${base}/log/api/host?timing=1`, bearer(key))).json()) as {
      lines: string[];
    };
    expect(shown.lines).toContain("[ticker] 12ms");
    const newest = (await (
      await fetch(`${base}/log/api/host?lines=2&timing=0`, bearer(key))
    ).json()) as { lines: string[] };
    expect(newest.lines).toEqual(["[redacted credential]", "[connection] phone caught up"]);
    expect(JSON.stringify(shown)).not.toContain("hunter2");
    expect(JSON.stringify(shown)).not.toContain("abcdefghij1234567890");
    expect(links.view().links[0]?.lastRead).not.toBeNull();
  });

  it("passes a conversation read its cursor and limit, and takes no other method", async () => {
    const { base, links, asked } = await withLinks();
    const { key } = links.make("omarchy");
    const answer = await fetch(`${base}/log/api/conversation?before=120&limit=50`, bearer(key));
    expect(answer.status).toBe(200);
    expect(asked).toEqual([{ before: "120", limit: 50 }]);
    for (const method of ["POST", "PUT", "DELETE"])
      expect((await fetch(`${base}/log/api/host`, { method, ...bearer(key) })).status).toBe(405);
    expect((await fetch(`${base}/log`, { method: "POST" })).status).toBe(405);
  });

  it("keeps the peer, Host and Origin checks in front of the key", async () => {
    const { web, links } = await withLinks();
    const { key } = links.make("MacBook");
    const host = web.addresses[0] as string;
    const status = (headers: Record<string, string>) =>
      new Promise<number>((resolve, reject) => {
        httpRequest(
          `http://${host}/log/api/host`,
          { headers: { authorization: `Bearer ${key}`, ...headers } },
          (res) => {
            res.resume();
            resolve(res.statusCode ?? 0);
          },
        )
          .on("error", reject)
          .end();
      });
    expect(await status({ origin: "http://elsewhere.example" })).toBe(403);
    expect(await status({ host: "evil.example.com" })).toBe(421);
    expect(await status({})).toBe(200);
  });

  it("is not served where the run gives it no reader", async () => {
    const { web } = await serve();
    expect((await fetch(`http://${web.addresses[0]}/log`)).status).toBe(404);
    expect((await fetch(`http://${web.addresses[0]}/log/api/host`)).status).toBe(404);
  });
});

/** The socket's close code, once it closes. */
const closedWith = (ws: WebSocket) => new Promise<number>((resolve) => ws.on("close", resolve));

// Source: the captain's ask that a page with no key open on tailnet (FORK-738): a keyless hello
// is let in only from a tailnet peer the check admits; loopback and every refusal keep the key.
describe("a page with no key", () => {
  it("never asks the check for loopback, and closes a keyless hello from it with 4401", async () => {
    const asked = vi.fn(async () => true);
    const { web } = await serve({}, { reach: "full", keylessPeer: asked });
    const ws = connect(web);
    await opened(ws);
    const code = closedWith(ws);
    ws.send(JSON.stringify({ kind: "hello" }));
    expect(await code).toBe(4401);
    expect(asked).not.toHaveBeenCalled();
  });

  it("still welcomes a keyed hello from loopback, and a wrong key is closed", async () => {
    const { web } = await serve({}, { reach: "full", keylessPeer: async () => true });
    const welcomed = connect(web);
    await opened(welcomed);
    welcomed.send(JSON.stringify({ kind: "hello", token: "secret-token" }));
    expect(await next(welcomed)).toEqual({ kind: "welcome" });
    const wrong = connect(web);
    await opened(wrong);
    const code = closedWith(wrong);
    wrong.send(JSON.stringify({ kind: "hello", token: "not-the-token" }));
    expect(await code).toBe(4401);
  });

  // The real socket from this Mac's own Tailscale address, with the real `tailscale` answers.
  // A program on this Mac reaches its own tailnet address, so the owner check refuses it; another device of the captain's is covered in tailnetOwner.test.ts.
  const tailnet = tailnetInterfaceAddresses(networkInterfaces())[0];
  it.skipIf(tailnet === undefined)(
    "closes a keyless hello from this Mac's own tailnet address even though it is the captain's user",
    async (ctx) => {
      // Read the real answers first, so a refusal from a broken or missing
      // Tailscale command cannot pass for the refusal of this Mac itself.
      const cli = tailscaleCli();
      if (!cli) return ctx.skip();
      const status = JSON.parse(await runTailscale(cli, ["status", "--json"]));
      const whois = JSON.parse(await runTailscale(cli, ["whois", "--json", tailnet as string]));
      expect(whois.Node.User).toBe(status.Self.UserID);
      expect(whois.Node.StableID).toBe(status.Self.ID);
      const { web } = await serve(
        {},
        { reach: "full", setting: tailnet, keylessPeer: ownerCheck() },
      );
      const address = web.addresses.find((a) => a.startsWith(tailnet as string)) as string;
      const ws = new WebSocket(`ws://${address}/web-view/socket`, {
        headers: { origin: `http://${address}` },
      });
      await opened(ws);
      const code = closedWith(ws);
      ws.send(JSON.stringify({ kind: "hello" }));
      expect(await code).toBe(4401);
    },
    // Four Tailscale commands in a row, each allowed OWNER_COMMAND_MS, plus the socket.
    4 * OWNER_COMMAND_MS + 5000,
  );

  // The Settings switch off: a device the check would admit is still refused with no key.
  it.skipIf(tailnet === undefined)(
    "closes a keyless hello from this Mac's tailnet address while the switch is off",
    async () => {
      const { web } = await serve(
        {},
        {
          reach: "full",
          setting: tailnet,
          keylessPeer: keylessPeerFor(
            () => false,
            async () => true,
          ),
        },
      );
      const address = web.addresses.find((a) => a.startsWith(tailnet as string)) as string;
      const ws = new WebSocket(`ws://${address}/web-view/socket`, {
        headers: { origin: `http://${address}` },
      });
      await opened(ws);
      const code = closedWith(ws);
      ws.send(JSON.stringify({ kind: "hello" }));
      expect(await code).toBe(4401);
    },
  );

  // Turning the switch off drops a page already let in with no key; a page opened with the key stays.
  it.skipIf(tailnet === undefined)(
    "drops a page let in with no key when dropKeyless runs, and keeps a keyed page",
    async () => {
      const { web, dispatched } = await serve(
        {},
        { reach: "full", setting: tailnet, keylessPeer: async () => true },
      );
      const keyed = connect(web);
      await opened(keyed);
      keyed.send(JSON.stringify({ kind: "hello", token: "secret-token" }));
      expect(await next(keyed)).toEqual({ kind: "welcome" });
      const address = web.addresses.find((a) => a.startsWith(tailnet as string)) as string;
      const dropped = new WebSocket(`ws://${address}/web-view/socket`, {
        headers: { origin: `http://${address}` },
      });
      await opened(dropped);
      dropped.send(JSON.stringify({ kind: "hello" }));
      expect(await next(dropped)).toEqual({ kind: "welcome" });
      const code = closedWith(dropped);
      web.dropKeyless();
      // Sent before the close is read: a page that ignores the close must still be served nothing.
      dropped.send(
        JSON.stringify({ kind: "invoke", id: 9, channel: "inf:app:healthcheck", args: [] }),
      );
      expect(await code).toBe(4401);
      expect(dispatched).toEqual([]);
      expect(keyed.readyState).toBe(WebSocket.OPEN);
    },
  );

  it.skipIf(tailnet === undefined)(
    "closes the keyless hello from a tailnet device when the check refuses it",
    async () => {
      const { web } = await serve(
        {},
        { reach: "full", setting: tailnet, keylessPeer: async () => false },
      );
      const address = web.addresses.find((a) => a.startsWith(tailnet as string)) as string;
      const ws = new WebSocket(`ws://${address}/web-view/socket`, {
        headers: { origin: `http://${address}` },
      });
      await opened(ws);
      const code = closedWith(ws);
      ws.send(JSON.stringify({ kind: "hello" }));
      expect(await code).toBe(4401);
    },
  );
});

describe("the keyless decision, without a tailnet", () => {
  const yes = async () => true;

  it("refuses a keyless hello from a non-tailnet address, and asks no check", async () => {
    const check = vi.fn(yes);
    expect(await keylessAdmitted("203.0.113.7", check)).toBe(false);
    expect(await keylessAdmitted("127.0.0.1", check)).toBe(false);
    expect(check).not.toHaveBeenCalled();
  });

  it("lets a tailnet address in only when the check says yes", async () => {
    expect(await keylessAdmitted("100.64.0.9", yes)).toBe(true);
    expect(await keylessAdmitted("100.64.0.9", async () => false)).toBe(false);
  });

  it("refuses when the check throws", async () => {
    expect(
      await keylessAdmitted("100.64.0.9", async () => {
        throw new Error("the command failed");
      }),
    ).toBe(false);
  });

  it("reads an IPv4-mapped IPv6 tailnet address as the plain address the check names", async () => {
    const check = vi.fn(yes);
    expect(await keylessAdmitted("::ffff:100.64.0.9", check)).toBe(true);
    expect(check).toHaveBeenCalledWith("100.64.0.9");
  });
});

describe("stopping the web view", () => {
  // Source: FORK-804's finding that a socket still on its hello kept the server from finishing its stop.
  it("closes a socket still on its hello at once, so stopping never waits on it", async () => {
    const { web } = await serve({}, { reach: "full" });
    open.splice(open.indexOf(web), 1);
    const ws = connect(web);
    await opened(ws);
    const closed = closedWith(ws);
    const started = Date.now();
    await web.close();
    expect(await closed).toBeDefined();
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

// Source: the captain's yes to serving the crew and account use read at /usage.json on the
// tailnet with no key (FORK-1812, question 1): only the keyless owner check admits it.
describe("GET /usage.json", () => {
  const read = { at: "2026-12-26T17:44:29-08:00", crew: { working: 4 }, accounts: [] };
  const tailnet = tailnetInterfaceAddresses(networkInterfaces())[0];

  /** One request from this Mac, with the headers a caller gives. */
  function ask(address: string, headers: Record<string, string> = {}) {
    return new Promise<{ status: number; body: string }>((resolve, reject) => {
      const req = httpRequest(`http://${address}/usage.json`, { headers }, (res) => {
        let body = "";
        res.on("data", (chunk) => {
          body += chunk;
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      });
      req.on("error", reject);
      req.end();
    });
  }

  it("refuses loopback and never reads, whatever the owner check says", async () => {
    const usage = vi.fn(async () => read);
    const { web } = await serve({}, { reach: "full", keylessPeer: async () => true, usage });
    const answer = await ask(web.addresses[0] as string);
    expect(answer.status).toBe(403);
    expect(usage).not.toHaveBeenCalled();
  });

  it.skipIf(tailnet === undefined)(
    "answers the read to an owned tailnet peer with no key",
    async () => {
      const { web } = await serve(
        {},
        { reach: "full", setting: tailnet, keylessPeer: async () => true, usage: async () => read },
      );
      const address = web.addresses.find((a) => a.startsWith(tailnet as string)) as string;
      const answer = await ask(address);
      expect(answer.status).toBe(200);
      expect(JSON.parse(answer.body)).toEqual(read);
    },
  );

  it.skipIf(tailnet === undefined)(
    "refuses a tailnet peer the owner check refuses, and any request carrying an Origin",
    async () => {
      const usage = vi.fn(async () => read);
      const refused = await serve(
        {},
        { reach: "full", setting: tailnet, keylessPeer: async () => false, usage },
      );
      const a = refused.web.addresses.find((one) => one.startsWith(tailnet as string)) as string;
      expect((await ask(a)).status).toBe(403);
      const admitted = await serve(
        {},
        { reach: "full", setting: tailnet, keylessPeer: async () => true, usage },
      );
      const b = admitted.web.addresses.find((one) => one.startsWith(tailnet as string)) as string;
      expect((await ask(b, { origin: `http://${b}` })).status).toBe(403);
      expect(usage).not.toHaveBeenCalled();
    },
  );

  it.skipIf(tailnet === undefined)("answers 403 naming the switch while it is off", async () => {
    const { web } = await serve(
      {},
      {
        reach: "full",
        setting: tailnet,
        keylessPeer: async () => true,
        usage: async () => {
          throw new Error("Crew and account use is turned off in Settings, Integrations");
        },
      },
    );
    const address = web.addresses.find((a) => a.startsWith(tailnet as string)) as string;
    const answer = await ask(address);
    expect(answer.status).toBe(403);
    expect(answer.body).toContain("turned off in Settings, Integrations");
  });
});
