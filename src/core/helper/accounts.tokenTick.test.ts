import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { startComputerAccounts } from "./accounts";

/**
 * The captain's words on INA-437: a setup-token file placed on a computer that
 * runs work is adopted within a minute, with no restart, and the home hears of
 * the account then (docs/claude-client.md, "When the setup-token pool is
 * retired"). The real helper accounts over a scratch token folder, with only
 * the interval clock faked.
 */

const EMAIL = "placed@example.com";

afterEach(() => vi.useRealTimers());

describe("a setup-token file placed on a computer that runs work", () => {
  it("becomes an account within a minute and tells the home then, not at the start", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
    const root = scratchDir("helper-token-tick-");
    const tokens = join(root, "tokens");
    const terminal = join(root, ".claude");
    mkdirSync(tokens, { mode: 0o700 });
    mkdirSync(terminal, { mode: 0o700 });
    const told: string[] = [];
    const logged: string[] = [];
    const accounts = await startComputerAccounts({
      dataDir: join(root, "data"),
      tokenDir: tokens,
      claude: { configDir: () => terminal },
      // This test is about when the file is adopted, not its login: no client starts.
      tokenLoginProbe: async () => ({}),
      onAllowance: () => told.push("allowance"),
      log: (line) => logged.push(line),
    });
    try {
      const claudeAccounts = () =>
        accounts.vault.list().filter((account) => account.providerId === CLAUDE_PROVIDER_ID);
      expect(claudeAccounts()).toEqual([]);
      expect([told, logged]).toEqual([[], []]);
      writeFileSync(join(tokens, `${EMAIL}.token`), "token-for-placed\n", { mode: 0o600 });
      await vi.advanceTimersByTimeAsync(59_000);
      expect(claudeAccounts()).toEqual([]);
      await vi.advanceTimersByTimeAsync(1_000);
      // The adoption reads the folder from disk, which no fake clock moves.
      await vi.waitFor(() => expect(claudeAccounts()).toHaveLength(1));
      const [adopted] = claudeAccounts();
      expect(adopted?.label).toBe(EMAIL);
      expect(accounts.vault.setupTokens.has(adopted?.id ?? "")).toBe(true);
      // The home hears at once: a read starts, whether it answers or fails here.
      await vi.waitFor(() =>
        expect(
          told.length + logged.filter((line) => line.includes("allowance")).length,
        ).toBeGreaterThan(0),
      );
    } finally {
      accounts.close();
    }
  });
});
