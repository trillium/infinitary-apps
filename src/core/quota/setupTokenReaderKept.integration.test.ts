import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { freshDatabase } from "../../../tests/helpers/database";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { ownAllowance } from "../accounts/ownAccounts";
import { ClaudeAuthBackend } from "../claude/claudeAuth";
import { claudeAvailableModels } from "../claude/claudeModels";
import { startComputerAccounts } from "../helper/accounts";
import { absentKeychain } from "../host";
import { appPathsFor } from "../paths";
import { AccountVault } from "../pi/accountVault";
import { startHomeQuota } from "./homeQuota";

/**
 * A setup-token account reads its allowance through the allowance reader
 * (FORK-18's approved reader-quota part, `docs/claude-client.md`, "A folder of
 * setup tokens"). This file is the fork's own: it fails when an upstream
 * catch-up drops the hook that lets a token row take a reader, so it stays
 * out of `allowanceReader.integration.test.ts`, which upstream owns.
 *
 * Real parts: the adopted token file, the vault, the home's allowance and a
 * reader script run by the shell. Stand-in: the quota server, a file the
 * script prints.
 */
vi.setConfig({ testTimeout: 15_000 });

const NODE = JSON.stringify(process.execPath);

function readerCommand(answer: string): string {
  const file = join(scratchDir("token-reader-"), "reader.mjs");
  writeFileSync(
    file,
    `import { readFileSync } from "node:fs"; process.stdout.write(readFileSync(${JSON.stringify(answer)}, "utf8"));`,
  );
  return `${NODE} ${JSON.stringify(file)}`;
}

function reading(leftPercent: number, resetsAt: number) {
  return {
    windows: [
      {
        id: "seven_day",
        left_percent: leftPercent,
        resets_at: new Date(resetsAt).toISOString(),
        window_seconds: 604_800,
      },
    ],
    plan: "Quota server",
  };
}

async function tokenHome() {
  const root = scratchDir("token-reader-home-");
  const tokens = join(root, "claude-tokens");
  mkdirSync(tokens, { mode: 0o700 });
  writeFileSync(join(tokens, "ada@example.com.token"), "sk-ant-oat01-reader-test\n", {
    mode: 0o600,
  });
  const terminal = join(root, ".claude");
  mkdirSync(terminal, { mode: 0o700 });
  const claude = new ClaudeAuthBackend({
    available: () => true,
    keychain: absentKeychain,
    configDir: () => terminal,
    setupTokenDir: tokens,
    run: async () => ({ code: 0, stdout: "{}", stderr: "" }),
  });
  const vault = AccountVault.create(appPathsFor(root), {
    backends: [claude],
    modelsForAccount: ({ providerId }) =>
      providerId === "anthropic-claude" ? claudeAvailableModels() : [],
  });
  await vault.setupTokens.adopt(tokens, terminal);
  const account = vault.list("anthropic-claude")[0];
  if (!account) throw new Error("the token file was not adopted");
  const served = { read: () => undefined, retryDeferred: async () => {} } as never;
  const allowance = ownAllowance(
    { vault, served, readAccount: async () => {} },
    {
      // A token file is no Claude Code access: only the reader can measure it.
      access: async () => undefined,
      configDir: () => terminal,
      keychain: absentKeychain,
      mayAsk: true,
    },
    Date.now,
  );
  const homeQuota = startHomeQuota({
    standIns: {},
    db: freshDatabase(),
    own: { vault, served, allowance },
    auth: { catalogModels: () => [] } as never,
    broadcast: () => {},
  });
  const answer = join(root, "quota-server.json");
  const hub = (body: unknown) =>
    writeFileSync(answer, typeof body === "string" ? body : JSON.stringify(body));
  const rows = () =>
    homeQuota.quota.latest()?.providers.filter((provider) => provider.accountId === account.id) ??
    [];
  return { vault, allowance, homeQuota, command: readerCommand(answer), hub, rows, id: account.id };
}

describe("an allowance reader on a setup-token account", () => {
  it("shows the quota server's reading as the token account's one row, also after a turn's reading", async () => {
    const run = await tokenHome();
    expect(run.vault.setupTokens.has(run.id)).toBe(true);
    const resetsAt = Date.now() + 24 * 3600_000;
    run.hub(reading(62, resetsAt));
    run.vault.setAllowanceReader(run.id, run.command);
    await run.homeQuota.quota.refresh("demand");
    expect(run.rows()).toHaveLength(1);
    expect(run.rows()[0]).toMatchObject({
      status: "ok",
      plan: "Quota server",
      windows: [{ id: "seven_day", percentRemaining: 62, resetsAtMs: resetsAt }],
    });

    // A token turn's own reading says 90% used, 10% left; it is not a second row nor the first's windows.
    run.homeQuota.recordClaudeRateLimit(run.id, {
      status: "allowed",
      windowId: "seven_day",
      utilization: 0.9,
      resetsAt,
    });
    await run.homeQuota.quota.refresh("pushed");
    expect(run.rows()).toHaveLength(1);
    expect(run.rows()[0]).toMatchObject({ plan: "Quota server" });
    expect(run.rows()[0]?.windows).toMatchObject([{ id: "seven_day", percentRemaining: 62 }]);
  });

  it("keeps the reader's last good windows, not a turn's, when a later read fails", async () => {
    const run = await tokenHome();
    const resetsAt = Date.now() + 24 * 3600_000;
    run.hub(reading(40, resetsAt));
    run.vault.setAllowanceReader(run.id, run.command);
    await run.homeQuota.quota.refresh("demand");
    run.homeQuota.recordClaudeRateLimit(run.id, {
      status: "allowed",
      windowId: "seven_day",
      utilization: 0.1,
      resetsAt,
    });
    run.hub("not a reading");
    await run.homeQuota.quota.refresh("demand");
    expect(run.rows()).toHaveLength(1);
    expect(run.rows()[0]).toMatchObject({
      reason: "reader_unreadable",
      stale: true,
      windows: [{ id: "seven_day", percentRemaining: 40 }],
    });
  });

  it("holds the token account after a 429 until the spent window's reset", async () => {
    const run = await tokenHome();
    const resetsAt = Date.now() + 6 * 3600_000;
    run.hub(reading(0, resetsAt));
    run.vault.setAllowanceReader(run.id, run.command);
    await run.allowance.limitRefused(run.id, () => run.homeQuota.quota.latest());
    expect(run.vault.cutOff(run.id)).toMatchObject({ class: "no_headroom", resetsAt });
  });
});

describe("an allowance reader on a setup-token account on a computer that runs work", () => {
  it("keeps the reader's one row when a turn here records its own reading", async () => {
    const root = scratchDir("token-reader-work-");
    const tokens = join(root, "claude-tokens");
    mkdirSync(tokens, { mode: 0o700 });
    writeFileSync(join(tokens, "ada@example.com.token"), "sk-ant-oat01-reader-test\n", {
      mode: 0o600,
    });
    const terminal = join(root, ".claude");
    mkdirSync(terminal, { mode: 0o700 });
    const accounts = await startComputerAccounts({
      dataDir: join(root, "data"),
      clock: false,
      onAllowance: () => {},
      tokenDir: tokens,
      // This test is about the reader's row, not the token's login or model list: no client starts.
      tokenLoginProbe: async () => ({}),
      claudeList: { read: async () => [], clientVersion: async () => undefined },
      claude: {
        available: () => true,
        configDir: () => terminal,
        run: async () => ({ code: 0, stdout: "{}", stderr: "" }),
      },
    });
    try {
      // The start does not wait for the file's read, so its row follows it.
      const account = await vi.waitFor(() => {
        const [row] = accounts.vault.list("anthropic-claude");
        if (!row) throw new Error("the token file was not adopted");
        return row;
      });
      // A new file's row starts paused until resumed, and a paused row is not read.
      accounts.vault.setEnabled(account.id, true);
      const resetsAt = Date.now() + 24 * 3600_000;
      const answer = join(root, "quota-server.json");
      writeFileSync(answer, JSON.stringify(reading(62, resetsAt)));
      accounts.setAllowanceReader?.(account.id, readerCommand(answer));
      await accounts.readAllowance("demand");
      accounts.recordTokenReading(account.id, {
        status: "allowed",
        windowId: "seven_day",
        utilization: 0.9,
        resetsAt,
      });
      await accounts.readAllowance("pushed");
      const rows = accounts.allowance()?.providers.filter((row) => row.accountId === account.id);
      expect(rows).toHaveLength(1);
      expect(rows?.[0]).toMatchObject({
        plan: "Quota server",
        windows: [{ id: "seven_day", percentRemaining: 62 }],
      });
    } finally {
      accounts.close();
    }
  });
});
