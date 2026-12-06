import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { QUOTA_PROVIDERS } from "../quota/auth";
import { configureClaudeQuotaSource } from "../quota/claudeQuotaSource";
import { createQuotaFetcher } from "../quota/fetchQuota";
import type { ProviderOutcome } from "../quota/outcome";
import { type CachedQuota, QUOTA_SOURCE_DOWN, type QuotaView } from "../quota/quotaSource";
import {
  configureClaudeSetupToken,
  readSetupToken,
  settleSetupTokenCutOff,
} from "./claudeSetupToken";
import {
  claudeOutsideReading,
  claudeTokenPoolConfigured,
  configureClaudeTokenPool,
  headroomOf,
  pickPoolToken,
  poolLeftOn,
  poolNextOn,
  poolQuotaReading,
} from "./claudeTokenPool";

/**
 * A pool of setup tokens (docs/claude-client.md, "A pool of setup tokens"):
 * a turn runs on the token whose account has the most allowance left,
 * according to the quota source, and never waits on that source. Every token
 * here is a made-up string in a scratch file.
 */

const NOW = Date.parse("2026-12-01T12:00:00Z");
const TOKENS = {
  mel: "sk-ant-oat01-pool-mel-not-a-real-token-1111111111",
  shared: "sk-ant-oat01-pool-shared-not-a-real-token-2222222222",
  third: "sk-ant-oat01-pool-third-not-a-real-token-3333333333",
} as const;

const left = (...percent: number[]): ProviderOutcome => ({
  status: "ok",
  windows: percent.map((percentRemaining, index) => ({
    id: `w${index}`,
    label: `Window ${index}`,
    percentRemaining,
  })),
  measuredAt: NOW,
});

const unmetered: ProviderOutcome = {
  status: "unavailable",
  windows: [],
  reason: QUOTA_SOURCE_DOWN,
};

/** A quota source standing in: what each account reads as. An account not named reads unmetered. */
function quotaOf(
  readings: Record<string, ProviderOutcome | QuotaView>,
): CachedQuota & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    async view(account) {
      asked.push(account);
      const reading = readings[account] ?? unmetered;
      return "outcome" in reading ? reading : { outcome: reading, stale: false };
    },
  };
}

function tokenFiles(): Record<keyof typeof TOKENS, string> {
  const dir = scratchDir("infinitary-token-pool-");
  mkdirSync(dir, { recursive: true });
  const files = {} as Record<keyof typeof TOKENS, string>;
  for (const name of Object.keys(TOKENS) as Array<keyof typeof TOKENS>) {
    files[name] = join(dir, `${name}@example.com.token`);
    // A token saved from a wrapped terminal ends in a newline.
    writeFileSync(files[name], `${TOKENS[name]}\n`, { mode: 0o600 });
  }
  return files;
}

afterEach(() => {
  configureClaudeTokenPool(undefined);
  configureClaudeQuotaSource(undefined);
  configureClaudeSetupToken(undefined);
  vi.restoreAllMocks();
});

describe("how much a reading leaves", () => {
  it("is the share left in the window that stops the account first", () => {
    expect(headroomOf(left(80, 20, 55))).toBe(20);
    expect(headroomOf(left(0))).toBe(0);
  });

  it("is nothing known when the reading is none: unmetered is not plenty and not spent", () => {
    expect(headroomOf(unmetered)).toBeUndefined();
    expect(headroomOf({ status: "ok", windows: [] })).toBeUndefined();
    expect(headroomOf({ status: "auth_required", windows: [] })).toBeUndefined();
  });
});

describe("which token a turn runs on", () => {
  function pool(
    order: Array<keyof typeof TOKENS>,
    readings: Record<string, ProviderOutcome | QuotaView>,
  ) {
    const files = tokenFiles();
    const quota = quotaOf(readings);
    configureClaudeTokenPool({
      tokens: order.map((name) => ({ account: `${name}@example.com`, file: files[name] })),
      quota,
    });
    return { files, quota };
  }

  it("is the one with the most allowance left, by the window that binds it", async () => {
    pool(["mel", "shared"], {
      "mel@example.com": left(90, 15),
      "shared@example.com": left(50, 60),
    });
    const pick = await pickPoolToken();
    expect(pick?.account).toBe("shared@example.com");
    expect(pick?.token).toBe(TOKENS.shared);
  });

  it("passes over an account that is spent while another has anything left", async () => {
    pool(["mel", "shared"], {
      "mel@example.com": left(0, 100),
      "shared@example.com": left(3),
    });
    expect((await pickPoolToken())?.account).toBe("shared@example.com");
  });

  it("still picks one when every account is spent, the one that comes back soonest by most left", async () => {
    pool(["mel", "shared"], { "mel@example.com": left(0), "shared@example.com": left(0) });
    expect((await pickPoolToken())?.account).toBe("mel@example.com");
  });

  it("puts an unmetered account after one known to have allowance and before one known to be spent", async () => {
    pool(["mel", "shared", "third"], {
      "mel@example.com": left(0),
      "shared@example.com": unmetered,
      "third@example.com": left(8),
    });
    expect((await pickPoolToken())?.account).toBe("third@example.com");

    configureClaudeTokenPool(undefined);
    pool(["mel", "shared"], { "mel@example.com": left(0), "shared@example.com": unmetered });
    expect((await pickPoolToken())?.account).toBe("shared@example.com");
  });

  it("falls back to the first token in the settings' order when nothing can be read", async () => {
    pool(["third", "mel", "shared"], {});
    expect((await pickPoolToken())?.account).toBe("third@example.com");
  });

  it("uses the settings' order alone when no quota source is named", async () => {
    const files = tokenFiles();
    configureClaudeTokenPool({
      tokens: [
        { account: "shared@example.com", file: files.shared },
        { account: "mel@example.com", file: files.mel },
      ],
    });
    expect((await pickPoolToken())?.account).toBe("shared@example.com");
  });

  it("skips a token file that cannot be read or holds no token, and has none when none can", async () => {
    const files = tokenFiles();
    const empty = join(scratchDir("infinitary-token-pool-"), "empty.token");
    mkdirSync(join(empty, ".."), { recursive: true });
    writeFileSync(empty, "not a token\n");
    configureClaudeTokenPool({
      tokens: [
        { account: "gone@example.com", file: join(files.mel, "..", "missing.token") },
        { account: "empty@example.com", file: empty },
        { account: "mel@example.com", file: files.mel },
      ],
      quota: quotaOf({ "mel@example.com": left(10) }),
    });
    expect((await pickPoolToken())?.account).toBe("mel@example.com");

    configureClaudeTokenPool({
      tokens: [{ account: "gone@example.com", file: join(files.mel, "..", "missing.token") }],
    });
    expect(await pickPoolToken()).toBeUndefined();
  });

  it("asks the quota source for each readable token's account and nothing else", async () => {
    const { quota } = pool(["mel", "shared"], {});
    await pickPoolToken();
    expect([...quota.asked].sort()).toEqual(["mel@example.com", "shared@example.com"]);
  });

  it("hands the pick to the client as the setup token a session runs on", async () => {
    pool(["mel", "shared"], {
      "mel@example.com": left(10),
      "shared@example.com": left(70),
    });
    expect(claudeTokenPoolConfigured()).toBe(true);
    expect(await readSetupToken()).toBe(TOKENS.shared);
  });

  it("is the setup token command's way in only when no pool is named", async () => {
    expect(claudeTokenPoolConfigured()).toBe(false);
    configureClaudeSetupToken(["/usr/bin/security", "-w"]);
    const printed = "sk-ant-oat01-command-not-a-real-token-4444444444";
    expect(await readSetupToken({ run: async () => printed })).toBe(printed);
  });

  it("never writes a token's value to a log", async () => {
    const written = [
      vi.spyOn(console, "info").mockImplementation(() => {}),
      vi.spyOn(console, "warn").mockImplementation(() => {}),
      vi.spyOn(console, "log").mockImplementation(() => {}),
      vi.spyOn(console, "error").mockImplementation(() => {}),
    ];
    pool(["mel", "shared"], { "mel@example.com": left(10), "shared@example.com": left(70) });
    await pickPoolToken();
    await poolQuotaReading();
    const text = written
      .flatMap((spy) => spy.mock.calls)
      .flat()
      .map(String)
      .join("\n");
    for (const token of Object.values(TOKENS)) expect(text).not.toContain(token);
  });
});

describe("the row for the account the pool is on", () => {
  it("is the reading the pick was made on, with the age it carries", async () => {
    const files = tokenFiles();
    const aged: QuotaView = {
      outcome: { ...left(40), measuredAt: NOW - 45 * 60_000 },
      ageMs: 45 * 60_000,
      stale: true,
    };
    configureClaudeTokenPool({
      tokens: [{ account: "mel@example.com", file: files.mel }],
      quota: quotaOf({ "mel@example.com": aged }),
    });
    const reading = await poolQuotaReading();
    expect(reading?.status).toBe("ok");
    expect(reading?.measuredAt).toBe(NOW - 45 * 60_000);
  });

  it("is nothing when no pool is named, so the row reads as it did before", async () => {
    expect(await poolQuotaReading()).toBeUndefined();
  });

  it("is a reading that says it is unmetered, not a zero, when the source is down", async () => {
    const files = tokenFiles();
    configureClaudeTokenPool({
      tokens: [{ account: "mel@example.com", file: files.mel }],
      quota: quotaOf({}),
    });
    expect(await poolQuotaReading()).toMatchObject({
      status: "unavailable",
      reason: QUOTA_SOURCE_DOWN,
    });
  });
});

describe("the allowance row while a pool is named", () => {
  const claudeAccount = () => {
    const entry = QUOTA_PROVIDERS.find((provider) => provider.quotaId === "claude");
    if (!entry) throw new Error("no quota provider claude");
    return {
      accountId: "acct_claude",
      accountLabel: "Personal",
      quotaId: entry.quotaId,
      piId: entry.piId,
      providerLabel: entry.label,
    };
  };

  it("is read from the snapshot, never from the usage endpoint and never with a credential", async () => {
    const files = tokenFiles();
    configureClaudeTokenPool({
      tokens: [{ account: "mel@example.com", file: files.mel }],
      quota: quotaOf({ "mel@example.com": left(35, 80) }),
    });
    const vendor = vi.fn(async () => ({ status: 200, json: {} }));
    const resolve = vi.fn(async () => ({ apiKey: "k", usingOAuth: true }));
    const fetchQuota = createQuotaFetcher({
      auth: { accounts: () => [claudeAccount()], resolve },
      http: vendor,
      models: () => [],
      now: () => NOW,
      outsideReading: (now) => claudeOutsideReading(now),
    });
    const { snapshot } = await fetchQuota();
    expect(snapshot.providers[0]).toMatchObject({ status: "ok", measuredAt: NOW });
    expect(snapshot.providers[0]?.windows.map((window) => window.percentRemaining)).toEqual([
      35, 80,
    ]);
    expect(vendor).not.toHaveBeenCalled();
    expect(resolve).not.toHaveBeenCalled();
  });

  it("stays a row that reads unmetered when the snapshot is down, and still never asks the vendor", async () => {
    const files = tokenFiles();
    configureClaudeTokenPool({
      tokens: [{ account: "mel@example.com", file: files.mel }],
      quota: quotaOf({}),
    });
    const vendor = vi.fn(async () => ({ status: 200, json: {} }));
    const fetchQuota = createQuotaFetcher({
      auth: {
        accounts: () => [claudeAccount()],
        resolve: async () => ({ apiKey: "k", usingOAuth: true }),
      },
      http: vendor,
      models: () => [],
      now: () => NOW,
      outsideReading: (now) => claudeOutsideReading(now),
    });
    const { snapshot } = await fetchQuota();
    expect(snapshot.providers[0]).toMatchObject({
      status: "unavailable",
      reason: QUOTA_SOURCE_DOWN,
    });
    expect(vendor).not.toHaveBeenCalled();
  });

  it.each([
    ["missing", () => join(scratchDir("infinitary-token-pool-"), "gone.token"), undefined],
    ["malformed", undefined, "not a setup token at all"],
  ] as const)("never asks the vendor when every token file is %s", async (_kind, gone, text) => {
    const file =
      gone?.() ??
      (() => {
        const path = join(scratchDir("infinitary-token-pool-"), "bad.token");
        writeFileSync(path, text ?? "");
        return path;
      })();
    mkdirSync(join(file, ".."), { recursive: true });
    configureClaudeTokenPool({
      tokens: [{ account: "mel@example.com", file }],
      quota: quotaOf({ "mel@example.com": left(35, 80) }),
    });
    const vendor = vi.fn(async () => ({ status: 200, json: {} }));
    const resolve = vi.fn(async () => ({ apiKey: "k", usingOAuth: true }));
    const fetchQuota = createQuotaFetcher({
      auth: { accounts: () => [claudeAccount()], resolve },
      http: vendor,
      models: () => [],
      now: () => NOW,
      outsideReading: (now) => claudeOutsideReading(now),
    });
    const { snapshot } = await fetchQuota();
    expect(snapshot.providers[0]).toMatchObject({ status: "ok", measuredAt: NOW });
    expect(vendor).not.toHaveBeenCalled();
    expect(resolve).not.toHaveBeenCalled();
  });

  it("leaves the reading from a file or a program to the source that names it when no pool is named", async () => {
    expect(await claudeOutsideReading(NOW)).toBeUndefined();
    configureClaudeQuotaSource({ file: join(scratchDir("infinitary-token-pool-"), "gone.json") });
    expect((await claudeOutsideReading(NOW))?.reason).toBe("quota_source_failed");
  });
});

describe("the pool's own order, with a reserve", () => {
  function ordered(readings: Record<string, ProviderOutcome | QuotaView>, reservePercent?: number) {
    const files = tokenFiles();
    configureClaudeTokenPool({
      tokens: (["mel", "shared", "third"] as const).map((name) => ({
        account: `${name}@example.com`,
        file: files[name],
      })),
      quota: quotaOf(readings),
      rule: "order",
      ...(reservePercent === undefined ? {} : { reservePercent }),
    });
  }

  it("keeps to the first token while it has more than the reserve left, though another has more", async () => {
    ordered({ "mel@example.com": left(40), "shared@example.com": left(95) });
    expect((await pickPoolToken())?.account).toBe("mel@example.com");
  });

  it("gives way to the next token once the first is at the reserve, 10 percent unless named", async () => {
    ordered({
      "mel@example.com": left(10),
      "shared@example.com": left(5),
      "third@example.com": left(70),
    });
    expect((await pickPoolToken())?.account).toBe("third@example.com");
  });

  it("takes the reserve the person named", async () => {
    ordered(
      { "mel@example.com": left(30), "shared@example.com": left(60), "third@example.com": left(5) },
      35,
    );
    expect((await pickPoolToken())?.account).toBe("shared@example.com");
  });

  it("leaves an unread account in its place in the order", async () => {
    ordered({ "shared@example.com": left(90) });
    expect((await pickPoolToken())?.account).toBe("mel@example.com");
  });

  it("runs the order on to empty when every token is inside its reserve", async () => {
    ordered({
      "mel@example.com": left(8),
      "shared@example.com": left(9),
      "third@example.com": left(2),
    });
    expect((await pickPoolToken())?.account).toBe("mel@example.com");
  });

  it("moves past a token with nothing left to the next in order, though a later one has more", async () => {
    ordered({
      "mel@example.com": left(0),
      "shared@example.com": left(3),
      "third@example.com": left(6),
    });
    expect((await pickPoolToken())?.account).toBe("shared@example.com");
  });
});

describe("a paused token", () => {
  function twoPaused(paused: "mel" | "shared" | "both") {
    const files = tokenFiles();
    configureClaudeTokenPool({
      tokens: [
        { account: "mel@example.com", file: files.mel, paused: paused !== "shared" },
        { account: "shared@example.com", file: files.shared, paused: paused !== "mel" },
      ],
      quota: quotaOf({ "mel@example.com": left(99), "shared@example.com": left(1) }),
    });
  }

  it("is never picked, though it has the most left", async () => {
    twoPaused("mel");
    expect((await pickPoolToken())?.token).toBe(TOKENS.shared);
  });

  it("leaves no token to pick when every one is paused", async () => {
    twoPaused("both");
    expect(await pickPoolToken()).toBeUndefined();
  });

  it("is not another token to step to when a turn is refused as spent", async () => {
    twoPaused("mel");
    await pickPoolToken();
    expect(
      settleSetupTokenCutOff(TOKENS.shared, {
        class: "no_headroom",
        resetsAt: Date.now() + 3_600_000,
      }),
    ).toBe(false);
  });
});

describe("a token refused as spent", () => {
  const SOON = () => Date.now() + 3_600_000;
  const spent = (resetsAt: number) => ({ class: "no_headroom" as const, resetsAt });

  /** The pool as a session meets it: a turn has picked a token before its refusal comes. */
  async function twoInOrder(extra: { holds?: Record<string, number> } = {}) {
    const files = tokenFiles();
    const written: Array<Record<string, number>> = [];
    configureClaudeTokenPool({
      tokens: [
        { account: "mel@example.com", file: files.mel },
        { account: "shared@example.com", file: files.shared },
      ],
      rule: "order",
      holds: {
        read: () => extra.holds ?? {},
        write: (holds) => written.push(holds),
      },
    });
    await pickPoolToken();
    return written;
  }

  it("is held on its own until its reset: the next token is picked and the account is not cut off", async () => {
    const written = await twoInOrder();
    const resetsAt = SOON();
    expect((await pickPoolToken())?.token).toBe(TOKENS.mel);
    expect(settleSetupTokenCutOff(TOKENS.mel, spent(resetsAt))).toBe(true);
    expect((await pickPoolToken())?.token).toBe(TOKENS.shared);
    expect(written.at(-1)).toEqual({ "mel@example.com": resetsAt });
  });

  it("still steps to the next token when the holds file cannot be written", async () => {
    const files = tokenFiles();
    configureClaudeTokenPool({
      tokens: [
        { account: "mel@example.com", file: files.mel },
        { account: "shared@example.com", file: files.shared },
      ],
      rule: "order",
      holds: {
        read: () => ({}),
        write: () => {
          throw new Error("disk full");
        },
      },
    });
    await pickPoolToken();
    expect(settleSetupTokenCutOff(TOKENS.mel, spent(SOON()))).toBe(true);
    expect((await pickPoolToken())?.token).toBe(TOKENS.shared);
  });

  it("leaves the cut-off standing when every token is held", async () => {
    await twoInOrder();
    settleSetupTokenCutOff(TOKENS.mel, spent(SOON()));
    expect(settleSetupTokenCutOff(TOKENS.shared, spent(SOON()))).toBe(false);
  });

  it("runs on the token that resets first when every token is held", async () => {
    await twoInOrder();
    const first = SOON();
    settleSetupTokenCutOff(TOKENS.mel, spent(first + 7_200_000));
    settleSetupTokenCutOff(TOKENS.shared, spent(first));
    expect((await pickPoolToken())?.token).toBe(TOKENS.shared);
  });

  it("is held again from the saved holds after a restart", async () => {
    await twoInOrder({ holds: { "mel@example.com": SOON() } });
    expect((await pickPoolToken())?.token).toBe(TOKENS.shared);
  });

  it("comes back once its reset has passed", async () => {
    await twoInOrder({ holds: { "mel@example.com": Date.now() - 1000 } });
    expect((await pickPoolToken())?.token).toBe(TOKENS.mel);
  });

  it("holds nothing for a refusal with no reset, a past reset or one for a single model", async () => {
    await twoInOrder();
    expect(settleSetupTokenCutOff(TOKENS.mel, { class: "no_headroom" })).toBe(false);
    expect(settleSetupTokenCutOff(TOKENS.mel, spent(Date.now() - 1000))).toBe(false);
    expect(settleSetupTokenCutOff(TOKENS.mel, { ...spent(SOON()), model: "claude-opus-5-5" })).toBe(
      false,
    );
    expect((await pickPoolToken())?.token).toBe(TOKENS.mel);
  });

  // Reads are lazy, so the first refusal cannot know the other token is unreadable and steps once;
  // the resent turn passes it over and runs on the held token, and only the next refusal is the account's.
  it("steps once onto the held token when the only other token cannot be read, then holds the account", async () => {
    const files = tokenFiles();
    configureClaudeTokenPool({
      tokens: [
        { account: "mel@example.com", file: files.mel },
        { account: "shared@example.com", file: `${files.shared}.gone` },
      ],
      rule: "order",
    });
    expect((await pickPoolToken())?.token).toBe(TOKENS.mel);
    expect(settleSetupTokenCutOff(TOKENS.mel, spent(SOON()))).toBe(true);
    // The resent turn passes over the unreadable token and falls back to the held one.
    expect((await pickPoolToken())?.token).toBe(TOKENS.mel);
    expect(settleSetupTokenCutOff(TOKENS.mel, spent(SOON()))).toBe(false);
  });

  it("falls back to the held tokens, the soonest reset first, when no open one can be read", async () => {
    const files = tokenFiles();
    const soon = SOON();
    configureClaudeTokenPool({
      tokens: [
        { account: "mel@example.com", file: files.mel },
        { account: "shared@example.com", file: files.shared },
        { account: "third@example.com", file: `${files.third}.gone` },
      ],
      rule: "order",
      holds: {
        read: () => ({ "mel@example.com": soon + 7_200_000, "shared@example.com": soon }),
        write: () => {},
      },
    });
    expect((await pickPoolToken())?.token).toBe(TOKENS.shared);
  });

  it("is not the pool's business when the token is not one of its own", async () => {
    await twoInOrder();
    expect(
      settleSetupTokenCutOff("sk-ant-oat01-someone-else-not-real-9999999999", spent(SOON())),
    ).toBe(false);
    expect((await pickPoolToken())?.token).toBe(TOKENS.mel);
  });
});

describe("a token kept in protected storage", () => {
  it("is read through the pool's reader by its account, in the order given", async () => {
    const asked: string[] = [];
    configureClaudeTokenPool({
      tokens: [{ account: "mel@example.com" }, { account: "shared@example.com" }],
      secret: async (account) => {
        asked.push(account);
        return account.startsWith("mel") ? undefined : `${TOKENS.shared}\n`;
      },
    });
    expect((await pickPoolToken())?.token).toBe(TOKENS.shared);
    expect(asked).toContain("mel@example.com");
  });

  it("reads only the token it picks, never a token file a turn does not run on", async () => {
    const files = tokenFiles();
    const opened: string[] = [];
    const pick = await pickPoolToken({
      pool: {
        tokens: [
          { account: "mel@example.com", file: files.mel },
          { account: "shared@example.com", file: files.shared },
        ],
        rule: "order",
      },
      readFile: async (path) => {
        opened.push(path);
        return TOKENS.mel;
      },
    });
    expect(pick?.account).toBe("mel@example.com");
    expect(opened).toEqual([files.mel]);
  });

  it("passes over a picked token that cannot be read and reads the next in the order", async () => {
    const files = tokenFiles();
    const opened: string[] = [];
    const pick = await pickPoolToken({
      pool: {
        tokens: [
          { account: "mel@example.com", file: files.mel },
          { account: "shared@example.com", file: files.shared },
        ],
        rule: "order",
      },
      readFile: async (path) => {
        opened.push(path);
        if (path === files.mel) throw new Error("gone");
        return TOKENS.shared;
      },
    });
    expect(pick?.account).toBe("shared@example.com");
    expect(opened).toEqual([files.mel, files.shared]);
  });
});

// SCR-120, part pool-settings-ui: the box in Settings names the token the next turn runs on and
// why, from the same ranking a turn uses, and reads no token's value to do it.
describe("which token the next turn runs on, and why", () => {
  function pool(
    order: Array<keyof typeof TOKENS>,
    readings: Record<string, ProviderOutcome | QuotaView>,
    rule: "order" | "most-left" = "order",
  ) {
    const files = tokenFiles();
    const configured = {
      tokens: order.map((name) => ({ account: `${name}@example.com`, file: files[name] })),
      quota: quotaOf(readings),
      rule,
    };
    configureClaudeTokenPool(configured);
    return configured;
  }

  it("is the top of the order while it has room, whatever the others hold", async () => {
    const configured = pool(["mel", "shared"], {
      "mel@example.com": left(40),
      "shared@example.com": left(95),
    });
    expect(await poolNextOn(configured)).toEqual({
      account: "mel@example.com",
      why: "first",
      roomRead: true,
    });
  });

  it("names a paused token above the first open one, and claims no room read without a reading", async () => {
    const files = tokenFiles();
    const bare = {
      tokens: [
        { account: "shared@example.com", file: files.shared, paused: true },
        { account: "mel@example.com", file: files.mel },
      ],
    };
    expect(await poolNextOn(bare)).toEqual({
      account: "mel@example.com",
      why: "first",
      pausedAbove: "shared@example.com",
    });
  });

  it("is the top of the order when no allowance source is named", async () => {
    const files = tokenFiles();
    const bare = {
      tokens: [
        { account: "shared@example.com", file: files.shared },
        { account: "mel@example.com", file: files.mel },
      ],
    };
    expect(await poolNextOn(bare)).toEqual({ account: "shared@example.com", why: "first" });
  });

  it("names the token that gave way and because it is inside its reserve or spent", async () => {
    const reserved = pool(["mel", "shared"], {
      "mel@example.com": left(10),
      "shared@example.com": left(60),
    });
    expect(await poolNextOn(reserved)).toEqual({
      account: "shared@example.com",
      why: "passed",
      passed: { account: "mel@example.com", because: "reserve" },
    });
    const spent = pool(["mel", "shared"], {
      "mel@example.com": left(0),
      "shared@example.com": left(5),
    });
    expect(await poolNextOn(spent)).toMatchObject({
      account: "shared@example.com",
      passed: { account: "mel@example.com", because: "spent" },
    });
  });

  it("says the top token is down to its reserve, or used up, when every open token is, and claims no room", async () => {
    const reserved = pool(["mel", "shared"], {
      "mel@example.com": left(8),
      "shared@example.com": left(5),
    });
    expect(await poolNextOn(reserved)).toEqual({
      account: "mel@example.com",
      why: "first",
      low: "reserve",
    });
    const spent = pool(["mel", "shared"], {
      "mel@example.com": left(0),
      "shared@example.com": left(0),
    });
    expect(await poolNextOn(spent)).toEqual({
      account: "mel@example.com",
      why: "first",
      low: "spent",
    });
  });

  it("is the one with the most left under the most-left rule", async () => {
    const configured = pool(
      ["mel", "shared"],
      { "mel@example.com": left(40), "shared@example.com": left(95) },
      "most-left",
    );
    expect(await poolNextOn(configured)).toEqual({
      account: "shared@example.com",
      why: "most-left",
    });
  });

  it("passes over a paused token and one held until its reset, and says when every one is held", async () => {
    const files = tokenFiles();
    const configured = {
      tokens: [
        { account: "mel@example.com", file: files.mel, paused: true },
        { account: "shared@example.com", file: files.shared },
        { account: "third@example.com", file: files.third },
      ],
      rule: "order" as const,
    };
    configureClaudeTokenPool(configured);
    await pickPoolToken();
    const resetsAt = Date.now() + 3_600_000;
    expect(settleSetupTokenCutOff(TOKENS.shared, { class: "no_headroom", resetsAt })).toBe(true);
    expect(await poolNextOn(configured)).toEqual({
      account: "third@example.com",
      why: "passed",
      passed: { account: "shared@example.com", because: "held" },
    });
    await pickPoolToken();
    const later = resetsAt + 60_000;
    // The last free token's refusal is the account's own: no other token is left to step to.
    expect(settleSetupTokenCutOff(TOKENS.third, { class: "no_headroom", resetsAt: later })).toBe(
      false,
    );
    expect(await poolNextOn(configured)).toEqual({
      account: "shared@example.com",
      why: "every-held",
      resetsAt,
    });
  });

  it("opens no token to answer, a pasted one through the store or a token file from its path", async () => {
    const files = tokenFiles();
    const opened: string[] = [];
    const configured = {
      tokens: [{ account: "mel@example.com", file: files.mel }, { account: "shared@example.com" }],
      secret: async (account: string) => {
        opened.push(account);
        return undefined;
      },
    };
    const answer = await poolNextOn(configured);
    rmSync(files.mel);
    expect(await poolNextOn(configured)).toEqual(answer);
    expect(opened).toEqual([]);
  });

  it("reads the share left of each token, leaving out one the source cannot read", async () => {
    const configured = pool(["mel", "shared"], {
      "mel@example.com": left(80, 42.4),
      "shared@example.com": unmetered,
    });
    expect(await poolLeftOn(configured)).toEqual({ "mel@example.com": 42 });
  });
});
