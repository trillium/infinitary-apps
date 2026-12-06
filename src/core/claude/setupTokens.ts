import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import { ACCOUNT_LABEL_MAX } from "@shared/accounts";
import * as m from "@shared/i18n/messages.generated";
import type { QuotaProviderView, QuotaSnapshotView } from "@shared/quota";
import { contractChange } from "../connection/contractChanges";

/** A work computer adopted this Claude account from a setup-token file (`setup-tokens-on-work.md`). */
export const SETUP_TOKENS = contractChange("setup-tokens-on-work");

/** The folder each work Mac already keeps its setup-token files in. */
export function setupTokenDir(): string {
  return join(homedir(), ".config", "claude-tokens");
}

/** The marker in an account's store: the file name only, never the token. */
export const SETUP_TOKEN_FILE = "setup-token.json";

export type SetupTokenFile = { email: string; file: string };

const TOKEN_SUFFIX = ".token";

/**
 * The setup-token files in `dir`, by the email each file is named for.
 * An empty file, a missing folder and a name that is not one file are skipped.
 * The token text is read only to see that the file has one, then dropped.
 */
export function listSetupTokenFiles(dir: string): SetupTokenFile[] {
  if (!existsSync(dir)) return [];
  const found: SetupTokenFile[] = [];
  for (const name of readdirSync(dir)) {
    if (basename(name) !== name || !name.endsWith(TOKEN_SUFFIX)) continue;
    const email = name.slice(0, -TOKEN_SUFFIX.length);
    if (!email || email.includes("/") || email.includes("\\")) continue;
    let text = "";
    try {
      text = readFileSync(join(dir, name), "utf8").trim();
    } catch {
      continue;
    }
    if (!text) continue;
    found.push({ email, file: name });
  }
  return found.sort((left, right) => left.email.localeCompare(right.email));
}

/** Stable across restarts, so a later start finds the same account. */
export function setupTokenAccountId(email: string): string {
  return `acct_${createHash("sha256").update(email).digest("hex").slice(0, 12)}`;
}

export function setupTokenLabel(email: string): string {
  return email.slice(0, ACCOUNT_LABEL_MAX);
}

export function readSetupTokenMarker(accountDir: string): { file: string } | undefined {
  const path = join(accountDir, SETUP_TOKEN_FILE);
  if (!existsSync(path)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as { file?: unknown };
    if (
      typeof parsed.file !== "string" ||
      basename(parsed.file) !== parsed.file ||
      !parsed.file.endsWith(TOKEN_SUFFIX)
    )
      return undefined;
    return { file: parsed.file };
  } catch {
    return undefined;
  }
}

/**
 * The token a session for this account would hand the client.
 * A missing or empty file refuses the open: there is no other credential to fall back to.
 */
export function readSetupToken(tokenDir: string, file: string): string {
  const name = basename(file);
  if (name !== file || !name.endsWith(TOKEN_SUFFIX)) throw new Error(m.accountsSetupTokenMissing());
  let text = "";
  try {
    text = readFileSync(join(tokenDir, name), "utf8").trim();
  } catch {
    throw new Error(m.accountsSetupTokenMissing());
  }
  if (!text) throw new Error(m.accountsSetupTokenMissing());
  return text;
}

/** The client's stderr must not keep the token (`session-uses-file`). */
export function redactSetupToken(text: string, token: string | undefined): string {
  // i18n-exempt: stands in for the token in a log line, never shown to a person
  return token ? text.split(token).join("[setup token]") : text;
}

export type SetupTokenAccount = { id: string; label: string };

/** Claude readings the home may send: the email and the windows, never a token or a home account id. */
export function homeAllowanceReadings(
  snapshot: QuotaSnapshotView | null | undefined,
): QuotaProviderView[] {
  if (!snapshot) return [];
  return snapshot.providers
    .filter((row) => row.provider === "claude")
    .map(
      ({ accountId: _id, credits: _credits, savedResets: _saved, reason: _reason, ...rest }) =>
        rest,
    );
}

function sameEmail(left: string | undefined, right: string): boolean {
  return (
    left !== undefined && left.localeCompare(right, undefined, { sensitivity: "accent" }) === 0
  );
}

/**
 * The MacBook's Claude readings, written onto the work computer's own account ids.
 * A reading matches the email the token file is named for. A reading for any other account is left out.
 */
export function overlaySetupTokenAllowance(
  snapshot: QuotaSnapshotView | null,
  readings: readonly QuotaProviderView[],
  accounts: readonly SetupTokenAccount[],
  now: number,
): QuotaSnapshotView | null {
  if (accounts.length === 0 || readings.length === 0) return snapshot;
  const matched: QuotaProviderView[] = [];
  for (const account of accounts) {
    const reading = readings.find(
      (row) =>
        row.provider === "claude" &&
        (sameEmail(row.account, account.label) || sameEmail(row.accountLabel, account.label)),
    );
    if (!reading) continue;
    const { accountId: _homeId, ...rest } = reading;
    matched.push({
      ...rest,
      provider: "claude",
      accountId: account.id,
      accountLabel: account.label,
      account: reading.account ?? account.label,
    });
  }
  if (matched.length === 0) return snapshot;
  const kept = (snapshot?.providers ?? []).filter(
    (row) => row.provider !== "claude" || !accounts.some((account) => account.id === row.accountId),
  );
  return {
    generatedAt: snapshot?.generatedAt ?? new Date(now).toISOString(),
    fetchedAt: snapshot?.fetchedAt ?? now,
    providers: [...kept, ...matched],
  };
}
