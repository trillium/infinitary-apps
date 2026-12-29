import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { home } from "../../../tests/helpers/connectionHome";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { CONTRACT_CHANGES } from "../connection/contractChanges";
import { dialHome } from "../devices/dial";
import { HomeLink, INTERACTION_TRAIL } from "../devices/homeLink";
import type { CoreDispatch } from "../dispatcher";
import { HomeTrail } from "./homeTrail";
import { asInteraction } from "./scope";
import { readTrail } from "./trailLog";

/**
 * One correlation id across the window, the app and the controlled first
 * mate (the captain's build request, item 5): a request a press started
 * reaches the home naming that press, and the home keeps it and its answer
 * under the same id. Each test drives the real view link against the real
 * home connection over loopback TLS.
 */

const PRESS = "3f9a0c1e7b2d4a68";
const HOME_SELF = { app: "0.8.14", build: "4c2e91d", os: "darwin 26.1 arm64" };

const links: HomeLink[] = [];
afterEach(() => {
  for (const link of links.splice(0)) link.close();
});

const dispatch = (async (channel) => {
  if (channel === "inf:cards:act") return { ok: true };
  if (channel === "inf:cards:show") throw new Error("No card with that id");
  throw new Error(`Rejected ${channel}`);
}) as CoreDispatch;

async function viewAt(changes?: string[]) {
  const path = join(scratchDir("home-trail-"), "logs", "home-trail.jsonl");
  const trail = new HomeTrail(path, HOME_SELF, "10.1.0", "darwin");
  const at = await home({ dispatch, trail, ...(changes ? { changes } : {}) });
  const sent: Record<string, unknown>[] = [];
  const link = new HomeLink({
    grant: await at.join(),
    dial: async (dialing) => {
      const socket = await dialHome(dialing);
      const send = socket.send.bind(socket) as (...args: unknown[]) => void;
      // A long frame goes as the fragments of one message, `fin` on its last.
      let fragments: Buffer[] = [];
      socket.send = ((data: string | Buffer, sending?: { fin?: boolean }, ...rest: unknown[]) => {
        fragments.push(Buffer.from(data as Buffer));
        if (sending?.fin !== false) {
          sent.push(JSON.parse(Buffer.concat(fragments).toString("utf8")));
          fragments = [];
        }
        return send(data, sending, ...rest);
      }) as typeof socket.send;
      return socket;
    },
    onPush: () => {},
    retryMs: [20],
    pingMs: 60_000,
  });
  links.push(link);
  link.start();
  await expect.poll(() => link.state().contact, { timeout: 4_000, interval: 10 }).toBe("in-reach");
  return {
    link,
    asked: () => sent.filter((frame) => frame.t === "invoke"),
    records: () => readTrail(path, 0),
  };
}

describe("a request a press started, at the first mate's home", () => {
  it("reaches the home under the press's id, which keeps it and its answer", async () => {
    const view = await viewAt();
    await asInteraction(PRESS, () => view.link.invoke("inf:cards:act", ["c-81d2", "show-card"]));
    expect(view.asked().at(-1)).toMatchObject({ channel: "inf:cards:act", trail: PRESS });
    expect(view.records()).toEqual([
      expect.objectContaining({
        kind: "handler",
        id: PRESS,
        side: "home",
        action: "inf:cards:act",
      }),
      expect.objectContaining({
        kind: "outcome",
        id: PRESS,
        side: "home",
        result: "success",
        message: "inf:cards:act answered",
      }),
    ]);
    expect(view.records()[0]?.env).toEqual({
      ...HOME_SELF,
      controlled: { app: "0.8.14", contract: "10.1.0", platform: "darwin" },
    });
  });

  it("keeps the home's failure under the press", async () => {
    const view = await viewAt();
    await expect(
      asInteraction(PRESS, () => view.link.invoke("inf:cards:show", ["c-81d2"])),
    ).rejects.toThrow("No card with that id");
    expect(view.records().at(-1)).toMatchObject({
      kind: "outcome",
      id: PRESS,
      result: "error",
      message: "inf:cards:show: No card with that id",
    });
  });

  it("keeps nothing of a request no press started", async () => {
    const view = await viewAt();
    await view.link.invoke("inf:cards:act", ["c-81d2", "show-card"]);
    expect(view.asked().at(-1)).not.toHaveProperty("trail");
    expect(view.records()).toEqual([]);
  });

  it("names no press to a home that does not list the change", async () => {
    const view = await viewAt(CONTRACT_CHANGES.names.filter((name) => name !== INTERACTION_TRAIL));
    await asInteraction(PRESS, () => view.link.invoke("inf:cards:act", ["c-81d2", "show-card"]));
    expect(view.asked().at(-1)).not.toHaveProperty("trail");
    expect(view.records()).toEqual([]);
  });
});
