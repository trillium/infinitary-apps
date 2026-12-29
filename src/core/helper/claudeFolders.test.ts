import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { claudeFoldersHere } from "./claudeFolders";

describe("claudeFoldersHere", () => {
  it("includes a matched account's set-aside login folder", () => {
    const root = scratchDir("claude-folders-aside-");
    const data = join(root, "data");
    const id = "acct_matched";
    const store = join(data, "accounts", CLAUDE_PROVIDER_ID, id);
    const aside = join(root, ".claude-infinitary-signed-in");
    const own = join(root, ".claude-infinitary-token-acct_matched");
    mkdirSync(store, { recursive: true, mode: 0o700 });
    mkdirSync(aside, { mode: 0o700 });
    mkdirSync(own, { mode: 0o700 });
    writeFileSync(
      join(store, "claude-folder.json"),
      `${JSON.stringify({ version: 1, configDir: own })}\n`,
    );
    writeFileSync(
      join(store, "setup-token.json"),
      `${JSON.stringify({ file: "ada@example.com.token", loginFolder: aside })}\n`,
    );
    const terminal = join(root, ".claude");
    const folders = claudeFoldersHere(data, () => terminal);
    expect(folders.all()).toEqual(expect.arrayContaining([terminal, own, aside]));
    expect(folders.folderOf(id)).toBe(own);
  });
});
