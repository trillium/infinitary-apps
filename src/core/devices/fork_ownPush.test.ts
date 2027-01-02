import { generateKeyPairSync, type KeyObject, randomBytes, verify } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Http2Server, type IncomingHttpHeaders } from "node:http2";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Card } from "@shared/cards";
import { PHONE_PUSH_RELAY, type PhonePushRegistration } from "@shared/phonePush";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PhonePushes } from "../phonePush";
import { OWN_PUSH_KEY_FOLDER } from "./fork_ownPush";
import { PairingPushRecords } from "./fork_ownPushRecords";

/**
 * Card pushes to the fork's own iPhone builds (docs/phone-push.md, "The
 * fork's own iPhone builds"). Intent: the captain's "Fix this for our
 * release", sent with the iPhone's Notifications page saying their build
 * sends none. The real phone sender and the real push records run here;
 * Apple is a stand-in HTTP/2 server that answers with the words Apple's own
 * service gave, and the relay is a `fetch` that fails the test when called.
 */

const KEY_ID = "K7Q2M4X9PD";
const PHONE = "phone-1";
const ENTRIES = [{ id: PHONE }];
const NOW = Date.UTC(2027, 0, 1, 22, 17);
const TOKEN = "5f3c8e1a9b2d4c6e8f0a1b3c5d7e9f1a2b4c6d8e0f1a3b5c7d9e1f2a4b6c8d0e";

/** What the alpha hands its computer: its grant names the build and the start of its push address. */
function alpha(over: Partial<PhonePushRegistration> = {}): PhonePushRegistration {
  return {
    token: TOKEN,
    environment: "development",
    grant: "1801433820.own-alpha-5f3c8e1a9b2d4c6e8f0a1b3c5d7e9f1a2",
    key: randomBytes(32).toString("base64url"),
    withdrawals: true,
    ...over,
  } as PhonePushRegistration;
}

type Sent = { headers: IncomingHttpHeaders; body: Record<string, unknown> };

let dir: string;
let server: Http2Server;
let sent: Sent[];
let answers: { status: number; body?: string }[];
let problems: string[];
let publicKey: KeyObject;
let records: PairingPushRecords;

function putKey(): void {
  const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
  publicKey = pair.publicKey;
  mkdirSync(join(dir, OWN_PUSH_KEY_FOLDER), { recursive: true });
  writeFileSync(
    join(dir, OWN_PUSH_KEY_FOLDER, `AuthKey_${KEY_ID}.p8`),
    pair.privateKey.export({ type: "pkcs8", format: "pem" }),
  );
}

/** The phone's hand-over as the home answers it (`answerPhoneAsk`). */
function hand(registration: PhonePushRegistration) {
  return records.own.answer(registration, records.set(PHONE, registration));
}

function sender(): PhonePushes {
  return new PhonePushes({
    targets: () => records.targets(ENTRIES),
    forget: (deviceId, grant) => records.forget(deviceId, grant),
    relay: PHONE_PUSH_RELAY,
    fetch: records.own.fetch,
    now: () => NOW,
    onProblem: (text) => problems.push(text),
  });
}

const NOTICE = {
  kind: "card",
  cardId: "card-quay",
  title: "Decision · Harbour survey",
  body: "Which quay first?\nThe east quay or the west quay.",
} as const;

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "fork-own-push-"));
  sent = [];
  answers = [];
  problems = [];
  server = createServer();
  server.on("stream", (stream, headers) => {
    let text = "";
    stream.setEncoding("utf8");
    stream.on("data", (chunk: string) => {
      text += chunk;
    });
    stream.on("end", () => {
      sent.push({ headers, body: JSON.parse(text) });
      const answer = answers.shift() ?? { status: 200 };
      stream.respond({ ":status": answer.status });
      stream.end(answer.body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  records = new PairingPushRecords(
    dir,
    () => NOW,
    (file, value) => writeFileSync(join(dir, file), JSON.stringify(value)),
    (text) => problems.push(text),
    "harbour-mac",
  );
  records.load();
  records.own.apple = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  rmSync(dir, { recursive: true, force: true });
});

describe("card pushes to the fork's own iPhone builds", () => {
  it("sends a card to Apple under the team's key, for the build that asked", async () => {
    putKey();
    expect(await hand(alpha())).toEqual({ kept: true, own: "ready" });
    const pushes = sender();
    pushes.send(NOTICE);
    await pushes.settled();

    expect(problems).toEqual([]);
    expect(sent).toHaveLength(1);
    const [{ headers, body }] = sent as [Sent];
    expect(headers[":path"]).toBe(`/3/device/${TOKEN}`);
    expect(headers["apns-topic"]).toBe("com.trillium.infinitary");
    expect(headers["apns-push-type"]).toBe("alert");
    expect(headers["apns-priority"]).toBe("10");
    // The notification part opens the sealed text only when iOS is told the alert may change.
    expect(body.aps).toEqual({
      alert: { body: "A card is ready" },
      sound: "default",
      "mutable-content": 1,
    });
    expect(JSON.stringify(body)).not.toContain("quay");

    const [head, claims, signature] = String(headers.authorization)
      .replace("bearer ", "")
      .split(".") as [string, string, string];
    expect(JSON.parse(Buffer.from(head, "base64url").toString())).toEqual({
      alg: "ES256",
      kid: KEY_ID,
    });
    expect(JSON.parse(Buffer.from(claims, "base64url").toString())).toEqual({
      iss: "85PWBA3B59",
      iat: NOW / 1000,
    });
    expect(
      verify(
        "sha256",
        Buffer.from(`${head}.${claims}`),
        { key: publicKey, dsaEncoding: "ieee-p1363" },
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true);
  });

  it("names the stable build's own app to Apple", async () => {
    putKey();
    records.set(PHONE, alpha({ grant: "1801433820.own-stable-5f3c8e1a9b2d4c6e8f0a1b3c5d7e9f1a" }));
    const pushes = sender();
    pushes.send(NOTICE);
    await pushes.settled();
    expect(sent[0]?.headers["apns-topic"]).toBe("com.trillium.infinitary.stable");
  });

  it("withdraws a seen card's notification by a background push", async () => {
    putKey();
    records.set(PHONE, alpha());
    const pushes = sender();
    pushes.send(NOTICE);
    await pushes.settled();
    pushes.observe([{ id: NOTICE.cardId, currentUpdateSeen: true } as Card]);
    await pushes.settled();
    expect(sent).toHaveLength(2);
    expect(sent[1]?.headers["apns-push-type"]).toBe("background");
    expect(sent[1]?.headers["apns-priority"]).toBe("5");
    expect(sent[1]?.body.aps).toEqual({ "content-available": 1 });
  });

  it("says it has no key, sends nothing, and starts once the key is there", async () => {
    expect(await hand(alpha())).toEqual({ kept: true, own: "no-key" });
    const pushes = sender();
    pushes.send(NOTICE);
    await pushes.settled();
    expect(sent).toEqual([]);

    putKey();
    // No new hand-over from the phone: the next card goes.
    pushes.send(NOTICE);
    await pushes.settled();
    expect(sent).toHaveLength(1);
  });

  it("lets go of an address Apple no longer takes, and of no other", async () => {
    putKey();
    const registration = alpha();
    records.set(PHONE, registration);
    const pushes = sender();
    answers = [{ status: 403, body: '{"reason":"InvalidProviderToken"}' }];
    pushes.send(NOTICE);
    await pushes.settled();
    // A refused key is this computer's fault: the phone's registration stays.
    expect(records.targets(ENTRIES)).toHaveLength(1);
    expect(problems[0]).toBe("Apple refused a push with 403 InvalidProviderToken");

    answers = [{ status: 400, body: '{"reason":"BadDeviceToken"}' }];
    pushes.send(NOTICE);
    await pushes.settled();
    expect(records.targets(ENTRIES)).toEqual([]);
    expect(await hand(registration)).toEqual({ kept: false });
  });

  it("asks Infinitary's relay for no letters of these builds", () => {
    records.set(PHONE, alpha());
    expect(records.letterBoxes(ENTRIES)).toEqual([]);
    // An App Store app's box is still read.
    records.set(PHONE, alpha({ grant: `1801433820.${randomBytes(32).toString("base64url")}` }));
    expect(records.letterBoxes(ENTRIES)).toHaveLength(1);
  });
});
