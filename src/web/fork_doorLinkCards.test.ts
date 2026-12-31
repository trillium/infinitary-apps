import { generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import { cardSchema } from "@shared/cards";
import { PROTOCOL_VERSION } from "@shared/protocolVersion";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { home } from "../../tests/helpers/connectionHome";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { BrowserPairing } from "../core/browsers/browserPairing";
import { CONTRACT_CHANGES, changeLists } from "../core/connection/contractChanges";
import { DoorLink } from "./doorLink";

afterEach(() => vi.unstubAllGlobals());

const card = (title: string) =>
  cardSchema.parse({
    id: "card-secrets-ask",
    title,
    author: "firstmate",
    priority: 15,
    meta: "First mate",
    body: "<p>Upload the build to TestFlight</p>",
    actions: [],
    status: "ready",
    createdAt: 1000,
    seen: true,
  });

/**
 * A card that changed twice stood still in a paired browser until a reload
 * (FORK-2209): the page's hello says every change of the home that served it,
 * `card-deltas` among them, and the page turns no delta back into the list
 * (docs/connection.md, "The card list as what changed"). The page's own link
 * dials a real home here; only the challenge the browser door answers is a
 * stand-in, since the door hands on the socket once it has checked the key.
 */
it("draws every change of a card in a paired browser, not only the first list it is sent", async () => {
  const browsers = new BrowserPairing({ dir: scratchDir("infinitary-browser-cards-") });
  onTestFinished(() => browsers.close());
  const claimed = browsers.claim({
    code: browsers.invite().code,
    publicKey: generateKeyPairSync("ec", { namedCurve: "prime256v1" })
      .publicKey.export({ format: "der", type: "spki" })
      .toString("base64url"),
    name: "Chrome on a Mac",
  });
  if (!claimed.ok) throw new Error(`not paired: ${claimed.refused}`);
  const at = await home({ browsers, localDoor: scratchDir("browser-cards-local-") });
  await at.connection.settled();
  const door = createServer();
  door.on("upgrade", (request, socket, head) =>
    at.connection.acceptBrowser?.(request, socket, head, claimed.browserId),
  );
  await new Promise<void>((done) => door.listen(0, "127.0.0.1", done));
  onTestFinished(() => new Promise<void>((done) => door.close(() => done())));
  const address = door.address();
  if (!address || typeof address === "string") throw new Error("the door has no port");
  vi.stubGlobal("fetch", async () => Response.json({ nonce: "n".repeat(43) }));

  const titles: string[] = [];
  let reached = () => {};
  const welcomed = new Promise<void>((done) => {
    reached = done;
  });
  const link = new DoorLink({
    facts: {
      scripts: [],
      styles: [],
      origin: `http://127.0.0.1:${address.port}`,
      protocolVersion: PROTOCOL_VERSION,
      appVersion: "0.8.23",
      ...changeLists(CONTRACT_CHANGES.names),
    },
    key: {
      browserId: claimed.browserId,
      keys: (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, [
        "sign",
        "verify",
      ])) as CryptoKeyPair,
    },
    onPush: (channel, payload) => {
      if (channel === "inf:cards") titles.push((payload as { title: string }[])[0]?.title ?? "");
    },
    onContact: (_contact, welcome) => {
      if (welcome) reached();
    },
    onDropped: () => {},
    onEnding: () => {},
    onControlOff: () => {},
  });
  // Before the door's own close, which waits for the page's connection to end.
  onTestFinished(async () => {
    link.leave();
    await vi.waitFor(() => expect(browsers.list()).toEqual([]));
    await browsers.saved();
  });
  link.start();
  await welcomed;
  for (const title of ["Waiting", "Filled from a file", "Saved"])
    at.events.emit("inf:cards", [card(title)]);
  await vi.waitFor(() => expect(titles).toEqual(["Waiting", "Filled from a file", "Saved"]));
});
