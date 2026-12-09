import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { AccountVault } from "../pi/accountVault";
import { claudeLoginFoldersOf } from "./homeQuota";

describe("claudeLoginFoldersOf", () => {
  it("includes a matched account's set-aside login folder", () => {
    const root = scratchDir("home-login-folders-");
    const accountsDir = join(root, "accounts");
    const id = "acct_matched";
    const store = join(accountsDir, CLAUDE_PROVIDER_ID, id);
    const aside = join(root, ".claude-infinitary-signed-in");
    const own = join(root, ".claude-infinitary-token-acct_matched");
    mkdirSync(store, { recursive: true, mode: 0o700 });
    writeFileSync(
      join(store, "setup-token.json"),
      `${JSON.stringify({ file: "ada@example.com.token", loginFolder: aside })}\n`,
    );
    const vault = {
      list: () => [{ id, providerId: CLAUDE_PROVIDER_ID }],
      binding: () => ({ via: "own-folder", configDir: own }),
    } as unknown as AccountVault;
    expect(claudeLoginFoldersOf(vault, accountsDir)).toEqual(expect.arrayContaining([own, aside]));
  });
});
