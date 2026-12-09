import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { describe, expect, it } from "vitest";
import { ACCOUNT_A, ACCOUNT_B } from "../../../tests/helpers/policyAnswer";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { CLAUDE_FOLDER_FILE } from "../claude/claudeAuth";
import type { LoginRead } from "../claude/claudeTokenLoginRead";
import { OWN_FOLDER_PREFIX } from "../claude/claudeTranscript";
import { setupTokenAccountId } from "../claude/setupTokens";
import type { TokenLogin } from "../claude/tokenLogin";
import type { AccountRecord } from "./accountRecord";
import { SetupTokenAccounts } from "./setupTokenAccounts";

/**
 * FORK-65's plan: a row keeps the name the captain gives it, shows the login
 * its token signs in as, joins a signed-in account only when that login is
 * the account's, leaves a second file for a served login unused, and a new
 * file waits paused. A file name need not be an email. The client is a
 * stand-in that answers with the login a made-up token is set to have.
 */

const LOGIN = (ids: { account: string; organization: string }): TokenLogin => ({
  ...ids,
  source: "policy",
});

type World = {
  root: string;
  tokens: string;
  terminal: string;
  accounts: AccountRecord[];
  adopted: SetupTokenAccounts;
  reads: string[];
};

function world(logins: Record<string, LoginRead>, existing: AccountRecord[] = []): World {
  const root = scratchDir("setup-token-logins-");
  const tokens = join(root, "tokens");
  const terminal = join(root, ".claude");
  mkdirSync(tokens, { mode: 0o700 });
  mkdirSync(terminal, { mode: 0o700 });
  const accounts = existing;
  const reads: string[] = [];
  const adopted = new SetupTokenAccounts({
    accounts: () => accounts,
    live: () => accounts.filter((account) => account.enabled),
    storeDir: (_providerId, id) => join(root, "stores", id),
    forget: (account) => {
      accounts.splice(accounts.indexOf(account), 1);
    },
    save: () => {},
    unread: () => false,
    now: () => 1_700_000_000_000,
  });
  adopted.configure({
    pauseNew: true,
    loginsFile: join(root, "logins.json"),
    read: async (token) => {
      reads.push(token);
      return logins[token] ?? { turn: false };
    },
  });
  return { root, tokens, terminal, accounts, adopted, reads };
}

function file(w: World, name: string, token: string): void {
  writeFileSync(join(w.tokens, `${name}.token`), `${token}\n`, { mode: 0o600 });
}

/** A signed-in account whose own folder names this login, as the client's own login file does. */
function signedIn(w: World, id: string, email: string, ids = ACCOUNT_A): AccountRecord {
  const store = join(w.root, "stores", id);
  const login = join(w.root, `${OWN_FOLDER_PREFIX}${id}`);
  mkdirSync(store, { recursive: true, mode: 0o700 });
  mkdirSync(login, { recursive: true, mode: 0o700 });
  writeFileSync(
    join(login, ".claude.json"),
    JSON.stringify({
      oauthAccount: {
        emailAddress: email,
        accountUuid: ids.account,
        organizationUuid: ids.organization,
      },
    }),
    { mode: 0o600 },
  );
  writeFileSync(
    join(store, CLAUDE_FOLDER_FILE),
    `${JSON.stringify({ version: 1, configDir: login })}\n`,
    { mode: 0o600 },
  );
  const row: AccountRecord = {
    id,
    providerId: CLAUDE_PROVIDER_ID,
    kind: "subscription_oauth",
    label: email,
    enabled: true,
    createdAt: 1,
  };
  w.accounts.push(row);
  return row;
}

describe("a token row's name", () => {
  it("starts as the file name without .token, which need not be an email", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    file(w, "studio laptop", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.accounts.map((account) => account.label)).toEqual(["studio laptop"]);
    expect(w.accounts[0]?.id).toBe(setupTokenAccountId("studio laptop"));
  });

  it("keeps a name the captain gave it when the folder is adopted again", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    file(w, "studio laptop", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    const row = w.accounts[0];
    if (!row) throw new Error("not adopted");
    row.label = "Studio";
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.accounts.map((account) => account.label)).toEqual(["Studio"]);
    expect(w.adopted.fileState("studio laptop.token")?.name).toBe("Studio");
  });
});

describe("the login a token row shows", () => {
  it("is named by 'Claude account' and 8 hex digits when no login file names the account", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    const state = w.adopted.fileState("work-a.token");
    expect(state?.login?.account).toBe(ACCOUNT_A.account);
    expect(state?.login?.email).toBeUndefined();
  });

  it("is named by email when a login file on the computer names the same account", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    signedIn(w, "acct_other", "grace@example.com");
    // The signed-in account is the login's account, so the file joins it.
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.adopted.fileState("work-a.token")?.login?.email).toBe("grace@example.com");
  });

  it("says when one short turn read it", async () => {
    const w = world({ "tok-a": { login: { ...ACCOUNT_A, source: "turn" }, turn: true } });
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.adopted.fileState("work-a.token")?.viaTurn).toBe(true);
  });

  it("reads each token once: the next adoption uses the kept login", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.reads).toEqual(["tok-a"]);
  });

  it("is left unread, and the file still gets its row, when the client says nothing", async () => {
    const w = world({});
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.accounts).toHaveLength(1);
    expect(w.adopted.fileState("work-a.token")?.login).toBeUndefined();
  });
});

describe("which row a file joins", () => {
  it("joins a signed-in account whose login is the token's, whatever the file is named", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    signedIn(w, "acct_grace", "grace@example.com");
    file(w, "renamed-by-hand", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.accounts.map((account) => account.id)).toEqual(["acct_grace"]);
    expect(w.adopted.has("acct_grace")).toBe(true);
  });

  it("splits a file named for an account's email into its own row when its login is another account's", async () => {
    const w = world({ "tok-b": { login: LOGIN(ACCOUNT_B), turn: false } });
    signedIn(w, "acct_grace", "grace@example.com");
    file(w, "grace@example.com", "tok-b");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.adopted.has("acct_grace")).toBe(false);
    expect(w.accounts.map((account) => account.id).sort()).toEqual(
      ["acct_grace", setupTokenAccountId("grace@example.com")].sort(),
    );
  });

  it("does not join an account whose login cannot be compared with the token's", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    const row = signedIn(w, "acct_grace", "grace@example.com");
    // Its login file names an email only, so nothing says it is the token's account.
    writeFileSync(
      join(w.root, `${OWN_FOLDER_PREFIX}acct_grace`, ".claude.json"),
      JSON.stringify({ oauthAccount: { emailAddress: "grace@example.com" } }),
    );
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(w.adopted.has(row.id)).toBe(false);
    expect(w.accounts).toHaveLength(2);
  });

  it("leaves a second file for a served login unused and names it", async () => {
    const same = { login: LOGIN(ACCOUNT_A), turn: false };
    const w = world({ "tok-1": same, "tok-2": same });
    file(w, "first", "tok-1");
    file(w, "second", "tok-2");
    const skipped = await w.adopted.adopt(w.tokens, w.terminal);
    expect(skipped).toEqual(["second.token"]);
    expect(w.accounts.map((account) => account.label)).toEqual(["first"]);
    expect(w.adopted.fileState("second.token")?.unused).toBe(true);
  });
});

describe("a name that holds a different email", () => {
  it("warns on the file and its row", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    signedIn(w, "acct_grace", "grace@example.com");
    file(w, "ada@example.com", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    const row = w.accounts.find((account) => account.id === "acct_grace");
    if (row) row.label = "ada@example.com";
    expect(w.adopted.fileState("ada@example.com.token")?.warning).toBe(true);
  });
});

describe("first use", () => {
  it("adds a new file's row paused, and no turn can take it until it is resumed", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    const row = w.accounts[0];
    if (!row) throw new Error("not adopted");
    expect(row.enabled).toBe(false);
    expect(w.adopted.token(row.id)).toBeUndefined();
    row.enabled = true;
    expect(w.adopted.token(row.id)).toBe("tok-a");
  });

  it("leaves a row that already exists as it is", async () => {
    const w = world({ "tok-a": { login: LOGIN(ACCOUNT_A), turn: false } });
    const row = signedIn(w, "acct_grace", "grace@example.com");
    file(w, "work-a", "tok-a");
    await w.adopted.adopt(w.tokens, w.terminal);
    expect(row.enabled).toBe(true);
  });
});
