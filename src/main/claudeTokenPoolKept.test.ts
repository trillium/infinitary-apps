import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ClaudeAuthBackend } from "@core/claude/claudeAuth";
import { configureClaudeClient } from "@core/claude/claudeCli";
import {
  configureClaudeSetupToken,
  readSetupToken,
  registerFolderSetupTokens,
  setupTokenDigest,
  setupTokenRoute,
} from "@core/claude/claudeSetupToken";
import {
  adoptDefaultTokenFolder,
  configureClaudeTokenFolder,
  defaultTokenFolder,
} from "@core/claude/claudeTokenFolder";
import {
  claudeOutsideReading,
  configureClaudeTokenPool,
  pickPoolToken,
} from "@core/claude/claudeTokenPool";
import { startHomeClaude } from "@core/claude/homeClaude";
import { absentKeychain } from "@core/host";
import { resetLoginPathForTests } from "@core/hostEnv";
import { configureClaudeQuotaSource } from "@core/quota/claudeQuotaSource";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { applyRunSettings, readRunSettings } from "./runSettings";

/**
 * The fork's setup-token pool stays through upstream merges until it is
 * retired (docs/claude-client.md, "When the setup-token pool is retired").
 * Each check here goes in through the seams a real run uses: a run's
 * settings file, the token folder in the home, and the Claude account
 * backend that reads the token, so a merge that leaves the pool's own
 * module intact but cuts its wiring fails here. Every token is a made-up
 * string in a scratch file.
 */

const TOKENS = {
  mel: "sk-ant-oat01-kept-mel-not-a-real-token-1111111111",
  shared: "sk-ant-oat01-kept-shared-not-a-real-token-2222222222",
} as const;

/** A usage snapshot as the one measuring machine writes it: `utilization` is the share used. */
const used = (percent: number) => ({
  five_hour: { utilization: percent, resets_at: "2099-01-01T00:00:00Z" },
});

function poolOnDisk() {
  const dir = scratchDir("infinitary-pool-kept-");
  const tokens = join(dir, "claude-tokens");
  const quota = join(dir, "quota");
  mkdirSync(tokens, { recursive: true });
  mkdirSync(quota, { recursive: true });
  for (const name of Object.keys(TOKENS) as Array<keyof typeof TOKENS>) {
    writeFileSync(join(tokens, `${name}@example.com.token`), `${TOKENS[name]}\n`, { mode: 0o600 });
  }
  // mel has 10% left, shared 75%: the pool must pick shared.
  writeFileSync(join(quota, "mel@example.com.json"), JSON.stringify(used(90)));
  writeFileSync(join(quota, "shared@example.com.json"), JSON.stringify(used(25)));
  const settings = join(dir, "infinitary.json");
  writeFileSync(
    settings,
    JSON.stringify({
      path: ["/usr/bin", "/bin"],
      claudeTokenPool: {
        tokens: (Object.keys(TOKENS) as Array<keyof typeof TOKENS>).map((name) => ({
          account: `${name}@example.com`,
          file: join(tokens, `${name}@example.com.token`),
        })),
        quota: { file: join(quota, "{account}.json") },
      },
    }),
  );
  return { settings };
}

/** The account backend as a home starts it (`startHomeClaude`), with the client probe stood in. */
const backend = () =>
  new ClaudeAuthBackend({ available: () => true, setupToken: () => readSetupToken() });

afterEach(() => {
  configureClaudeTokenPool(undefined);
  configureClaudeTokenFolder(undefined);
  registerFolderSetupTokens(undefined);
  configureClaudeSetupToken(undefined);
  configureClaudeQuotaSource(undefined);
  configureClaudeClient(undefined);
  resetLoginPathForTests();
});

describe("the setup-token pool on the merged main", () => {
  it("is named by a run's settings file and runs a launch on the account with the most left", async () => {
    const { settings } = poolOnDisk();
    const reading = readRunSettings(settings);
    expect(reading.ok).toBe(true);
    if (!reading.ok) return;
    applyRunSettings(reading.settings);

    expect(setupTokenRoute()).toBe("pool");
    expect((await pickPoolToken())?.account).toBe("shared@example.com");
    expect(await readSetupToken()).toBe(TOKENS.shared);
  });

  it("signs the Claude account in with the picked token, no browser and no new login", async () => {
    const { settings } = poolOnDisk();
    const reading = readRunSettings(settings);
    if (!reading.ok) throw new Error(reading.reason);
    applyRunSettings(reading.settings);

    expect(await backend().access()).toEqual({
      source: "setup-token",
      digest: setupTokenDigest(TOKENS.shared),
    });
  });

  it("reads the allowance row from the pool's snapshot", async () => {
    const { settings } = poolOnDisk();
    const reading = readRunSettings(settings);
    if (!reading.ok) throw new Error(reading.reason);
    applyRunSettings(reading.settings);

    const outcome = await claudeOutsideReading(Date.now());
    expect(outcome?.status).toBe("ok");
    expect(outcome?.windows.map((window) => window.percentRemaining)).toEqual([75]);
  });

  it("resolves an account from the token folder in the home when no run names a pool", async () => {
    const home = scratchDir("infinitary-pool-kept-home-");
    mkdirSync(defaultTokenFolder(home), { recursive: true });
    writeFileSync(join(defaultTokenFolder(home), "mel@example.com.token"), TOKENS.mel, {
      mode: 0o600,
    });
    adoptDefaultTokenFolder(home, { log: vi.fn() });

    expect(setupTokenRoute()).toBe("folder");
    expect(await readSetupToken()).toBe(TOKENS.mel);
    expect(await backend().access()).toEqual({
      source: "setup-token",
      digest: setupTokenDigest(TOKENS.mel),
    });
  });

  it("starts the home so health sees a run's pool token", async () => {
    const { settings } = poolOnDisk();
    const reading = readRunSettings(settings);
    if (!reading.ok) throw new Error(reading.reason);
    applyRunSettings(reading.settings);
    const home = startHomeClaude({
      loginPath: Promise.resolve(),
      keychain: absentKeychain,
      renewalRecord: undefined,
      available: () => true,
      access: async () => ({}),
    });
    const health = await home.health({
      providerId: CLAUDE_PROVIDER_ID,
      accountId: "acct_home",
      dir: scratchDir("home-pool-health-"),
    });
    expect(health).toMatchObject({
      state: "healthy",
      access: "setup-token",
      stamp: { login: `access:${setupTokenDigest(TOKENS.shared)}` },
    });
  });
});
