import { chmodSync, mkdirSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { configureClaudeSetupToken, registerSetupTokenPool } from "./claudeSetupToken";
import {
  adoptedTokenFolder,
  configureClaudeTokenFolder,
  defaultTokenFolder,
  installedTokenFolder,
  scanTokenFolder,
} from "./claudeTokenFolder";
import { configureClaudeTokenPool } from "./claudeTokenPool";

/**
 * Tokens a person already keeps in a folder (docs/claude-client.md, "A
 * folder of setup tokens"). Every token here is a made-up string in a
 * scratch folder.
 */

const TOKENS = {
  mel: "sk-ant-oat01-folder-mel-not-a-real-token-1111111111",
  shared: "sk-ant-oat01-folder-shared-not-a-real-token-2222222222",
} as const;

function folderWith(files: Record<string, { text: string; mode?: number }>): string {
  const dir = scratchDir("token-folder");
  for (const [name, { text, mode }] of Object.entries(files)) {
    writeFileSync(join(dir, name), text);
    chmodSync(join(dir, name), mode ?? 0o600);
  }
  return dir;
}

afterEach(() => {
  configureClaudeTokenFolder(undefined);
  registerSetupTokenPool(undefined);
  configureClaudeSetupToken(undefined);
  configureClaudeTokenPool(undefined);
});

describe("installedTokenFolder", () => {
  // The captain's words on FORK-1599: the setup tokens are on all the systems.
  it("names the folder for an installed app on macOS and Linux", () => {
    configureClaudeTokenFolder("/people/tokens");
    expect(installedTokenFolder(true, "darwin")).toBe("/people/tokens");
    expect(installedTokenFolder(true, "linux")).toBe("/people/tokens");
  });

  // docs/claude-client.md, "A folder of setup tokens": Claude Code on Windows
  // never receives the token, and a run from source leaves the person's alone.
  it("names none on Windows or for a run from source", () => {
    configureClaudeTokenFolder("/people/tokens");
    expect(installedTokenFolder(true, "win32")).toBeUndefined();
    expect(installedTokenFolder(false, "linux")).toBeUndefined();
    expect(installedTokenFolder(false, "darwin")).toBeUndefined();
  });
});

describe("scanTokenFolder", () => {
  it("takes each private <account>.token file as a member and passes over the rest", async () => {
    const dir = folderWith({
      "mel@example.com.token": { text: TOKENS.mel },
      "shared.token": { text: TOKENS.shared },
      "open.token": { text: TOKENS.mel, mode: 0o644 },
      "mel@example.com.token.bak-1-revoked": { text: TOKENS.mel },
      "shared.token.new": { text: TOKENS.shared },
      "INDEX.md": { text: "notes" },
      ".hidden.token": { text: TOKENS.mel },
    });
    symlinkSync(join(dir, "shared.token"), join(dir, "linked.token"));
    mkdirSync(join(dir, "folder.token"));
    const scan = await scanTokenFolder(dir);
    expect(scan.tokens.map((token) => token.account)).toEqual(["mel@example.com", "shared"]);
    expect(scan.passed.map((file) => `${file.name} ${file.reason}`).sort()).toEqual([
      ".hidden.token bad-name",
      "folder.token not-file",
      "linked.token link",
      "open.token open",
    ]);
  });

  it("passes over a file another person owns", async () => {
    const dir = folderWith({ "mel.token": { text: TOKENS.mel } });
    const scan = await scanTokenFolder(dir, { uid: -2 });
    expect(scan.tokens).toEqual([]);
    expect(scan.passed).toEqual([{ name: "mel.token", reason: "not-own" }]);
  });

  it("reads a folder that is not there as holding none", async () => {
    expect((await scanTokenFolder(join(scratchDir("gone"), "missing"))).tokens).toEqual([]);
  });
});

describe("a folder laid out like a person's real one", () => {
  it("makes only the plain .token files members; backups, .new, .meta, the index and subfolders are ignored", async () => {
    const dir = folderWith({
      "mel@example.com.meta": { text: "{}" },
      "mel@example.com.token": { text: TOKENS.mel },
      "mel@example.com.token.bak-20261115-revoked": { text: TOKENS.shared },
      "shared.token": { text: TOKENS.shared },
      "shared.token.bak-20261126-invalid": { text: TOKENS.mel },
      "shared.token.new": { text: TOKENS.mel },
      "INDEX.md": { text: "index" },
    });
    mkdirSync(join(dir, "backup-20261130-120650"));
    writeFileSync(join(dir, "backup-20261130-120650", "old.token"), TOKENS.shared, { mode: 0o600 });
    const scan = await scanTokenFolder(dir);
    expect(scan.tokens.map((token) => token.account)).toEqual(["mel@example.com", "shared"]);
    expect(scan.passed).toEqual([]);
  });
});

describe("the folder accounts are adopted from", () => {
  it("reads the folder a run names, and the default when none is named", () => {
    const home = scratchDir("home-adopt");
    expect(defaultTokenFolder(home)).toBe(join(home, ".config", "claude-tokens"));
    configureClaudeTokenFolder(undefined);
    expect(adoptedTokenFolder()).toBe(defaultTokenFolder());
    const named = join(home, "named-tokens");
    configureClaudeTokenFolder(named);
    expect(adoptedTokenFolder()).toBe(named);
    configureClaudeTokenFolder(undefined);
  });
});
