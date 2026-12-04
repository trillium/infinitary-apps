import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  answering,
  baseSpec,
  createClaudeSession,
  result,
} from "../../../tests/helpers/claudeCrewmateScript";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import {
  scriptedClaudeQuery as scriptedQuery,
  scriptedRecordsFlushed,
} from "../../../tests/helpers/scriptedClaudeQuery";
import { questionSessionSpec } from "../session/questionSession";
import type { ResolveClaudeSettings } from "./claudeAccess";
import { CLAUDE_MODELS } from "./claudeModels";
import { CLAUDE_MODEL_PROVIDER } from "./claudeQueryCore";
import {
  configureClaudeSetupToken,
  parseSetupToken,
  readSetupToken,
  redactSetupToken,
  SETUP_TOKEN_CACHE_MS,
  setupTokenConfigured,
  setupTokenDigest,
} from "./claudeSetupToken";
import { resetStoreLeasesForTest } from "./claudeStoreLease";
import { configureClaudeTokenPool } from "./claudeTokenPool";
import { createClaudeSessionFactory } from "./session";

/**
 * A Claude setup token (docs/claude-client.md, "A Claude setup token"): the
 * program that prints it, what its answer is checked against, how long it is
 * kept, and that a session hands it to its own client alone - as the
 * client's `CLAUDE_CODE_OAUTH_TOKEN` - while an ambient one still never
 * reaches any client.
 */

const TOKEN = "sk-ant-oat01-setup-token-not-a-real-token-0123456789";
const ANOTHER = "sk-ant-oat01-another-setup-token-not-real-9876543210";
const COMMAND = ["/usr/bin/security", "find-generic-password", "-w"] as const;

beforeEach(() => {
  resetStoreLeasesForTest();
});

afterEach(async () => {
  configureClaudeSetupToken(undefined);
  configureClaudeTokenPool(undefined);
  vi.restoreAllMocks();
  await scriptedRecordsFlushed();
});

describe("reading the setup token", () => {
  it("takes one token off the program's printout and nothing else", () => {
    expect(parseSetupToken(`${TOKEN}\n`)).toBe(TOKEN);
    expect(parseSetupToken(`  ${TOKEN}  `)).toBe(TOKEN);
    expect(parseSetupToken("")).toBeUndefined();
    expect(parseSetupToken("short")).toBeUndefined();
    expect(parseSetupToken(`${TOKEN}\nsecond line`)).toBeUndefined();
    expect(parseSetupToken(`Your token is ${TOKEN}`)).toBeUndefined();
  });

  it("names a token by a digest that says nothing of its value and tells two tokens apart", () => {
    expect(setupTokenDigest(TOKEN)).toBe(setupTokenDigest(TOKEN));
    expect(setupTokenDigest(TOKEN)).not.toBe(setupTokenDigest(ANOTHER));
    expect(setupTokenDigest(TOKEN)).toMatch(/^[0-9a-f]{16}$/);
    expect(setupTokenDigest(TOKEN)).not.toContain(TOKEN.slice(10, 24));
  });

  it("takes the token out of any line that may go to a log", () => {
    expect(redactSetupToken(`401 for ${TOKEN} twice ${TOKEN}`, TOKEN)).toBe(
      "401 for [setup token] twice [setup token]",
    );
    expect(redactSetupToken("nothing here", TOKEN)).toBe("nothing here");
    expect(redactSetupToken("nothing here", undefined)).toBe("nothing here");
  });

  it("has no token until a program is named, and runs only the program it is given", async () => {
    const run = vi.fn(async () => `${TOKEN}\n`);
    expect(setupTokenConfigured()).toBe(false);
    expect(await readSetupToken({ run })).toBeUndefined();
    expect(run).not.toHaveBeenCalled();

    configureClaudeSetupToken([...COMMAND]);
    expect(setupTokenConfigured()).toBe(true);
    expect(await readSetupToken({ run })).toBe(TOKEN);
    expect(run).toHaveBeenCalledWith([...COMMAND]);

    configureClaudeSetupToken([]);
    expect(setupTokenConfigured()).toBe(false);
  });

  it("keeps the answer for a short while, so asking for health does not run the program each time", async () => {
    configureClaudeSetupToken([...COMMAND]);
    let clock = 1_000;
    const run = vi.fn(async () => (run.mock.calls.length === 1 ? TOKEN : ANOTHER));
    const options = { run, now: () => clock };

    expect(await readSetupToken(options)).toBe(TOKEN);
    clock += SETUP_TOKEN_CACHE_MS - 1;
    expect(await readSetupToken(options)).toBe(TOKEN);
    expect(run).toHaveBeenCalledTimes(1);

    // After the window the program is asked again, and a replaced token is seen.
    clock += 2;
    expect(await readSetupToken(options)).toBe(ANOTHER);
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("asks once for several readers that arrive together", async () => {
    configureClaudeSetupToken([...COMMAND]);
    let finish: (printed: string) => void = () => {};
    const run = vi.fn(
      () =>
        new Promise<string>((resolve) => {
          finish = resolve;
        }),
    );
    const readers = [readSetupToken({ run }), readSetupToken({ run }), readSetupToken({ run })];
    finish(TOKEN);
    expect(await Promise.all(readers)).toEqual([TOKEN, TOKEN, TOKEN]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("reads a program that fails, or prints something that is not a token, as no token", async () => {
    configureClaudeSetupToken([...COMMAND]);
    expect(
      await readSetupToken({
        run: async () => {
          throw new Error(`failed with ${TOKEN}`);
        },
      }),
    ).toBeUndefined();

    configureClaudeSetupToken([...COMMAND]);
    expect(await readSetupToken({ run: async () => "no keychain item\n" })).toBeUndefined();
  });

  it("forgets the old answer when another program is named", async () => {
    configureClaudeSetupToken([...COMMAND]);
    expect(await readSetupToken({ run: async () => TOKEN })).toBe(TOKEN);
    configureClaudeSetupToken(["/usr/local/bin/other-program"]);
    expect(await readSetupToken({ run: async () => ANOTHER })).toBe(ANOTHER);
  });
});

describe("a session's client and the setup token", () => {
  it("hands a rolling session's client the token as its own login, and no other client", async () => {
    const { factory, harness } = scriptedQuery({
      onInput: answering(() => [result({ cost: 0.01, input: 10, output: 2 })]),
    });
    const session = await createClaudeSession(
      { ...baseSpec, model: "claude-opus-5-5", setupToken: async () => TOKEN },
      factory,
    );
    await session.prompt("go");
    const options = harness().options;
    expect(options.env?.CLAUDE_CODE_OAUTH_TOKEN).toBe(TOKEN);
    // Nothing else of an ambient credential comes with it.
    expect(options.env?.ANTHROPIC_API_KEY).toBeUndefined();
    expect(options.env?.ANTHROPIC_AUTH_TOKEN).toBeUndefined();
    expect(options.env?.ANTHROPIC_BASE_URL).toBeUndefined();
    session.dispose();
  });

  it("hands a one-shot's client the token too, and keeps an ambient one out", async () => {
    const { factory, harness } = scriptedQuery({
      onInput: (_message, emit) =>
        emit({
          type: "result",
          subtype: "success",
          is_error: false,
          result: "left",
          total_cost_usd: 0,
          modelUsage: {},
        }),
    });
    const settings: ResolveClaudeSettings = async () => ({
      effective: {},
      provenance: {},
      sources: [],
    });
    const ambient = { PATH: "/usr/bin", HOME: "/home/person", CLAUDE_CODE_OAUTH_TOKEN: "ambient" };
    const spec = questionSessionSpec({
      homeDir: "/tmp/fm-home",
      binding: { backend: "claude", accountId: "acct_claude" },
      model: { provider: CLAUDE_MODEL_PROVIDER, id: CLAUDE_MODELS[0]?.id ?? "claude-haiku-4-5" },
      instruction: "Answer with exactly one of: left, right.",
    });
    const depsFor = (setupToken?: () => Promise<string | undefined>) =>
      createClaudeSessionFactory({
        configDir: "/home/person/.claude",
        env: () => ambient,
        checkClient: async () => ({ state: "ready", executable: "/usr/local/bin/claude" }),
        resolveWorkSettings: settings,
        query: factory,
        ...(setupToken ? { setupToken } : {}),
      });

    const without = await depsFor().open(spec);
    await without.prompt("Which way?");
    // No token was given: the ambient one is removed, as for every client.
    expect(harness().options.env?.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined();
    without.dispose();
    resetStoreLeasesForTest();

    const withToken = await depsFor(async () => TOKEN).open(spec);
    await withToken.prompt("Which way?");
    expect(harness().options.env?.CLAUDE_CODE_OAUTH_TOKEN).toBe(TOKEN);
    withToken.dispose();
  });

  it("starts the client without a token when the program fails to answer", async () => {
    const { factory, harness } = scriptedQuery({
      onInput: answering(() => [result({ cost: 0.01, input: 10, output: 2 })]),
    });
    const session = await createClaudeSession(
      {
        ...baseSpec,
        model: "claude-opus-5-5",
        setupToken: async () => {
          throw new Error("the program is gone");
        },
      },
      factory,
    );
    await session.prompt("go");
    expect(harness().options.env?.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined();
    session.dispose();
  });
});

/**
 * SCR-120's approved plan, part pool-engine, for a one-shot's client: a spent
 * plan window of a pooled token the pool steps past stays off the account's
 * pushed quota, while a reading that says the turn answers on extra usage
 * always reaches it, because the Keep going on credits switch is the
 * person's consent to spend credits (docs/quota.md).
 */
describe("a one-shot on a pooled token and the account's rate-limit readings", () => {
  const MEL = "sk-ant-oat01-oneshot-mel-not-a-real-token-1111111111";
  const SHARED = "sk-ant-oat01-oneshot-shared-not-a-real-token-2222222222";
  const resetsAt = Math.floor(Date.now() / 1000) + 3600;
  const spent = { status: "rejected", resetsAt, rateLimitType: "five_hour" };
  const onExtraUsage = { ...spent, overageStatus: "allowed", isUsingOverage: true };

  async function askOnce(info: Record<string, unknown>) {
    const dir = scratchDir("infinitary-oneshot-pool-");
    configureClaudeTokenPool({
      tokens: [
        ["mel@example.com", MEL],
        ["shared@example.com", SHARED],
      ].map(([account, value]) => {
        const file = join(dir, `${account}.token`);
        writeFileSync(file, value as string, { mode: 0o600 });
        return { account: account as string, file };
      }),
      rule: "order",
    });
    const { factory } = scriptedQuery({
      onInput: (_message, emit) => {
        emit({ type: "rate_limit_event", rate_limit_info: info });
        emit({
          type: "result",
          subtype: "success",
          is_error: false,
          result: "left",
          total_cost_usd: 0,
          modelUsage: {},
        });
      },
    });
    const readings: Array<{ status: string; usingOverage?: boolean }> = [];
    const settings: ResolveClaudeSettings = async () => ({
      effective: {},
      provenance: {},
      sources: [],
    });
    const session = await createClaudeSessionFactory({
      configDir: "/home/person/.claude",
      env: () => ({ PATH: "/usr/bin", HOME: "/home/person" }),
      checkClient: async () => ({ state: "ready", executable: "/usr/local/bin/claude" }),
      resolveWorkSettings: settings,
      query: factory,
      setupToken: () => readSetupToken(),
      onRateLimit: (_account, reading) => readings.push(reading),
    }).open(
      questionSessionSpec({
        homeDir: "/tmp/fm-home",
        binding: { backend: "claude", accountId: "acct_claude" },
        model: { provider: CLAUDE_MODEL_PROVIDER, id: CLAUDE_MODELS[0]?.id ?? "claude-haiku-4-5" },
        instruction: "Answer with exactly one of: left, right.",
      }),
    );
    await session.prompt("Which way?");
    session.dispose();
    return readings;
  }

  it("keeps a spent plan window of a token the pool can step past off the account", async () => {
    expect(await askOnce(spent)).toEqual([]);
  });

  it("still tells the account when the turn answers on extra usage", async () => {
    expect(await askOnce(onExtraUsage)).toEqual([
      expect.objectContaining({ status: "rejected", usingOverage: true }),
    ]);
  });
});
