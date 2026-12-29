import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { describe, expect, it } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { ClaudeAuthBackend } from "../claude/claudeAuth";
import { appPathsFor } from "../paths";
import { AccountVault } from "./accountVault";

/**
 * Disconnect of a setup-token account: the vault's own removal path must set
 * the account's token file aside, or the next start adopts the file again and
 * the account returns (docs/claude-client.md, "A folder of setup tokens").
 */
describe("AccountVault and a setup-token account", () => {
  it("sets the account's token file aside when the account is removed", async () => {
    const tokens = join(scratchDir("infinitary-vault-tokens-"), "claude-tokens");
    mkdirSync(tokens, { mode: 0o700 });
    writeFileSync(join(tokens, "ada@example.com.token"), "sk-ant-oat01-vault-test\n", {
      mode: 0o600,
    });
    const terminal = join(scratchDir("infinitary-vault-terminal-"), ".claude");
    mkdirSync(terminal, { mode: 0o700 });
    const vault = AccountVault.create(appPathsFor(scratchDir("infinitary-vault-")), {
      backends: [
        new ClaudeAuthBackend({
          available: () => true,
          configDir: () => terminal,
          run: async () => ({ code: 0, stdout: "", stderr: "" }),
        }),
      ],
    });
    await vault.setupTokens.adopt(tokens, terminal);
    const [adopted] = vault.list(CLAUDE_PROVIDER_ID);
    if (!adopted) throw new Error("the file was not adopted");

    await vault.remove(adopted.id);

    expect(existsSync(join(tokens, "ada@example.com.token"))).toBe(false);
    expect(existsSync(join(tokens, "ada@example.com.token.bak"))).toBe(true);
    expect(vault.list(CLAUDE_PROVIDER_ID)).toEqual([]);
  });

  it("keeps the email an adopted account is named for after a health read", async () => {
    const tokens = join(scratchDir("infinitary-vault-tokens-"), "claude-tokens");
    mkdirSync(tokens, { mode: 0o700 });
    for (const email of ["ada@example.com", "grace@example.com"]) {
      writeFileSync(join(tokens, `${email}.token`), "sk-ant-oat01-vault-test\n", { mode: 0o600 });
    }
    const terminal = join(scratchDir("infinitary-vault-terminal-"), ".claude");
    mkdirSync(terminal, { mode: 0o700 });
    const vault = AccountVault.create(appPathsFor(scratchDir("infinitary-vault-")), {
      backends: [
        new ClaudeAuthBackend({
          available: () => true,
          configDir: () => terminal,
          setupTokenDir: tokens,
          run: async () => ({ code: 0, stdout: "", stderr: "" }),
        }),
      ],
    });
    await vault.setupTokens.adopt(tokens, terminal);

    const views = await vault.views();

    expect(views.map((view) => view.label).sort()).toEqual([
      "ada@example.com",
      "grace@example.com",
    ]);
  });

  it("keeps the name the captain gave a token row, whatever its file is named, after a health read", async () => {
    const tokens = join(scratchDir("infinitary-vault-tokens-"), "claude-tokens");
    mkdirSync(tokens, { mode: 0o700 });
    writeFileSync(join(tokens, "studio laptop.token"), "sk-ant-oat01-vault-test\n", {
      mode: 0o600,
    });
    const terminal = join(scratchDir("infinitary-vault-terminal-"), ".claude");
    mkdirSync(terminal, { mode: 0o700 });
    const vault = AccountVault.create(appPathsFor(scratchDir("infinitary-vault-")), {
      backends: [
        new ClaudeAuthBackend({
          available: () => true,
          configDir: () => terminal,
          setupTokenDir: tokens,
          run: async () => ({ code: 0, stdout: "", stderr: "" }),
        }),
      ],
    });
    await vault.setupTokens.adopt(tokens, terminal);
    const [row] = vault.list(CLAUDE_PROVIDER_ID);
    if (!row) throw new Error("the file was not adopted");
    expect(row.label).toBe("studio laptop");

    vault.rename(row.id, "Studio");
    vault.setEnabled(row.id, false);
    const views = await vault.views();

    expect(views.map((view) => view.label)).toEqual(["Studio"]);
    expect(views[0]?.setupToken).toBe(true);
  });

  it("adds a new file's row paused, and Resume turns it on", async () => {
    const tokens = join(scratchDir("infinitary-vault-tokens-"), "claude-tokens");
    mkdirSync(tokens, { mode: 0o700 });
    writeFileSync(join(tokens, "work-a.token"), "sk-ant-oat01-vault-test\n", { mode: 0o600 });
    const terminal = join(scratchDir("infinitary-vault-terminal-"), ".claude");
    mkdirSync(terminal, { mode: 0o700 });
    const paths = appPathsFor(scratchDir("infinitary-vault-"));
    const vault = AccountVault.create(paths, {
      backends: [
        new ClaudeAuthBackend({
          available: () => true,
          configDir: () => terminal,
          setupTokenDir: tokens,
          run: async () => ({ code: 0, stdout: "", stderr: "" }),
        }),
      ],
    });
    vault.setupTokens.configure({
      read: async () => ({ turn: false, ran: true }),
      pauseNew: true,
      loginsFile: join(paths.accountsDir, "setup-token-logins.json"),
    });
    await vault.setupTokens.adopt(tokens, terminal);
    const [row] = vault.list(CLAUDE_PROVIDER_ID);
    expect(row?.enabled).toBe(false);
    expect(row?.label).toBe("work-a");
    vault.setEnabled(row?.id ?? "", true);
    expect(vault.list(CLAUDE_PROVIDER_ID)[0]?.enabled).toBe(true);
  });
});
