import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { afterEach, expect, it, vi } from "vitest";
import { fakeHost } from "../../tests/helpers/bootedCore";
import { ACCOUNT_A, policyAnswerFile } from "../../tests/helpers/policyAnswer";
import { scratchDir } from "../../tests/helpers/scratchDirs";
import { configureClaudeTokenFolder } from "./claude/claudeTokenFolder";
import type { ClientProbe } from "./claude/claudeTokenLoginRead";
import { setupTokenAccountId } from "./claude/setupTokens";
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

/** A scratch home with a token folder, and the client's answer to each file: at once, or never while a test holds it. */
function tokenHome() {
  userDataDir = scratchDir("infinitary-core-token-files-");
  // The token account's own client folder is made beside the home folder's .claude.
  vi.stubEnv("HOME", userDataDir);
  vi.stubEnv("CFFIXED_USER_HOME", userDataDir);
  vi.stubEnv("INFINITARY_CLAUDE_CLI", "/nonexistent-test-claude");
  vi.stubEnv("PI_OFFLINE", "1");
  // The folder a packaged `fakeHost` adopts from.
  const tokens = join(userDataDir, "claude-tokens");
  mkdirSync(tokens, { mode: 0o700 });
  const started = vi.fn();
  let held = Promise.resolve();
  client.probe = async ({ configDir }) => {
    started();
    await held;
    writeFileSync(join(configDir, POLICY_ANSWER_FILE), policyAnswerFile(ACCOUNT_A, Date.now()));
    return {};
  };
  return {
    started,
    /** Keeps every client start unanswered until the returned call. */
    hold: () => {
      let answer!: () => void;
      held = new Promise<void>((resolve) => {
        answer = resolve;
      });
      return answer;
    },
    file: (name: string, token: string) =>
      writeFileSync(join(tokens, `${name}.token`), `${token}\n`, { mode: 0o600 }),
    start: async () => {
      core = await startCore(fakeHost(userDataDir, true).host);
      return core.services.vault;
    },
  };
}

it("opens while a new token file's login is still being read, and adds its account when the read ends", async () => {
  const home = tokenHome();
  home.file("work-a", "sk-ant-oat01-boot-test-a");
  const answer = home.hold();

  const vault = await home.start();
  await vi.waitFor(() => expect(home.started).toHaveBeenCalledOnce());
  expect(vault.list(CLAUDE_PROVIDER_ID)).toEqual([]);

  answer();
  await vi.waitFor(() => expect(vault.list(CLAUDE_PROVIDER_ID)).toHaveLength(1));
  expect(vault.list(CLAUDE_PROVIDER_ID)[0]).toMatchObject({ label: "work-a", enabled: false });
  expect(vault.setupTokens.fileState("work-a.token")?.login?.account).toBe(ACCOUNT_A.account);
}, 60_000);

it("opens with the login and the token of a file already read, while a new one is still being read", async () => {
  const home = tokenHome();
  home.file("work-a", "sk-ant-oat01-boot-test-a");
  const earlier = await home.start();
  await vi.waitFor(() => expect(earlier.list(CLAUDE_PROVIDER_ID)).toHaveLength(1));
  await core?.dispose();
  home.file("work-b", "sk-ant-oat01-boot-test-b");
  home.hold();

  const vault = await home.start();
  expect(vault.setupTokens.fileState("work-a.token")?.login?.account).toBe(ACCOUNT_A.account);
  expect(vault.setupTokens.token(setupTokenAccountId("work-a"))).toBe("sk-ant-oat01-boot-test-a");
  expect(vault.list(CLAUDE_PROVIDER_ID).map((account) => account.label)).toEqual(["work-a"]);
}, 60_000);
