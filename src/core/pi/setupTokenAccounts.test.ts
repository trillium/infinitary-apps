import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join } from "node:path";
import { asksOwnFolderSignIn } from "@shared/accounts";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { afterEach, describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { CLAUDE_FOLDER_FILE, readOwnFolder } from "../claude/claudeAuth";
import { OWN_FOLDER_PREFIX } from "../claude/claudeTranscript";
import { SETUP_TOKEN_FILE, setupTokenAccountId } from "../claude/setupTokens";
import type { AccountRecord } from "./accountRecord";
import { SetupTokenAccounts } from "./setupTokenAccounts";

/**
 * The captain's words (FORK-11): each `<email>.token` file is its own account,
 * matched in any letter case, and an unmatched file is a new account. A token
 * account runs in an empty folder beside the terminal's, so a stored login
 * does not win.
 */

const EMAIL = "Shared@Example.com";
const OTHER = "other@example.com";

function tokenFile(dir: string, email: string, body = `token-for-${email}\n`): string {
  const name = `${email}.token`;
  writeFileSync(join(dir, name), body, { mode: 0o600 });
  return name;
}

/** The email the account's own client reported, in a folder readOwnFolder accepts. */
function signedIn(root: string, id: string, email: string): void {
  const store = join(root, "stores", id);
  const login = join(root, `${OWN_FOLDER_PREFIX}${id}`);
  mkdirSync(store, { recursive: true, mode: 0o700 });
  mkdirSync(login, { recursive: true, mode: 0o700 });
  writeFileSync(
    join(login, ".claude.json"),
    JSON.stringify({ oauthAccount: { emailAddress: email } }),
    { mode: 0o600 },
  );
  writeFileSync(
    join(store, CLAUDE_FOLDER_FILE),
    `${JSON.stringify({ version: 1, configDir: login })}\n`,
    { mode: 0o600 },
  );
}

function hostOf(accounts: AccountRecord[], root: string) {
  const saved: AccountRecord[][] = [];
  return {
    accounts: () => accounts,
    live: () => accounts.filter((account) => account.enabled),
    storeDir: (_providerId: string, id: string) => join(root, "stores", id),
    forget: (account: AccountRecord) => {
      const at = accounts.findIndex((entry) => entry.id === account.id);
      if (at >= 0) accounts.splice(at, 1);
    },
    save: () => {
      saved.push(accounts.map((account) => ({ ...account })));
    },
    unread: () => false,
    now: () => 1_700_000_000_000,
    saved,
  };
}

describe("adopting setup-token files", () => {
  const roots: string[] = [];
  afterEach(() => {
    roots.length = 0;
  });

  it("matches an existing account by the email its client reported, not its label", async () => {
    const root = scratchDir("setup-token-adopt-");
    roots.push(root);
    const tokens = join(root, "tokens");
    const terminal = join(root, ".claude");
    mkdirSync(tokens, { mode: 0o700 });
    mkdirSync(terminal, { mode: 0o700 });
    tokenFile(tokens, EMAIL);
    tokenFile(tokens, OTHER);
    const existing: AccountRecord = {
      id: "acct_already",
      providerId: CLAUDE_PROVIDER_ID,
      kind: "subscription_oauth",
      label: "Work",
      enabled: true,
      createdAt: 1,
    };
    signedIn(root, existing.id, EMAIL);
    const host = hostOf([existing], root);
    const adopted = new SetupTokenAccounts(host);
    await adopted.adopt(tokens, terminal);

    expect(
      host
        .accounts()
        .map((account) => account.id)
        .sort(),
    ).toEqual(["acct_already", setupTokenAccountId(OTHER)].sort());
    expect(adopted.has("acct_already")).toBe(true);
    expect(adopted.token("acct_already")).toBe(`token-for-${EMAIL}`);
    expect(adopted.has(setupTokenAccountId(OTHER))).toBe(true);
    expect(host.accounts().find((account) => account.id === setupTokenAccountId(OTHER))?.kind).toBe(
      "subscription_oauth",
    );
    const marker = JSON.parse(
      readFileSync(join(root, "stores", "acct_already", SETUP_TOKEN_FILE), "utf8"),
    ) as { file: string };
    expect(marker.file).toBe(`${EMAIL}.token`);
  });

  it("matches a Terminal login that has no folder of its own", async () => {
    const root = scratchDir("setup-token-terminal-");
    roots.push(root);
    const tokens = join(root, "tokens");
    const terminal = join(root, ".claude");
    mkdirSync(tokens, { mode: 0o700 });
    mkdirSync(terminal, { mode: 0o700 });
    const reported = "SHAREDANTHROPIC2@gmail.com";
    const fileEmail = reported.toLowerCase();
    writeFileSync(
      join(terminal, ".claude.json"),
      JSON.stringify({ oauthAccount: { emailAddress: reported } }),
      { mode: 0o600 },
    );
    tokenFile(tokens, fileEmail);
    const existing: AccountRecord = {
      id: "acct_terminal",
      providerId: CLAUDE_PROVIDER_ID,
      kind: "subscription_oauth",
      label: reported,
      enabled: true,
      createdAt: 1,
    };
    const host = hostOf([existing], root);
    const adopted = new SetupTokenAccounts(host);
    await adopted.adopt(tokens, terminal);
    expect(host.accounts().map((account) => account.id)).toEqual(["acct_terminal"]);
    expect(adopted.token("acct_terminal")).toBe(`token-for-${fileEmail}`);
    const store = host.storeDir(CLAUDE_PROVIDER_ID, "acct_terminal");
    expect(
      asksOwnFolderSignIn({
        enabled: true,
        claudeLogin: readOwnFolder(store) ? "own-folder" : "terminal",
        setupToken: adopted.has("acct_terminal"),
      }),
    ).toBe(false);
  });

  it("does not take a file because the display name is that email", async () => {
    const root = scratchDir("setup-token-label-");
    roots.push(root);
    const tokens = join(root, "tokens");
    const terminal = join(root, ".claude");
    mkdirSync(tokens, { mode: 0o700 });
    mkdirSync(terminal, { mode: 0o700 });
    tokenFile(tokens, EMAIL);
    const named: AccountRecord = {
      id: "acct_named",
      providerId: CLAUDE_PROVIDER_ID,
      kind: "subscription_oauth",
      label: EMAIL,
      enabled: true,
      createdAt: 1,
    };
    signedIn(root, named.id, "someone-else@example.com");
    const host = hostOf([named], root);
    const adopted = new SetupTokenAccounts(host);
    await adopted.adopt(tokens, terminal);
    expect(adopted.has(named.id)).toBe(false);
    expect(adopted.has(setupTokenAccountId(EMAIL))).toBe(true);
    expect(
      host
        .accounts()
        .map((account) => account.id)
        .sort(),
    ).toEqual([named.id, setupTokenAccountId(EMAIL)].sort());
  });

  it("leaves a second file for the same email unused and names it", async () => {
    const root = scratchDir("setup-token-second-");
    roots.push(root);
    const tokens = join(root, "tokens");
    const terminal = join(root, ".claude");
    mkdirSync(tokens, { mode: 0o700 });
    mkdirSync(terminal, { mode: 0o700 });
    // Two names that differ only by letter case are one file on a case-insensitive disk,
    // so this uses the list a scan returns on a disk that can keep both.
    tokenFile(tokens, "Shared@Example.com", "first\n");
    const host = hostOf([], root);
    const adopted = new SetupTokenAccounts(host);
    const skipped = await adopted.adoptFiles(tokens, terminal, [
      { email: "Shared@Example.com", file: "Shared@Example.com.token" },
      { email: EMAIL, file: "shared@example.com.token" },
    ]);
    expect(host.accounts()).toHaveLength(1);
    expect(adopted.token(setupTokenAccountId(EMAIL))).toBe("first");
    expect(skipped).toEqual(["shared@example.com.token"]);
  });

  // INA-437 review: a computer adopts every minute, so one failed folder read
  // must not remove the accounts its files made.
  it("keeps every token account when the folder cannot be read, and drops one whose folder is gone", async () => {
    const root = scratchDir("setup-token-unreadable-");
    roots.push(root);
    const tokens = join(root, "tokens");
    const terminal = join(root, ".claude");
    mkdirSync(tokens, { mode: 0o700 });
    mkdirSync(terminal, { mode: 0o700 });
    tokenFile(tokens, OTHER);
    const host = hostOf([], root);
    const adopted = new SetupTokenAccounts(host);
    await adopted.adopt(tokens, terminal);
    const id = setupTokenAccountId(OTHER);
    expect(host.accounts().map((account) => account.id)).toEqual([id]);

    chmodSync(tokens, 0o000);
    try {
      await adopted.adopt(tokens, terminal);
    } finally {
      chmodSync(tokens, 0o700);
    }
    expect(host.accounts().map((account) => account.id)).toEqual([id]);
    expect(adopted.has(id)).toBe(true);

    await adopted.adopt(join(root, "gone"), terminal);
    expect(host.accounts()).toEqual([]);
  });

  it("sets the file aside on Disconnect, so the account does not come back", async () => {
    const root = scratchDir("setup-token-disconnect-");
    roots.push(root);
    const tokens = join(root, "tokens");
    const terminal = join(root, ".claude");
    mkdirSync(tokens, { mode: 0o700 });
    mkdirSync(terminal, { mode: 0o700 });
    const name = tokenFile(tokens, EMAIL);
    const existing: AccountRecord = {
      id: "acct_here",
      providerId: CLAUDE_PROVIDER_ID,
      kind: "subscription_oauth",
      label: "Work",
      enabled: true,
      createdAt: 1,
    };
    signedIn(root, existing.id, EMAIL);
    const host = hostOf([existing], root);
    const adopted = new SetupTokenAccounts(host);
    await adopted.adopt(tokens, terminal);
    const again = hostOf([], root);
    adopted.releaseFile(existing.id);

    expect(existsSync(join(tokens, name))).toBe(false);
    expect(existsSync(join(tokens, `${name}.bak`))).toBe(true);
    // The next start reads the folder again: the set-aside copy is passed over.
    const next = new SetupTokenAccounts(again);
    await next.adopt(tokens, terminal);
    expect(again.accounts()).toEqual([]);
  });

  it("keeps a stored login aside and points the account at an empty folder", async () => {
    const root = scratchDir("setup-token-beside-");
    roots.push(root);
    const tokens = join(root, "tokens");
    const terminal = join(root, ".claude");
    mkdirSync(tokens, { mode: 0o700 });
    mkdirSync(terminal, { mode: 0o700 });
    tokenFile(tokens, "mel@example.com", "mel-token\n");
    const id = setupTokenAccountId("mel@example.com");
    const store = join(root, "stores", id);
    mkdirSync(store, { recursive: true, mode: 0o700 });
    const login = join(root, `${OWN_FOLDER_PREFIX}signed-in`);
    writeFileSync(
      join(store, CLAUDE_FOLDER_FILE),
      `${JSON.stringify({ version: 1, configDir: login })}\n`,
      { mode: 0o600 },
    );
    const host = hostOf(
      [
        {
          id,
          providerId: CLAUDE_PROVIDER_ID,
          kind: "subscription_oauth",
          label: "mel@example.com",
          enabled: true,
          createdAt: 1,
        },
      ],
      root,
    );
    await new SetupTokenAccounts(host).adopt(tokens, terminal);
    const marker = JSON.parse(readFileSync(join(store, SETUP_TOKEN_FILE), "utf8")) as {
      loginFolder?: string;
    };
    const folder = JSON.parse(readFileSync(join(store, CLAUDE_FOLDER_FILE), "utf8")) as {
      configDir: string;
    };
    expect(marker.loginFolder).toBe(login);
    expect(dirname(folder.configDir)).toBe(dirname(terminal));
    expect(basename(folder.configDir)).toBe(`${OWN_FOLDER_PREFIX}token-${id}`);
    expect(folder.configDir).not.toBe(login);
    expect(readdirSync(folder.configDir)).toEqual([]);
  });
});
