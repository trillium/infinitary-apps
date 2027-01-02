import { createPrivateKey, type KeyObject, sign } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { connect } from "node:http2";
import { join } from "node:path";
import type {
  PhonePushAnswer,
  PhonePushRegistration,
  PhonePushRelayRequest,
} from "@shared/phonePush";

/**
 * Card pushes to the fork's own iPhone builds (docs/phone-push.md, "The
 * fork's own iPhone builds"). Infinitary's relay can push only to the App
 * Store app, so this computer signs a push to one of these builds with their
 * team's Apple push key and posts it to Apple itself. What it posts is sealed
 * as for the relay: Apple reads a push address and sealed bytes, never a
 * card's words.
 */

/** Each build by the name its grants carry (`INF_DEVICE_SUFFIX`), with the app id Apple pushes to. */
const OWN_PUSH_APPS = {
  alpha: "com.trillium.infinitary",
  stable: "com.trillium.infinitary.stable",
} as const;
type OwnPushBuild = keyof typeof OWN_PUSH_APPS;

/** The Apple team both builds are signed by, which the key belongs to. */
const OWN_PUSH_TEAM = "85PWBA3B59";

/** Where the key waits, beside the device list, under the name Apple gives the file, which holds its key id. */
export const OWN_PUSH_KEY_FOLDER = "fork_push-key";
const KEY_FILE = /^AuthKey_([A-Z0-9]{10})\.p8$/;

/** Apple refuses a signed token older than an hour, and one renewed more than once in 20 minutes. */
const TOKEN_LASTS_MS = 50 * 60_000;

/** How long Apple keeps a card push for a phone it cannot reach. */
const CARD_KEPT_S = 86_400;

/**
 * A grant one of these builds writes for itself (`PhoneOwnPush.grant`): the
 * shape of the relay's, so the registration and its saved file stay as an
 * older app reads them, with the build's name and the start of the push
 * address in place of the relay's signature.
 */
const OWN_GRANT = /^\d{10}\.own-(alpha|stable)-[0-9a-f]{32,33}$/;

/** Which of the fork's builds wrote this grant; undefined for one of the relay's. */
export function ownPushBuild(grant: string): OwnPushBuild | undefined {
  return OWN_GRANT.exec(grant)?.[1] as OwnPushBuild | undefined;
}

type Signer = { id: string; key: KeyObject };

export class OwnPush {
  /** Apple's address, replaced by a test's stand-in. */
  apple = (environment: PhonePushRelayRequest["environment"]): string =>
    environment === "development"
      ? "https://api.sandbox.push.apple.com"
      : "https://api.push.apple.com";
  private token: { text: string; keyId: string; at: number } | undefined;

  constructor(
    readonly folder: string,
    private readonly now: () => number,
    private readonly onProblem: (text: string) => void,
  ) {}

  /** Tells one of these builds, with the answer to its hand-over, whether the key is here, for its Notifications page. */
  async answer(
    registration: PhonePushRegistration | null,
    answer: PhonePushAnswer,
  ): Promise<PhonePushAnswer> {
    if (!answer.kept || !registration || !ownPushBuild(registration.grant)) return answer;
    return { ...answer, own: (await this.signer()) ? "ready" : "no-key" };
  }

  /**
   * Stands in for `fetch` in the phone sender: a request whose grant one of
   * these builds wrote goes to Apple and answers with the relay's own
   * statuses, and any other goes to the relay untouched.
   */
  readonly fetch: typeof fetch = async (input, init) => {
    const request = JSON.parse(String(init?.body)) as PhonePushRelayRequest;
    const build = ownPushBuild(request.grant);
    if (!build) return fetch(input, init);
    const signer = await this.signer();
    if (!signer) return new Response(null, { status: 502 });
    const withdrawal = new URL(String(input)).pathname.endsWith("/withdraw");
    const { status, reason } = await postToApple(
      this.apple(request.environment),
      {
        ":path": `/3/device/${request.token}`,
        // i18n-exempt: a header Apple reads
        authorization: `bearer ${this.signedToken(signer)}`,
        "apns-topic": OWN_PUSH_APPS[build],
        // Apple takes a background push at priority 5 only. Kept for an offline phone, it would take the place of a card push.
        "apns-push-type": withdrawal ? "background" : "alert",
        "apns-priority": withdrawal ? "5" : "10",
        "apns-expiration": withdrawal ? "0" : String(Math.floor(this.now() / 1000) + CARD_KEPT_S),
      },
      JSON.stringify({
        aps: withdrawal
          ? { "content-available": 1 }
          : // i18n-exempt: the relay's own fallback words, which the phone replaces with the card's
            { alert: { body: "A card is ready" }, sound: "default", "mutable-content": 1 },
        sealed: request.sealed,
      }),
      init?.signal ?? undefined,
    );
    if (status === 200) return new Response(null, { status: 204 });
    // i18n-exempt: a log line, never shown to a person
    this.onProblem(`Apple refused a push with ${status}${reason ? ` ${reason}` : ""}`);
    if (reason === "ExpiredProviderToken") this.token = undefined;
    return new Response(null, { status: relayStatus(status, reason) });
  };

  /** Read for each use, so a key put in the folder, or taken out, counts from the next card. */
  private async signer(): Promise<Signer | undefined> {
    // No folder is how a computer without the key looks.
    const names = await readdir(this.folder).catch((): string[] => []);
    for (const name of names.toSorted()) {
      const id = KEY_FILE.exec(name)?.[1];
      if (!id) continue;
      try {
        const key = createPrivateKey(await readFile(join(this.folder, name)));
        if (key.asymmetricKeyDetails?.namedCurve === "prime256v1") return { id, key };
      } catch {
        // Said below, as a key of another kind is.
      }
      // i18n-exempt: a log line, never shown to a person
      this.onProblem(`the Apple push key ${id} cannot be read`);
    }
    return undefined;
  }

  /** Apple's provider token: a JWT signed with the team's key, used again until it is near its hour. */
  private signedToken({ id, key }: Signer): string {
    const now = this.now();
    if (this.token?.keyId === id && now - this.token.at < TOKEN_LASTS_MS) return this.token.text;
    const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    const claims = { iss: OWN_PUSH_TEAM, iat: Math.floor(now / 1000) };
    const unsigned = `${part({ alg: "ES256", kid: id })}.${part(claims)}`;
    // A JWT carries the signature's two numbers side by side, not in DER.
    const signature = sign("sha256", Buffer.from(unsigned), { key, dsaEncoding: "ieee-p1363" });
    const text = `${unsigned}.${signature.toString("base64url")}`;
    this.token = { text, keyId: id, at: now };
    return text;
  }
}

/**
 * Apple's answer as the relay would give it (docs/phone-push.md, "What the
 * relay receives"), which the sender acts on. An address Apple does not take
 * is gone, so the phone hands another. A refused key is this computer's to
 * put right: passed on as 403 it would forget the phone's registration.
 */
function relayStatus(status: number, reason: string | undefined): number {
  if (status === 410 || reason === "BadDeviceToken" || reason === "DeviceTokenNotForTopic")
    return 410;
  return status === 429 ? 429 : 502;
}

/**
 * One push over a connection of its own: a computer sends a few an hour, and
 * one kept open through a sleep would take the next card with it.
 */
function postToApple(
  origin: string,
  headers: Record<string, string>,
  body: string,
  signal: AbortSignal | undefined,
): Promise<{ status: number; reason?: string }> {
  return new Promise((resolve, reject) => {
    const session = connect(origin);
    const fail = (error: Error) => {
      session.destroy();
      reject(error);
    };
    session.on("error", fail);
    const request = session.request({ ":method": "POST", ...headers }, signal ? { signal } : {});
    let status = 0;
    let answer = "";
    request.setEncoding("utf8");
    request.on("error", fail);
    request.on("response", (answered) => {
      status = Number(answered[":status"]);
    });
    request.on("data", (chunk: string) => {
      answer += chunk;
    });
    request.on("end", () => {
      session.close();
      const reason = /"reason"\s*:\s*"(\w+)"/.exec(answer)?.[1];
      resolve(reason ? { status, reason } : { status });
    });
    request.end(body);
  });
}
