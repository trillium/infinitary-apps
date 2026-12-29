import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AccountView } from "@shared/accounts";
import { setupTokenDigest } from "./claudeSetupToken";

/**
 * The Claude login a setup token really signs in as (docs/claude-client.md,
 * "Which login a token file is"). It is read only through the installed
 * client: the SDK's account info for the token's session, else the signed
 * policy answer the client keeps in the token's own folder. The app never
 * sends a request with a token (docs/architecture.md, 16.1). A token's value
 * never leaves this module's callers; a record is kept by its fingerprint.
 */

/** The client's signed policy answer, kept beside the login in its config folder. */
export const POLICY_ANSWER_FILE = "policy-limits.json.signature.json";

export type TokenLoginSource = "sdk" | "policy" | "turn";

export type TokenLogin = {
  /** The account's id, the answer's `sub`. Absent when only an email is known. */
  account?: string;
  /** The organization's id, the answer's `aud`. */
  organization?: string;
  /** The email, when the client or a login file on this computer names this account. */
  email?: string;
  source: TokenLoginSource;
};

/** What a login file on this computer says about who is signed in there. */
export type KnownLogin = { email?: string; account?: string; organization?: string };

function claimText(value: unknown): string | undefined {
  if (typeof value === "string" && value) return value;
  if (Array.isArray(value) && typeof value[0] === "string" && value[0]) return value[0];
  return undefined;
}

/** The account and organization a signed policy answer names. It never checks the signature: the client already did. */
export function parsePolicyAnswer(
  text: string,
): { account: string; organization?: string } | undefined {
  try {
    const jws = (JSON.parse(text) as { jws?: unknown }).jws;
    if (typeof jws !== "string") return undefined;
    const payload = jws.split(".")[1];
    if (!payload) return undefined;
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      sub?: unknown;
      aud?: unknown;
    };
    const account = claimText(claims.sub);
    if (!account) return undefined;
    const organization = claimText(claims.aud);
    return { account, ...(organization ? { organization } : {}) };
  } catch {
    return undefined;
  }
}

/**
 * The login the folder's signed answer names. With `since`, an answer the
 * client received no later than that moment is not read: it was kept for
 * whatever token the folder served before.
 */
export function readPolicyLogin(configDir: string, since?: number): TokenLogin | undefined {
  try {
    const text = readFileSync(join(configDir, POLICY_ANSWER_FILE), "utf8");
    if (since !== undefined) {
      const receivedAt = (JSON.parse(text) as { receivedAt?: unknown }).receivedAt;
      if (typeof receivedAt !== "number" || receivedAt <= since) return undefined;
    }
    const read = parsePolicyAnswer(text);
    return read ? { ...read, source: "policy" } : undefined;
  } catch {
    return undefined;
  }
}

/** Removes the client's kept policy answer, so the next start fetches it for the token now in the folder. */
export function forgetPolicyAnswer(configDir: string): void {
  for (const name of [POLICY_ANSWER_FILE, "policy-limits.json", "policy-limits.json.stamp.json"]) {
    rmSync(join(configDir, name), { force: true });
  }
}

/**
 * The known login that is this account, by id and then organization when both
 * sides name one. The email is taken only from a login file naming the same account.
 */
export function withKnownEmail(login: TokenLogin, known: readonly KnownLogin[]): TokenLogin {
  if (login.email || !login.account) return login;
  const match = known.find(
    (entry) =>
      entry.email !== undefined &&
      entry.account === login.account &&
      (login.organization === undefined ||
        entry.organization === undefined ||
        entry.organization === login.organization),
  );
  return match?.email ? { ...login, email: match.email } : login;
}

/** The row's login line: the email, else "Claude account" and eight hex digits of the account id. */
export function loginDisplay(login: TokenLogin, accountWord: string): string {
  if (login.email) return login.email;
  const digits = (login.account ?? "").replace(/[^0-9a-f]/gi, "").slice(0, 8);
  return digits ? `${accountWord} ${digits.toLowerCase()}` : accountWord;
}

/**
 * Whether two logins are one account: ids when both name one (and organizations
 * when both name one), else emails. Undefined when neither pair can say.
 */
export function sameLogin(left: KnownLogin, right: KnownLogin): boolean | undefined {
  if (left.account && right.account) {
    if (left.account !== right.account) return false;
    if (left.organization && right.organization) return left.organization === right.organization;
    return true;
  }
  if (left.email && right.email) return left.email.toLowerCase() === right.email.toLowerCase();
  return undefined;
}

/**
 * The ids an account row carries of its login: both or none, since an
 * account's id alone cannot tell the plans of its two organizations apart.
 */
export function loginIdsOf(
  login: { [id in "account" | "organization"]?: string | undefined } | undefined,
): Pick<AccountView, "loginIds"> {
  if (!login?.account || !login.organization) return {};
  return { loginIds: { account: login.account, organization: login.organization } };
}

/** Whether a name that holds an email is not the email its token's login is known to be. */
export function nameContradictsLogin(name: string, knownEmail: string | undefined): boolean {
  if (!knownEmail) return false;
  const named = /[^\s@]+@[^\s@]+\.[^\s@]+/.exec(name)?.[0];
  return named !== undefined && named.toLowerCase() !== knownEmail.toLowerCase();
}

type LoginBook = Record<string, { login?: TokenLogin; readAt: number; checked?: true }>;

/**
 * The logins read so far, by token fingerprint, so a restart reads none again.
 * A fingerprint whose check found no login is kept too: one check per file.
 */
export class TokenLoginBook {
  constructor(private readonly file: string) {}

  private load(): LoginBook {
    try {
      return JSON.parse(readFileSync(this.file, "utf8")) as LoginBook;
    } catch {
      return {};
    }
  }

  get(token: string): TokenLogin | undefined {
    return this.load()[setupTokenDigest(token)]?.login;
  }

  /** Whether a check already ran on this token and found no login. */
  checkedWithoutLogin(token: string): boolean {
    const entry = this.load()[setupTokenDigest(token)];
    return entry?.checked === true && !entry.login;
  }

  put(token: string, login: TokenLogin | undefined, readAt: number): void {
    const book = this.load();
    book[setupTokenDigest(token)] = login ? { login, readAt } : { readAt, checked: true };
    writeFileSync(this.file, `${JSON.stringify(book)}\n`, { mode: 0o600 });
  }
}
