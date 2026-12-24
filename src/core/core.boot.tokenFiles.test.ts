import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { afterEach, expect, it, vi } from "vitest";
import { fakeHost } from "../../tests/helpers/bootedCore";
import { ACCOUNT_A, policyAnswerFile } from "../../tests/helpers/policyAnswer";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { configureClaudeTokenFolder } from "./claude/claudeTokenFolder";
import type { ClientProbe } from "./claude/claudeTokenLoginRead";
import { POLICY_ANSWER_FILE } from "./claude/tokenLogin";
import { type Core, startCore } from "./index";
import { catalogRefreshesSettled } from "./pi/modelRuntime";

// What the product spawns runs at this run's own priority (tests/helpers/unclampedQos.ts).
vi.mock("./utilityQos", async (importOriginal) =>
  (await import("../../tests/helpers/unclampedQos")).unclampedQos(importOriginal),
);

// Only an installed Mac app adopts token files, and this runs on Linux too.
vi.mock("./platform", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./platform")>()),
  hostPlatform: () => "darwin" as const,
}));

// The installed Claude client, offline: a start of it answers only once the test lets it.
const client = vi.hoisted(() => ({ probe: undefined as ClientProbe | undefined }));
vi.mock("./claude/claudeTokenLoginClient", () => ({
  clientProbe: ((input) => client.probe?.(input) ?? Promise.resolve(undefined)) as ClientProbe,
}));

/**
 * FORK-1611's goal: the app opens at its usual speed with no network when the
 * token folder holds a file it has not read yet, and the account appears once
 * the read ends.
 */
let core: Core | undefined;
let userDataDir: string;

afterEach(async () => {
  await core?.dispose();
  core = undefined;
  configureClaudeTokenFolder(undefined);
  await catalogRefreshesSettled();
  vi.unstubAllEnvs();
  rmSync(userDataDir, { recursive: true, force: true });
});

it("opens while a new token file's login is still being read, and adds its account when the read ends", async () => {
  userDataDir = scratchDir("infinitary-core-token-files-");
  // The token account's own client folder is made beside the home folder's .claude.
  vi.stubEnv("HOME", userDataDir);
  vi.stubEnv("CFFIXED_USER_HOME", userDataDir);
  vi.stubEnv("INFINITARY_CLAUDE_CLI", "/nonexistent-test-claude");
  vi.stubEnv("PI_OFFLINE", "1");
  const tokens = join(userDataDir, "claude-tokens");
  mkdirSync(tokens, { mode: 0o700 });
  writeFileSync(join(tokens, "work-a.token"), "sk-ant-oat01-boot-test\n", { mode: 0o600 });
  configureClaudeTokenFolder(tokens);
  let answer!: () => void;
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });
  const started = vi.fn();
  client.probe = async ({ configDir }) => {
    started();
    await answered;
    writeFileSync(join(configDir, POLICY_ANSWER_FILE), policyAnswerFile(ACCOUNT_A, Date.now()));
    return {};
  };

  core = await startCore(fakeHost(userDataDir, true).host);
  const { vault } = core.services;
  await vi.waitFor(() => expect(started).toHaveBeenCalledOnce());
  expect(vault.list(CLAUDE_PROVIDER_ID)).toEqual([]);

  answer();
  await vi.waitFor(() => expect(vault.list(CLAUDE_PROVIDER_ID)).toHaveLength(1));
  expect(vault.list(CLAUDE_PROVIDER_ID)[0]).toMatchObject({ label: "work-a", enabled: false });
  expect(vault.setupTokens.fileState("work-a.token")?.login?.account).toBe(ACCOUNT_A.account);
}, 60_000);
