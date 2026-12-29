import { request as httpRequest } from "node:http";
import type { BoundTool } from "@core/session/tools";
import { FIRST_MATE_CALLER, setToolActivity, watchTools } from "@core/toolActivity/toolActivity";
import { afterEach, describe, expect, it } from "vitest";
import { feedAdmits, startToolActivityFeed, type ToolActivityFeed } from "./feedServer";

/**
 * The live page the captain's display reads (FORK-1031), with the reach the
 * validation plan names: this computer and the captain's own tailnet devices
 * read it, GET only, and nothing another site's page sends gets an answer.
 */

type Answer = { status: number; body: string; headers: Record<string, unknown> };

function ask(
  port: number,
  path: string,
  options: { method?: string; headers?: Record<string, string> } = {},
): Promise<Answer> {
  return new Promise((done, fail) => {
    const request = httpRequest(
      {
        host: "127.0.0.1",
        port,
        path,
        method: options.method ?? "GET",
        headers: { host: `127.0.0.1:${port}`, ...options.headers },
        setHost: false,
      },
      (response) => {
        let body = "";
        response.on("data", (chunk: Buffer) => {
          body += chunk.toString("utf8");
        });
        response.on("end", () =>
          done({ status: response.statusCode ?? 0, body, headers: response.headers }),
        );
      },
    );
    request.on("error", fail);
    request.end();
  });
}

const portOf = (feed: ToolActivityFeed): number => Number(feed.addresses()[0]?.split(":").at(-1));

const opened: ToolActivityFeed[] = [];

async function openFeed(): Promise<ToolActivityFeed> {
  setToolActivity(true);
  const feed = startToolActivityFeed({ port: 0, tailnet: false, log: () => {} });
  opened.push(feed);
  for (let tries = 0; feed.addresses().length === 0 && tries < 100; tries += 1)
    await new Promise((resolve) => setTimeout(resolve, 10));
  return feed;
}

afterEach(async () => {
  for (const feed of opened.splice(0)) await feed.stop();
  setToolActivity(false);
});

describe("the tool call page", () => {
  it("answers the calls newer than a page's number, with the newest number", async () => {
    const feed = await openFeed();
    const tasks: BoundTool = {
      name: "tasks",
      label: "tasks",
      description: "tasks",
      parameters: {} as BoundTool["parameters"],
      run: async () => ({ text: "FORK-1031 running" }),
    };
    const [watched] = watchTools([tasks], FIRST_MATE_CALLER);
    await watched.run({ key: "FORK-1031" });
    await watched.run({ key: "FORK-1031" });
    const read = await ask(portOf(feed), "/live/recent?since=1");
    expect(read.status).toBe(200);
    expect(read.headers["cache-control"]).toBe("no-store");
    expect(read.headers["access-control-allow-origin"]).toBeUndefined();
    const body = JSON.parse(read.body);
    expect(body.newest).toBe(2);
    expect(body.events).toMatchObject([
      { seq: 2, tool: "tasks", ran: "tasks(key)", returned: "FORK-1031 running" },
    ]);
  });

  it("serves the page the display shows", async () => {
    const feed = await openFeed();
    const page = await ask(portOf(feed), "/live");
    expect(page.status).toBe(200);
    expect(page.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(page.headers["content-security-policy"]).toContain("connect-src 'self'");
    expect(page.body).toContain("<title>Tool calls</title>");
  });

  it("refuses another name for this computer, another site's page, and anything but a read", async () => {
    const feed = await openFeed();
    const port = portOf(feed);
    const rebound = await ask(port, "/live/recent", { headers: { host: `evil.example:${port}` } });
    expect(rebound.status).toBe(403);
    const crossSite = await ask(port, "/live/recent", {
      headers: { origin: "https://evil.example" },
    });
    expect(crossSite.status).toBe(403);
    const write = await ask(port, "/live/recent", { method: "POST" });
    expect(write.status).toBe(405);
    expect(write.headers.allow).toBe("GET, HEAD");
  });

  it("closes when the setting is turned off and opens at the same port when it is on again", async () => {
    const feed = await openFeed();
    const port = portOf(feed);
    setToolActivity(false);
    for (let tries = 0; feed.addresses().length > 0 && tries < 100; tries += 1)
      await new Promise((resolve) => setTimeout(resolve, 10));
    await expect(ask(port, "/live/recent")).rejects.toMatchObject({ code: "ECONNREFUSED" });
    setToolActivity(true);
    for (let tries = 0; feed.addresses().length === 0 && tries < 100; tries += 1)
      await new Promise((resolve) => setTimeout(resolve, 10));
    expect(portOf(feed)).toBe(port);
    expect((await ask(port, "/live/recent")).status).toBe(200);
  });
});

describe("who reads the page", () => {
  const ours = async (address: string) => address === "100.74.138.74";

  it("lets in this computer and the captain's own tailnet device, and no one else", async () => {
    expect(await feedAdmits("127.0.0.1", ours)).toBe(true);
    expect(await feedAdmits("::ffff:127.0.0.1", ours)).toBe(true);
    expect(await feedAdmits("100.74.138.74", ours)).toBe(true);
    expect(await feedAdmits("100.101.7.20", ours)).toBe(false);
    expect(await feedAdmits("192.168.1.40", ours)).toBe(false);
    expect(await feedAdmits(undefined, ours)).toBe(false);
  });
});
