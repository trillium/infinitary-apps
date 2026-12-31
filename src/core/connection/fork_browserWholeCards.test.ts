import { generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import { type Card, cardSchema } from "@shared/cards";
import { SPELLINGS } from "@shared/codeNames";
import { PROTOCOL_VERSION } from "@shared/protocolVersion";
import { expect, it, onTestFinished, vi } from "vitest";
import { WebSocket } from "ws";
import { home } from "../../../tests/helpers/connectionHome";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { BrowserPairing } from "../browsers/browserPairing";
import { CONTRACT_CHANGES, changeLists } from "./contractChanges";
import { FramePartsReader } from "./frameParts";

// As the home reads its saved cards, and as they cross: a field with no value is not sent.
const card = (id: string, title: string): Card =>
  JSON.parse(
    JSON.stringify(
      cardSchema.parse({
        id,
        title,
        author: "firstmate",
        priority: 15,
        meta: "First mate",
        body: "<p>Upload the build to TestFlight</p>",
        actions: [],
        status: "ready",
        createdAt: 1000,
        seen: true,
      }),
    ),
  );
const PILOT = card("card-pilot", "Book the pilot boat");
const KEYS = card("card-keys", "Add App Store key to Secrets?");

/**
 * A changed card stood still in a paired browser until a reload (FORK-2209):
 * the page's hello says every change of the home that served it, `card-deltas`
 * among them, and the page turns no delta back into the list
 * (docs/connection.md, "The card list as what changed"). This reads the frames
 * a real home sends such a browser. The door before it, which checks the
 * browser's key, is a plain server here that hands every socket on.
 */
it("sends a paired browser the whole card list each time, though its hello says it reads deltas", async () => {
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

  const socket = new WebSocket(`ws://127.0.0.1:${address.port}/`);
  // Before the door's own close, which waits for this connection to end.
  onTestFinished(async () => {
    socket.terminate();
    await browsers.saved();
  });
  const parts = new FramePartsReader();
  const pushes: { channel: string; payload: unknown }[] = [];
  const welcomed = new Promise<void>((done) =>
    socket.on("message", (data) => {
      const text = parts.read(data as Buffer);
      if (text === undefined) return;
      const frame = JSON.parse(text) as { t: string; channel: string; payload: unknown };
      if (frame.t === "welcome") done();
      if (frame.t === "push") pushes.push({ channel: frame.channel, payload: frame.payload });
    }),
  );
  socket.on("open", () =>
    socket.send(
      JSON.stringify({
        t: "hello",
        protocolVersion: PROTOCOL_VERSION,
        as: "view",
        spellings: [...SPELLINGS],
        ...changeLists(CONTRACT_CHANGES.names),
      }),
    ),
  );
  await welcomed;

  const filled = { ...KEYS, title: "Filled from AuthKey_ABC123.p8" };
  at.events.emit("inf:cards", [PILOT, KEYS]);
  at.events.emit("inf:cards", [PILOT, filled]);
  await vi.waitFor(() => expect(pushes).toHaveLength(2));
  expect(pushes).toEqual([
    { channel: "inf:cards", payload: [PILOT, KEYS] },
    { channel: "inf:cards", payload: [PILOT, filled] },
  ]);
});
