import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { AccountRecord } from "../pi/accountRecord";
import type { AccountVault } from "../pi/accountVault";
import { SetupTokenAccounts } from "../pi/setupTokenAccounts";
import { claudeLoginFoldersOf } from "./homeQuota";

describe("claudeLoginFoldersOf", () => {
  it("includes a matched account's set-aside login folder", () => {
    const root = scratchDir("home-login-folders-");
    const id = "acct_matched";
    const store = join(root, "stores", id);
    const aside = join(root, ".claude-infinitary-signed-in");
    const own = join(root, ".claude-infinitary-token-acct_matched");
    mkdirSync(store, { recursive: true, mode: 0o700 });
    writeFileSync(
      join(store, "setup-token.json"),
      `${JSON.stringify({ file: "ada@example.com.token", loginFolder: aside })}\n`,
      { mode: 0o600 },
    );
    const accounts: AccountRecord[] = [
      {
        id,
        providerId: CLAUDE_PROVIDER_ID,
        kind: "subscription_oauth",
        label: "ada@example.com",
        enabled: true,
        createdAt: 1,
      },
    ];
    const tokens = new SetupTokenAccounts({
      accounts: () => accounts,
      live: () => accounts,
      storeDir: () => store,
      forget: () => {},
      save: () => {},
      unread: () => false,
      now: () => 1,
    });
    const vault = {
      list: () => accounts,
      binding: () => ({ via: "own-folder", configDir: own }),
      setupTokens: tokens,
    } as unknown as AccountVault;
    expect(claudeLoginFoldersOf(vault)).toEqual(expect.arrayContaining([own, aside]));
  });
});
