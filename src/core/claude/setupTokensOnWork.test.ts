import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as m from "@shared/i18n/messages.generated";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import type { QuotaProviderView } from "@shared/quota";
import { afterEach, describe, expect, it, vi } from "vitest";
import { choiceOver } from "../../../tests/helpers/accountSelectors";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import {
  scriptedClaudeFactory,
  scriptedClaudeQuery as scriptedQuery,
} from "../../../tests/helpers/scriptedClaudeQuery";
import { signInsReport } from "../computers/signInsReport";
import { type ComputerAccounts, startComputerAccounts } from "../helper/accounts";
import { startSignIns } from "../helper/signIns";
import { catalogRefreshesSettled } from "../pi/modelRuntime";
import { memoryUsedBytes } from "../placed/memoryUsed";
import { CLAUDE_USAGE_URL } from "../quota/providers/claude";
import { actualComputerPool } from "../routing/computerPool";
import {
  evaluatePlacement,
  type PlacementCandidate,
  resolvePlacementRequirements,
} from "../routing/placementEngine";
import { questionSessionSpec } from "../session/questionSession";
import { ClaudeAuthBackend } from "./claudeAuth";
import { claudeAvailableModels } from "./claudeModels";
import { CLAUDE_MODEL_PROVIDER } from "./claudeQueryCore";
import { resetStoreLeasesForTest } from "./claudeStoreLease";
import { homeAllowanceReadings, setupTokenAccountId } from "./setupTokens";

/**
 * Goal: each work Mac runs Claude turns on the setup-token files already in
 * its folder, with no sign-in, choosing by the MacBook's allowance readings,
 * so Claude work can route to every work computer again.
 *
 * The windows are the recorded home readings: one account at 98, 99 and 20,
 * so 20 is what is left, and the other spent at 0. The account with more left
 * is the one whose lowest window is 20.
 */

const NOW = Date.parse("2026-10-05T12:00:00Z");
const ROOM = "room@example.com";
// Sorts before ROOM, so a pick that ignores the readings lands on the spent account.
const SPENT = "a-spent@example.com";
const FILE_TOKEN = "stand-in-token-from-file";
const NAMED = "claude-opus-5-5";
const NAMED_KEY = `${CLAUDE_PROVIDER_ID}/${NAMED}`;
const KIB = 1024;

afterEach(async () => {
  for (const accounts of started.splice(0)) accounts.close();
  await catalogRefreshesSettled();
  resetStoreLeasesForTest();
});

function scratch(): string {
  return scratchDir("infinitary-setup-tokens-");
}

function writeToken(dir: string, email: string, text: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, `${email}.token`), text, { mode: 0o600 });
}

const started: ComputerAccounts[] = [];

async function startWork(tokenDir: string): Promise<{
  accounts: ComputerAccounts;
  count: () => { logins: number; usageReads: number };
  urls: string[];
}> {
  let logins = 0;
  let usageReads = 0;
  const urls: string[] = [];
  const accounts = await startComputerAccounts({
    dataDir: join(tokenDir, "..", "data"),
    tokenDir,
    clock: false,
    now: () => NOW,
    onAllowance: () => {},
    http: async (url) => {
      urls.push(url);
      return { status: 599 };
    },
    claude: {
      available: () => true,
      run: async () => {
        logins += 1;
        return { code: 0, stdout: "", stderr: "" };
      },
      usageRead: async () => {
        usageReads += 1;
      },
    },
    antigravity: {
      program: () => ({ command: "false", args: [] }),
      launch: () => ({ command: "false", args: [] }),
      readUsage: async () => ({ status: "missing" }),
    },
  });
  started.push(accounts);
  return { accounts, count: () => ({ logins, usageReads }), urls };
}

function windowOf(id: string, label: string, percentRemaining: number) {
  return { id, label, percentRemaining };
}

function reading(email: string, windows: ReturnType<typeof windowOf>[]): QuotaProviderView {
  return {
    provider: "claude",
    label: "Claude",
    accountId: `home-${email}`,
    accountLabel: email,
    account: email,
    status: "ok",
    stale: false,
    windows,
  };
}

function leftOf(windows: { percentRemaining: number }[]): number {
  return Math.min(...windows.map((window) => window.percentRemaining));
}

describe("setup-token files on a work computer", () => {
  it("lists both token files as connected Claude accounts and opens no sign-in", async () => {
    const root = scratch();
    const tokenDir = join(root, "tokens");
    writeToken(tokenDir, ROOM, FILE_TOKEN);
    writeToken(tokenDir, SPENT, "stand-in-token-shared");
    mkdirSync(tokenDir, { recursive: true, mode: 0o700 });
    writeFileSync(join(tokenDir, "empty.token"), "", { mode: 0o600 });
    writeFileSync(join(tokenDir, "notes.txt"), "not a token file", { mode: 0o600 });
    const { accounts, count } = await startWork(tokenDir);
    const views = (await accounts.vault.views()).filter(
      (account) => account.providerId === CLAUDE_PROVIDER_ID,
    );
    expect(views.map((account) => account.label).sort()).toEqual([ROOM, SPENT].sort());
    expect(views.every((account) => account.connected && account.setupToken === true)).toBe(true);
    expect(count()).toEqual({ logins: 0, usageReads: 0 });
    const marker = readFileSync(
      join(
        root,
        "data",
        "accounts",
        CLAUDE_PROVIDER_ID,
        setupTokenAccountId(ROOM),
        "setup-token.json",
      ),
      "utf8",
    );
    expect(marker).not.toContain(FILE_TOKEN);
    expect(JSON.parse(marker)).toEqual({ file: `${ROOM}.token` });
  });

  it("hands the file token to the client and refuses a missing file before any query", async () => {
    const root = scratch();
    const tokenDir = join(root, "tokens");
    writeToken(tokenDir, ROOM, FILE_TOKEN);
    const { accounts } = await startWork(tokenDir);
    const logs: string[] = [];
    const { factory, attachments, harness } = scriptedQuery({
      onInput: (_message, emit) =>
        emit({ type: "result", subtype: "success", is_error: false, result: "ok" }),
    });
    const factorySessions = scriptedClaudeFactory({
      configDir: join(root, "claude"),
      query: factory,
      env: () => ({
        PATH: "/usr/bin",
        HOME: root,
        ANTHROPIC_API_KEY: "ambient-key",
        CLAUDE_CODE_OAUTH_TOKEN: "ambient-oauth",
      }),
      setupToken: async (accountId) => accounts.vault.setupTokens.token(accountId),
      log: (line) => logs.push(line),
      resolveWorkSettings: async () => ({ effective: {}, provenance: {}, sources: [] }),
    });
    const spec = questionSessionSpec({
      homeDir: root,
      binding: { backend: "claude", accountId: setupTokenAccountId(ROOM) },
      model: { provider: CLAUDE_MODEL_PROVIDER, id: NAMED },
      instruction: "Answer ok.",
    });
    const session = await factorySessions.open(spec);
    await session.prompt("Go.");
    const options = harness().options;
    // The token rides a pipe to the client, so no environment the client's shells inherit holds it.
    expect(options.env?.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined();
    expect(options.env?.CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR).toBe("3");
    expect(JSON.stringify(options.env)).not.toContain(FILE_TOKEN);
    expect(options.env?.ANTHROPIC_API_KEY).toBeUndefined();
    // What the SDK would spawn: the child's descriptor 3 holds the token.
    const spawnClient = options.spawnClaudeCodeProcess;
    if (!spawnClient) throw new Error("The session names no client spawn.");
    const child = spawnClient({
      command: process.execPath,
      args: ["-e", 'process.stdout.write(require("fs").readFileSync(3, "utf8"))'],
      env: { PATH: process.env.PATH },
      signal: new AbortController().signal,
    });
    let onDescriptor = "";
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      onDescriptor += chunk;
    });
    await new Promise<void>((resolve) => child.on("exit", () => resolve()));
    expect(onDescriptor).toBe(FILE_TOKEN);
    options.stderr?.(`${FILE_TOKEN} leaked`);
    expect(logs.join("\n")).toContain("[setup token]");
    expect(logs.join("\n")).not.toContain(FILE_TOKEN);
    await session.dispose();
    rmSync(join(tokenDir, `${ROOM}.token`));
    const refused = scriptedQuery({
      onInput: (_message, emit) =>
        emit({ type: "result", subtype: "success", is_error: false, result: "ok" }),
    });
    const refusedSessions = scriptedClaudeFactory({
      configDir: join(root, "claude-missing"),
      query: refused.factory,
      setupToken: async (accountId) => accounts.vault.setupTokens.token(accountId),
      resolveWorkSettings: async () => ({ effective: {}, provenance: {}, sources: [] }),
    });
    await expect(refusedSessions.open(spec)).rejects.toThrow(m.accountsSetupTokenMissing());
    expect(refused.attachments).toHaveLength(0);
    expect(attachments).toHaveLength(1);
  });

  it("picks the account with more left from the home readings and does not ask Anthropic", async () => {
    const root = scratch();
    const tokenDir = join(root, "tokens");
    writeToken(tokenDir, ROOM, FILE_TOKEN);
    writeToken(tokenDir, SPENT, "stand-in-token-shared");
    const { accounts, urls } = await startWork(tokenDir);
    const spentWindows = [windowOf("five_hour", "5-hour", 0)];
    const roomWindows = [
      windowOf("five_hour", "5-hour", 98),
      windowOf("model:fable", "Fable", 99),
      windowOf("seven_day", "7-day", 20),
    ];
    const readings = homeAllowanceReadings({
      generatedAt: new Date(NOW).toISOString(),
      fetchedAt: NOW,
      providers: [reading(SPENT, spentWindows), reading(ROOM, roomWindows)],
    });
    expect(readings.every((row) => row.accountId === undefined)).toBe(true);
    expect(JSON.stringify(readings)).not.toContain(FILE_TOKEN);
    expect(accounts.applyHomeAllowance(readings)).toBe(true);
    // The home hears back only when the readings changed, or the two computers would trade them for ever.
    expect(accounts.applyHomeAllowance(readings)).toBe(false);
    await accounts.readAllowance("demand");
    const report = await signInsReport({
      vault: accounts.vault,
      providers: accounts.providers,
      allowance: accounts.allowance,
    });
    const pool = actualComputerPool(
      "work",
      report,
      claudeAvailableModels(),
      NOW,
      choiceOver("work", report, () => NOW),
    );
    expect(leftOf(roomWindows)).toBeGreaterThan(leftOf(spentWindows));
    expect(pool?.modelAccounts.get(NAMED_KEY)).toBe(setupTokenAccountId(ROOM));
    expect(urls.some((url) => url === CLAUDE_USAGE_URL || url.includes("api.anthropic.com"))).toBe(
      false,
    );
  });

  it("leaves a registry it could not read as it was, with its other accounts", async () => {
    const root = scratch();
    const tokenDir = join(root, "tokens");
    writeToken(tokenDir, ROOM, FILE_TOKEN);
    const registry = join(root, "data", "accounts", "registry.json");
    mkdirSync(join(root, "data", "accounts"), { recursive: true });
    const cutShort = '{"accounts":[{"id":"codex-1","providerId":"openai-codex","label":"Codex"';
    writeFileSync(registry, cutShort);
    const { accounts } = await startWork(tokenDir);
    await accounts.vault.views();
    expect(readFileSync(registry, "utf8")).toBe(cutShort);
  });

  it("holds a refused file's account until the file changes, and the token file is the login", async () => {
    const root = scratch();
    const tokenDir = join(root, "tokens");
    writeToken(tokenDir, ROOM, FILE_TOKEN);
    const { accounts } = await startWork(tokenDir);
    const id = setupTokenAccountId(ROOM);
    await expect(accounts.vault.health(id, { refresh: true })).resolves.toMatchObject({
      state: "healthy",
    });
    accounts.vault.noteCutOff(id, { class: "signed_out" });
    // The first read after the cut-off adopts the file's stamp.
    await expect(accounts.vault.health(id, { refresh: true })).resolves.toMatchObject({
      state: "degraded",
    });
    await expect(accounts.vault.health(id, { refresh: true })).resolves.toMatchObject({
      state: "degraded",
    });
    expect(accounts.vault.cutOff(id)?.class).toBe("signed_out");
    writeToken(tokenDir, ROOM, "stand-in-replacement-token");
    await expect(accounts.vault.health(id, { refresh: true })).resolves.toMatchObject({
      state: "healthy",
    });
    expect(accounts.vault.cutOff(id)).toBeUndefined();
  });

  it("tells the home once when the home's readings change this computer's allowance", async () => {
    const root = scratch();
    const tokenDir = join(root, "tokens");
    writeToken(tokenDir, ROOM, FILE_TOKEN);
    const told: string[] = [];
    const held = await startSignIns({
      dataDir: join(root, "data"),
      packaged: false,
      tell: async (channel) => {
        told.push(channel);
        return undefined;
      },
      log: () => {},
      accounts: (options) =>
        startComputerAccounts({
          ...options,
          tokenDir,
          clock: false,
          claude: { available: () => true, usageRead: async () => {} },
        }),
    });
    try {
      const readings = homeAllowanceReadings({
        generatedAt: new Date(NOW).toISOString(),
        fetchedAt: NOW,
        providers: [reading(ROOM, [windowOf("five_hour", "5-hour", 60)])],
      });
      const reports = () => told.filter((channel) => channel === "inf:work:sign-ins").length;
      // Starting up reports on its own; the count that matters is what the order adds.
      await held.host.report();
      await vi.waitFor(() => expect(reports()).toBeGreaterThan(0));
      await held.host.report();
      const before = reports();
      await held.host.answer("inf:sign-ins:home-allowance", [readings]);
      await vi.waitFor(() => expect(reports()).toBeGreaterThan(before));
      // A report asked for now answers after the home hears it, and the order's own report was asked first.
      await held.host.report();
      expect(reports() - before).toBe(2);
      await held.host.answer("inf:sign-ins:home-allowance", [readings]);
      await held.host.report();
      expect(reports() - before).toBe(3);
    } finally {
      await held.close();
    }
  });

  it("adopts no token folder from a run from source, or on Windows, and its own folder when installed", async () => {
    const home = scratch();
    writeToken(join(home, ".config", "claude-tokens"), ROOM, FILE_TOKEN);
    vi.stubEnv("HOME", home);
    try {
      const adopted = async (packaged: boolean) => {
        const root = scratch();
        const accounts = await startComputerAccounts({
          dataDir: join(root, "data"),
          packaged,
          clock: false,
          now: () => NOW,
          onAllowance: () => {},
          claude: { available: () => true, usageRead: async () => {} },
        });
        started.push(accounts);
        return (await accounts.vault.views()).filter(
          (account) => account.providerId === CLAUDE_PROVIDER_ID,
        );
      };
      expect(await adopted(false)).toEqual([]);
      expect((await adopted(true)).map((account) => account.label)).toEqual([ROOM]);
      const platform = Object.getOwnPropertyDescriptor(process, "platform");
      Object.defineProperty(process, "platform", { value: "win32" });
      try {
        expect(await adopted(true)).toEqual([]);
      } finally {
        if (platform) Object.defineProperty(process, "platform", platform);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("starts no idle client to renew a setup-token account after a refusal", async () => {
    const root = scratch();
    const tokenDir = join(root, "tokens");
    writeToken(tokenDir, ROOM, FILE_TOKEN);
    const { accounts } = await startWork(tokenDir);
    await accounts.vault.views();
    const id = setupTokenAccountId(ROOM);
    const dir = join(root, "data", "accounts", CLAUDE_PROVIDER_ID, id);
    let idleClients = 0;
    const backend = new ClaudeAuthBackend({
      available: () => true,
      usageRead: async () => {
        idleClients += 1;
      },
      setupTokenDir: tokenDir,
      // A scratch folder and a stand-in store read, so a renewal that got past its guard never reads the real ~/.claude.
      configDir: () => join(root, "claude"),
      readStore: async () => ({ state: "absent" }),
    });
    await expect(
      backend.renew({ providerId: CLAUDE_PROVIDER_ID, accountId: id, dir }, "vendor_rejected"),
    ).resolves.toEqual({ outcome: "unsupported" });
    expect(idleClients).toBe(0);
  });

  it("treats four computers that report the adopted accounts as able to run the named model", async () => {
    const root = scratch();
    const tokenDir = join(root, "tokens");
    writeToken(tokenDir, ROOM, FILE_TOKEN);
    const reported = await startWork(tokenDir);
    const withAccounts = await signInsReport({
      vault: reported.accounts.vault,
      providers: reported.accounts.providers,
      allowance: reported.accounts.allowance,
    });
    const emptyRoot = scratch();
    const empty = await startWork(join(emptyRoot, "tokens"));
    const withoutAccounts = await signInsReport({
      vault: empty.accounts.vault,
      providers: empty.accounts.providers,
      allowance: empty.accounts.allowance,
    });
    const catalog = claudeAvailableModels();
    const requirements = resolvePlacementRequirements({
      home: { system: "macos", chip: "arm64" },
      workingCopy: true,
    });
    const observation = {
      epoch: "4f0c2a8e-6b1d-4c3e-9a57-2d8f1e0b7c64",
      sequence: 1,
      status: "sampled" as const,
      sampleMs: 250,
      cpu: { logicalCpus: 10, idleFraction: 0.77 },
      memory: {
        totalBytes: 25_165_824 * KIB,
        freeBytes: 356_672 * KIB,
        purgeableBytes: 335_184 * KIB,
        fileBackedBytes: 6_852_624 * KIB,
      },
    };
    const used = memoryUsedBytes(observation.memory);
    if (used === undefined) throw new Error("The recorded memory reading has no used figure.");
    const candidate = (
      id: string,
      physical: string,
      report: typeof withAccounts,
    ): PlacementCandidate => {
      const pool = actualComputerPool(
        id,
        report,
        catalog,
        NOW,
        choiceOver(id, report, () => NOW),
      );
      const served = (pool?.servedBy.get(NAMED_KEY)?.size ?? 0) > 0;
      return {
        computerId: id,
        inReach: true,
        workEnabled: true,
        system: "macos",
        chip: "arm64",
        tools: { git: "available" },
        projectAccess: "available",
        physicalComputerId: physical,
        resources: {
          status: "fresh",
          ageMs: 50,
          memoryUsedBytes: used,
          observation,
        },
        model: {
          result: {
            choice: served ? { provider: CLAUDE_PROVIDER_ID, id: NAMED } : undefined,
            bucket: "high",
            rule: "R1a",
          },
          reasons: [],
          preferenceRank: 0,
          named: { model: NAMED, served, exact: true },
          requiresReasoningWait: false,
        },
      };
    };
    const four = ["work-1", "work-2", "work-3", "work-4"];
    const decision = evaluatePlacement({
      requirements,
      reservations: [],
      candidates: [
        ...four.map((id, index) => candidate(id, `${index + 1}`.repeat(64), withAccounts)),
        candidate("work-none", "9".repeat(64), withoutAccounts),
      ],
    });
    const canTake = decision.candidates.filter(
      (row) => !row.rejections.includes("model-unavailable"),
    );
    expect(canTake.map((row) => row.computerId).sort()).toEqual([...four].sort());
    expect(decision.candidates.find((row) => row.computerId === "work-none")?.rejections).toContain(
      "model-unavailable",
    );
  });
});
