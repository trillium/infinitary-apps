import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { type QuotaHttp, QuotaTransportError } from "./http";
import type { ProviderOutcome } from "./outcome";
import {
  cachedQuotaSource,
  QUOTA_SNAPSHOT_LAST_KNOWN_MS,
  QUOTA_SNAPSHOT_READ_MS,
  QUOTA_SNAPSHOT_STALE_MS,
  QUOTA_SNAPSHOT_TTL_MS,
  QUOTA_SOURCE_DOWN,
  type QuotaSource,
} from "./quotaSource";
import { fileQuotaSource, httpQuotaSource, quotaSourceFromSettings } from "./quotaSourceAdapters";

/**
 * A quota source reads a snapshot one machine keeps (docs/quota.md, "A
 * snapshot another machine keeps"). Three behaviors are the point: this
 * machine asks that one place and never the usage endpoint, an old reading
 * says how old it is, and a place that is down never stops a turn.
 */

const NOW = Date.parse("2026-12-01T12:00:00Z");
const SNAPSHOT_URL = "http://100.64.0.9:8794/fm_quota/{account}";
const MINUTE = 60_000;

const READING = {
  five_hour: { utilization: 30, resets_at: "2026-12-01T15:00:00Z" },
  seven_day: { utilization: 60, resets_at: "2026-12-04T00:00:00Z" },
};

/** A quota-axi report, the shape an `fm_quota`-style snapshot server serves for one source. */
const REPORT = {
  generatedAt: "2026-12-01T11:40:00Z",
  schemaVersion: 5,
  providers: [
    { provider: "codex", windows: [{ id: "window:720h", percentRemaining: 5 }] },
    {
      provider: "claude",
      plan: "max",
      state: { status: "fresh", stale: false, refreshedAt: "2026-12-01T11:39:00Z" },
      windows: [
        {
          id: "five_hour",
          label: "session",
          kind: "session",
          percentUsed: 30,
          percentRemaining: 70,
          resetsAt: "2026-12-01T15:00:00+00:00",
          windowSeconds: 18000,
          pace: { status: "behind" },
        },
        {
          id: "seven_day",
          label: "week",
          kind: "weekly",
          percentUsed: 60,
          resetsAt: "2026-12-04T00:00:00+00:00",
          windowSeconds: 604800,
          pace: { status: "ahead" },
        },
        {
          id: "model:fable",
          label: "Fable week",
          kind: "model",
          percentRemaining: 94,
          resetsAt: "2026-12-04T00:00:00+00:00",
          pace: { status: "unknown", reason: "stale" },
        },
      ],
    },
  ],
};

const okOutcome = (measuredAt: number, left = 40): ProviderOutcome => ({
  status: "ok",
  windows: [{ id: "seven_day", label: "Weekly", percentRemaining: left }],
  measuredAt,
});

/** A source whose answers the test scripts, and which counts how often it was asked. */
function scripted(answers: Array<ProviderOutcome | Error>): QuotaSource & { asked: string[] } {
  const asked: string[] = [];
  return {
    id: "scripted",
    asked,
    async read(account) {
      asked.push(account);
      const answer = answers.length > 1 ? answers.shift() : answers[0];
      if (answer instanceof Error) throw answer;
      return answer as ProviderOutcome;
    },
  };
}

describe("a cached snapshot", () => {
  it("answers a burst of turns from what it holds, asking the one place once and never the usage endpoint", async () => {
    const requested: string[] = [];
    const http: QuotaHttp = async (url) => {
      requested.push(url);
      return { status: 200, json: READING };
    };
    let now = NOW;
    const cached = cachedQuotaSource(
      httpQuotaSource({
        id: "fm-quota",
        url: SNAPSHOT_URL,
        allowInsecureTransport: true,
        http,
        now: () => now,
      }),
      { now: () => now },
    );

    const views = [];
    for (let turn = 0; turn < 5; turn++) {
      views.push(await cached.view("a@example.com"));
      now += 5_000;
    }
    expect(requested).toEqual(["http://100.64.0.9:8794/fm_quota/a%40example.com"]);
    expect(requested.some((url) => url.includes("anthropic.com"))).toBe(false);
    expect(views.every((view) => view.outcome.status === "ok")).toBe(true);

    await cached.view("b@example.com");
    expect(requested).toHaveLength(2);
  });

  it("asks the place again once the time to live has passed", async () => {
    let now = NOW;
    const source = scripted([okOutcome(NOW)]);
    const cached = cachedQuotaSource(source, { now: () => now });
    await cached.view("a");
    now += QUOTA_SNAPSHOT_TTL_MS - 1;
    await cached.view("a");
    expect(source.asked).toHaveLength(1);
    now += 2;
    await cached.view("a");
    await vi.waitFor(() => expect(source.asked).toHaveLength(2));
  });

  it("says how old a reading is, and calls it stale once it is old", async () => {
    const now = NOW;
    const cached = cachedQuotaSource(scripted([okOutcome(NOW - 45 * MINUTE)]), { now: () => now });
    const old = await cached.view("a");
    expect(old.ageMs).toBe(45 * MINUTE);
    expect(old.stale).toBe(true);
    expect(old.outcome.measuredAt).toBe(NOW - 45 * MINUTE);

    const fresh = await cachedQuotaSource(scripted([okOutcome(NOW - 5 * MINUTE)]), {
      now: () => now,
    }).view("a");
    expect(fresh).toMatchObject({ ageMs: 5 * MINUTE, stale: false });
    expect(QUOTA_SNAPSHOT_STALE_MS).toBeGreaterThan(5 * MINUTE);
  });

  it("keeps the last reading, with its growing age, when the place goes down", async () => {
    let now = NOW;
    const source = scripted([okOutcome(NOW), new QuotaTransportError("network")]);
    const cached = cachedQuotaSource(source, { now: () => now });
    expect((await cached.view("a")).stale).toBe(false);

    now += 10 * MINUTE;
    const down = await cached.view("a");
    expect(down.outcome.status).toBe("ok");
    expect(down.stale).toBe(true);
    expect(down.ageMs).toBe(10 * MINUTE);
    await vi.waitFor(() => expect(source.asked.length).toBeGreaterThan(1));

    now += MINUTE;
    expect((await cached.view("a")).ageMs).toBe(11 * MINUTE);
  });

  it("reads unmetered, not as plenty and not as spent, once the last reading is too old to use", async () => {
    let now = NOW;
    const source = scripted([okOutcome(NOW), new QuotaTransportError("timeout")]);
    const cached = cachedQuotaSource(source, { now: () => now });
    await cached.view("a");
    now += QUOTA_SNAPSHOT_LAST_KNOWN_MS + MINUTE;
    const view = await cached.view("a");
    expect(view.outcome).toMatchObject({ status: "unavailable", reason: QUOTA_SOURCE_DOWN });
    expect(view.outcome.windows).toEqual([]);
    expect(view.ageMs).toBeUndefined();
  });

  it("reads unmetered when the place was never reachable, and never throws", async () => {
    const cached = cachedQuotaSource(scripted([new Error("connect ECONNREFUSED")]));
    const view = await cached.view("a");
    expect(view.outcome).toMatchObject({ status: "unavailable", reason: QUOTA_SOURCE_DOWN });
  });

  it("does not let an answer that is not a reading replace the one it holds", async () => {
    let now = NOW;
    const garbage: ProviderOutcome = {
      status: "unavailable",
      windows: [],
      reason: "schema_unrecognized",
    };
    const cached = cachedQuotaSource(scripted([okOutcome(NOW), garbage]), { now: () => now });
    await cached.view("a");
    now += 2 * MINUTE;
    const view = await cached.view("a");
    expect(view.outcome.status).toBe("ok");
    expect(view.stale).toBe(true);
  });

  describe("on a clock that can be held still", () => {
    beforeEach(() => vi.useFakeTimers({ now: NOW }));
    afterEach(() => vi.useRealTimers());

    it("never holds a turn for a place that does not answer", async () => {
      const silent: QuotaSource = { id: "silent", read: () => new Promise(() => undefined) };
      const cached = cachedQuotaSource(silent);
      const pending = cached.view("a");
      await vi.advanceTimersByTimeAsync(QUOTA_SNAPSHOT_READ_MS + 1);
      expect((await pending).outcome).toMatchObject({
        status: "unavailable",
        reason: QUOTA_SOURCE_DOWN,
      });
    });

    it("hands an old reading out at once while the renewal is still on its way", async () => {
      let release: (outcome: ProviderOutcome) => void = () => undefined;
      let first = true;
      const source: QuotaSource = {
        id: "slow",
        read: () => {
          if (first) {
            first = false;
            return Promise.resolve(okOutcome(Date.now(), 70));
          }
          return new Promise<ProviderOutcome>((resolve) => {
            release = resolve;
          });
        },
      };
      const cached = cachedQuotaSource(source);
      await cached.view("a");
      await vi.advanceTimersByTimeAsync(QUOTA_SNAPSHOT_TTL_MS + 1);

      const during = await cached.view("a");
      expect(during.outcome.windows[0]?.percentRemaining).toBe(70);

      release(okOutcome(Date.now(), 25));
      await vi.advanceTimersByTimeAsync(0);
      expect((await cached.view("a")).outcome.windows[0]?.percentRemaining).toBe(25);
    });
  });
});

describe("the HTTP place", () => {
  const ok =
    (json: unknown): QuotaHttp =>
    async () => ({ status: 200, json });

  it("reads the usage JSON the one machine serves, taking the time it was measured from the body", async () => {
    const source = httpQuotaSource({
      id: "fm-quota",
      url: SNAPSHOT_URL,
      allowInsecureTransport: true,
      http: ok({ ...READING, measuredAt: "2026-12-01T11:30:00Z" }),
      now: () => NOW,
    });
    const outcome = await source.read("a@example.com");
    expect(outcome.status).toBe("ok");
    expect(outcome.windows.map((window) => [window.id, window.percentRemaining])).toEqual([
      ["five_hour", 70],
      ["seven_day", 40],
    ]);
    expect(outcome.measuredAt).toBe(Date.parse("2026-12-01T11:30:00Z"));
  });

  it("dates a body that does not say when it was measured by the moment it was read", async () => {
    const source = httpQuotaSource({
      id: "fm-quota",
      url: SNAPSHOT_URL,
      allowInsecureTransport: true,
      http: ok(READING),
      now: () => NOW,
    });
    expect((await source.read("a")).measuredAt).toBe(NOW);
  });

  it("calls a body that holds no window no reading at all, never plenty left", async () => {
    const source = httpQuotaSource({
      id: "fm-quota",
      url: SNAPSHOT_URL,
      allowInsecureTransport: true,
      http: ok({ hello: "world" }),
    });
    expect(await source.read("a")).toMatchObject({
      status: "unavailable",
      windows: [],
      reason: "schema_unrecognized",
    });
  });

  it("reads the Claude entry of a quota-axi report, dated by when that entry was refreshed", async () => {
    const source = httpQuotaSource({
      id: "fm-quota",
      url: SNAPSHOT_URL,
      allowInsecureTransport: true,
      http: ok(REPORT),
      now: () => NOW,
    });
    const outcome = await source.read("a@example.com");
    expect(outcome.status).toBe("ok");
    expect(
      outcome.windows.map((window) => [
        window.id,
        window.label,
        window.percentRemaining,
        window.pace,
        window.windowSeconds,
      ]),
    ).toEqual([
      ["five_hour", "session", 70, "behind", 18_000],
      ["model:fable", "Fable week", 94, "unknown", 604_800],
      ["seven_day", "weekly", 40, "ahead", 604_800],
    ]);
    expect(outcome.windows[0]?.resetsAtMs).toBe(Date.parse("2026-12-01T15:00:00Z"));
    expect(outcome.measuredAt).toBe(Date.parse("2026-12-01T11:39:00Z"));
  });

  it("dates a report whose Claude entry says no refresh time by when the report was made", async () => {
    const claude = { ...REPORT.providers[1], state: { status: "fresh", stale: false } };
    const source = httpQuotaSource({
      id: "fm-quota",
      url: SNAPSHOT_URL,
      allowInsecureTransport: true,
      http: ok({ ...REPORT, providers: [claude] }),
      now: () => NOW,
    });
    expect((await source.read("a")).measuredAt).toBe(Date.parse("2026-12-01T11:40:00Z"));
  });

  it("calls a stale report entry that says no time no reading, since its age is unknown", async () => {
    const stale = { ...REPORT.providers[1], state: { status: "stale", stale: true } };
    const source = httpQuotaSource({
      id: "fm-quota",
      url: SNAPSHOT_URL,
      allowInsecureTransport: true,
      http: ok({ ...REPORT, providers: [stale] }),
      now: () => NOW,
    });
    expect(await source.read("a")).toMatchObject({
      status: "unavailable",
      windows: [],
      reason: "quota_source_failed",
    });

    const dated = {
      ...REPORT.providers[1],
      state: { status: "stale", stale: true, refreshedAt: "2026-12-01T09:00:00Z" },
    };
    const datedSource = httpQuotaSource({
      id: "fm-quota",
      url: SNAPSHOT_URL,
      allowInsecureTransport: true,
      http: ok({ ...REPORT, providers: [dated] }),
      now: () => NOW,
    });
    const outcome = await datedSource.read("a");
    expect(outcome.status).toBe("ok");
    expect(outcome.measuredAt).toBe(Date.parse("2026-12-01T09:00:00Z"));
  });

  it("calls a report with no Claude entry, or a Claude entry with no window, no reading", async () => {
    for (const providers of [
      [REPORT.providers[0]],
      [{ provider: "claude", windows: [] }],
      [{ provider: "claude", windows: [{ id: "five_hour", label: "session" }] }],
    ]) {
      const source = httpQuotaSource({
        id: "fm-quota",
        url: SNAPSHOT_URL,
        allowInsecureTransport: true,
        http: ok({ ...REPORT, providers }),
        now: () => NOW,
      });
      expect(await source.read("a")).toMatchObject({
        status: "unavailable",
        windows: [],
        reason: "schema_unrecognized",
      });
    }
  });

  it("rejects an error answer so the cache can keep what it holds", async () => {
    const source = httpQuotaSource({
      id: "fm-quota",
      url: SNAPSHOT_URL,
      allowInsecureTransport: true,
      http: async () => ({ status: 503 }),
    });
    await expect(source.read("a")).rejects.toThrow();
  });

  it("refuses a plain http address unless the person says it is meant", () => {
    expect(() => httpQuotaSource({ id: "x", url: SNAPSHOT_URL })).toThrow(/http/);
    expect(() =>
      httpQuotaSource({ id: "x", url: "https://quota.example.com/{account}" }),
    ).not.toThrow();
  });

  it("refuses an address with no place for the account", () => {
    expect(() =>
      httpQuotaSource({
        id: "x",
        url: "https://quota.example.com/one",
        allowInsecureTransport: true,
      }),
    ).toThrow(/\{account\}/);
  });
});

describe("the file place", () => {
  function snapshotDir(
    files: Record<string, unknown>,
    mtime = new Date(NOW - 20 * MINUTE),
  ): string {
    const dir = scratchDir("infinitary-quota-snapshots-");
    mkdirSync(dir, { recursive: true });
    for (const [name, body] of Object.entries(files)) {
      const path = join(dir, name);
      writeFileSync(path, JSON.stringify(body));
      utimesSync(path, mtime, mtime);
    }
    return dir;
  }

  it("reads the account's file, as old as the file says", async () => {
    const dir = snapshotDir({ "a@example.com.json": READING });
    const source = fileQuotaSource({
      id: "cache",
      path: join(dir, "{account}.json"),
      now: () => NOW,
    });
    const outcome = await source.read("a@example.com");
    expect(outcome.status).toBe("ok");
    expect(outcome.measuredAt).toBe(NOW - 20 * MINUTE);
  });

  it("dates a quota-axi report by its own time, not the file's", async () => {
    const dir = snapshotDir({ "a@example.com.json": REPORT });
    const source = fileQuotaSource({
      id: "cache",
      path: join(dir, "{account}.json"),
      now: () => NOW,
    });
    const outcome = await source.read("a@example.com");
    expect(outcome.status).toBe("ok");
    expect(outcome.windows).toHaveLength(3);
    expect(outcome.measuredAt).toBe(Date.parse("2026-12-01T11:39:00Z"));
  });

  it("rejects when the account has no file", async () => {
    const dir = snapshotDir({});
    const source = fileQuotaSource({ id: "cache", path: join(dir, "{account}.json") });
    await expect(source.read("nobody@example.com")).rejects.toThrow();
  });

  it("never lets an account name reach outside the folder", async () => {
    const dir = snapshotDir({ "secret.json": READING });
    const source = fileQuotaSource({ id: "cache", path: join(dir, "x", "{account}.json") });
    await expect(source.read("../secret")).rejects.toThrow();
    await expect(source.read("a/b")).rejects.toThrow();
  });
});

describe("a place named in settings", () => {
  it("builds the adapter for an address and for a file, and refuses a plain address without the say-so", () => {
    expect(quotaSourceFromSettings({ url: "https://q.example.com/{account}" }).id).toBeTruthy();
    expect(quotaSourceFromSettings({ file: "/var/quota/{account}.json" }).id).toBeTruthy();
    expect(() => quotaSourceFromSettings({ url: SNAPSHOT_URL })).toThrow(/http/);
    expect(
      quotaSourceFromSettings({ url: SNAPSHOT_URL, allowInsecureTransport: true }).id,
    ).toBeTruthy();
  });
});
