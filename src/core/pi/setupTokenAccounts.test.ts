import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { afterEach, describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { CLAUDE_FOLDER_FILE } from "../claude/claudeAuth";
import { OWN_FOLDER_PREFIX } from "../claude/claudeTranscript";
import { SETUP_TOKEN_FILE, setupTokenAccountId } from "../claude/setupTokens";
import type { AccountRecord } from "./accountRecord";
import { SetupTokenAccounts, tokenConfigDir } from "./setupTokenAccounts";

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

  it("matches an existing account by email in any letter case and adopts an unmatched file", async () => {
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
      label: "shared@example.com",
      enabled: true,
      createdAt: 1,
    };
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
    const empty = tokenConfigDir(terminal, "acct_already");
    expect(adopted.configDir("acct_already", terminal)).toBe(empty);
    const marker = JSON.parse(
      readFileSync(join(root, "stores", "acct_already", SETUP_TOKEN_FILE), "utf8"),
    ) as { file: string };
    expect(marker.file).toBe(`${EMAIL}.token`);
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
    expect(folder.configDir).toBe(tokenConfigDir(terminal, id));
    expect(folder.configDir).not.toBe(login);
  });
});
