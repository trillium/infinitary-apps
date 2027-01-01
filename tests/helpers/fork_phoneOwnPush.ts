import { generateKeyPairSync } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http2";
import { join } from "node:path";
import type { Core } from "@core/index";
import { claimedPort } from "./claimedPort";

/** One push as Apple's service takes it: the app it is for and its payload. */
type OwnPushed = { topic: string; type: string; payload: Record<string, unknown> };

const sent = new WeakMap<Core, OwnPushed[]>();

/**
 * The push-own part's computer side (docs/ios.md, "Card pushes in the fork's builds"): the test home gets an Apple
 * push key as a person's computer would, a file in its key folder, and a stand-in for Apple's push service, which hands
 * each alert to the part's simulator as Apple would. The home's real sender signs and posts to it. The stand-in checks
 * no signature: fork_ownPush.test.ts owns what Apple is sent.
 */
export async function ownPushCommand(
  core: Core,
  key: string,
  controls?: { push?: (payload: Record<string, unknown>) => Promise<void> },
): Promise<unknown> {
  const { devices } = core.services;
  const state = () => ({
    registered: devices.pushTargets().length > 0,
    topics: (sent.get(core) ?? []).filter(({ type }) => type === "alert").map(({ topic }) => topic),
  });
  if (key === "GET own-push-state") return state();
  if (key !== "POST own-push-key") return undefined;
  if (!controls?.push) throw new Error("Only the owned simulator launcher can push to the phone");
  const pushed: OwnPushed[] = [];
  sent.set(core, pushed);
  const server = createServer();
  server.on("stream", (stream, headers) => {
    let text = "";
    stream.setEncoding("utf8");
    stream.on("data", (chunk: string) => {
      text += chunk;
    });
    stream.on("end", () => {
      const payload = JSON.parse(text) as Record<string, unknown>;
      const type = String(headers["apns-push-type"]);
      pushed.push({ topic: String(headers["apns-topic"]), type, payload });
      stream.respond({ ":status": 200 });
      stream.end();
      // A simulator refuses a background push, as a withdrawal is ("Notification has no user visible content").
      if (type === "alert") void controls.push?.(payload);
    });
  });
  const port = await claimedPort();
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  // The home that started it ends with the part's process, which an open listener would keep alive.
  server.unref();
  const own = devices.ownPush();
  own.apple = () => `http://127.0.0.1:${port}`;
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  mkdirSync(own.folder, { recursive: true });
  writeFileSync(
    join(own.folder, "AuthKey_K7Q2M4X9PD.p8"),
    privateKey.export({ type: "pkcs8", format: "pem" }),
    { mode: 0o600 },
  );
  return state();
}
