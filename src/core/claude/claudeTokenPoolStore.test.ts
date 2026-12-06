import { chmodSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { integrationKeys } from "../../../tests/helpers/integrationKeys";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import {
  configureClaudeSetupToken,
  readSetupToken,
  settleSetupTokenCutOff,
  setupTokenLogin,
} from "./claudeSetupToken";
import { adoptDefaultTokenFolder, configureClaudeTokenFolder } from "./claudeTokenFolder";
import { configureClaudeTokenPool, pickPoolToken } from "./claudeTokenPool";
import { CLAUDE_TOKEN_POOL_FILE, claudeTokenPoolStore } from "./claudeTokenPoolStore";

/**
 * SCR-120's approved plan, part pool-engine: the pool of Claude setup tokens
 * a person adds in Settings, kept in protected storage or in their own file,
 * and applied to the launch. Secrets is the real controller over disposable
 * custody; every token is a made-up string.
 */

const MEL = "sk-ant-oat01-store-mel-not-a-real-token-1111111111";
const SHARED = "sk-ant-oat01-store-shared-not-a-real-token-2222222222";

afterEach(() => {
  configureClaudeTokenPool(undefined);
  configureClaudeSetupToken(undefined);
  configureClaudeTokenFolder(undefined);
});

function setup(over: (keys: ReturnType<typeof integrationKeys>["keys"]) => object = () => ({})) {
  const secrets = integrationKeys();
  const dir = scratchDir("claude-token-pool-store-");
  const file = join(dir, CLAUDE_TOKEN_POOL_FILE);
  const keys = Object.assign(Object.create(secrets.keys), over(secrets.keys));
  const open = () => claudeTokenPoolStore({ file, keys });
  return { secrets, dir, file, open, store: open() };
}

describe("the Claude token pool a person keeps in Settings", () => {
  it("keeps a pasted token in protected storage and writes none of its text to the saved file", async () => {
    const { store, file, secrets } = setup();
    await expect(store.add({ account: "mel@example.com", value: `${MEL}\n` })).resolves.toEqual({
      saved: true,
    });
    const text = readFileSync(file, "utf8");
    expect(text).not.toContain("oat01");
    expect(statSync(file).mode & 0o777).toBe(0o600);
    // The fingerprint is eight hex digits of a digest of the value, never the value.
    const fingerprint = "9188c6c5";
    expect(store.view().tokens).toEqual([
      { account: "mel@example.com", kept: "protected", fingerprint, paused: false },
    ]);
    expect(text).toContain(fingerprint);
    expect(await secrets.entries()).toHaveLength(1);
  });

  it("runs a turn on the kept token once applied, read back through Secrets", async () => {
    const { store } = setup();
    await store.add({ account: "mel@example.com", value: MEL });
    await store.add({ account: "shared@example.com", value: SHARED });
    expect((await pickPoolToken())?.token).toBe(MEL);
    expect((await pickPoolToken())?.account).toBe("mel@example.com");
  });

  it("names a token file of the person's own by its path and reads it from there", async () => {
    const { store, dir, file } = setup();
    const own = join(dir, "own.token");
    writeFileSync(own, `${SHARED}\n`, { mode: 0o600 });
    await expect(store.add({ account: "shared@example.com", file: own })).resolves.toEqual({
      saved: true,
    });
    expect(JSON.parse(readFileSync(file, "utf8")).tokens).toEqual([
      { account: "shared@example.com", file: own },
    ]);
    expect((await pickPoolToken())?.token).toBe(SHARED);
  });

  it("refuses text that is not a setup token, a repeated account and a relative path", async () => {
    const { store } = setup();
    await expect(store.add({ account: "a", value: "hello" })).resolves.toEqual({
      saved: false,
      problem: "token",
    });
    await store.add({ account: "mel@example.com", value: MEL });
    await expect(store.add({ account: "mel@example.com", value: SHARED })).resolves.toEqual({
      saved: false,
      problem: "twice",
    });
    await expect(store.add({ account: "b", file: "own.token" })).resolves.toEqual({
      saved: false,
      problem: "file",
    });
    await expect(store.add({ account: " ", value: MEL })).resolves.toEqual({
      saved: false,
      problem: "account",
    });
  });

  it("refuses a pasted token while protected storage is unavailable", async () => {
    const { secrets, store } = setup(() => ({ shown: () => false }));
    await expect(store.add({ account: "mel@example.com", value: MEL })).resolves.toEqual({
      saved: false,
      problem: "secrets-locked",
    });
    expect(store.view().tokens).toEqual([]);
    expect(await secrets.entries()).toEqual([]);
  });

  it("refuses a pasted token and a replacement when protected storage keeps nothing, and leaves the saved file as it was", async () => {
    let keeps = true;
    const { secrets, file, store } = setup((keys) => ({
      keepHidden: (...input: Parameters<typeof keys.keepHidden>) =>
        keeps ? keys.keepHidden(...input) : Promise.resolve(undefined),
    }));
    await store.add({ account: "mel@example.com", value: MEL });
    const before = readFileSync(file, "utf8");
    keeps = false;
    await expect(store.add({ account: "shared@example.com", value: SHARED })).resolves.toEqual({
      saved: false,
      problem: "secrets-locked",
    });
    await expect(store.replace({ account: "mel@example.com", value: SHARED })).resolves.toEqual({
      saved: false,
      problem: "secrets-locked",
    });
    expect(readFileSync(file, "utf8")).toBe(before);
    expect(await secrets.entries()).toHaveLength(1);
  });

  it("keeps a paused token in the file, never picks it, and picks it again once resumed", async () => {
    const { store, file } = setup();
    await store.add({ account: "mel@example.com", value: MEL });
    await store.add({ account: "shared@example.com", value: SHARED });
    store.pause("mel@example.com", true);
    expect(JSON.parse(readFileSync(file, "utf8")).tokens[0]).toMatchObject({ paused: true });
    expect(store.view().tokens.map((token) => token.paused)).toEqual([true, false]);
    expect((await pickPoolToken())?.token).toBe(SHARED);
    store.pause("mel@example.com", false);
    expect(JSON.parse(readFileSync(file, "utf8")).tokens[0]).not.toHaveProperty("paused");
    expect((await pickPoolToken())?.token).toBe(MEL);
  });

  // The account's login stamp decides whether a held account is let go: a pool edit that
  // changes which tokens can serve must read as a new login, a rotation must not.
  it("reads an added, replaced or unpaused token as a new login, and a step to another token as the same", async () => {
    const { store } = setup();
    const login = () => setupTokenLogin(MEL);
    await store.add({ account: "mel@example.com", value: MEL });
    const one = login();
    await store.add({ account: "shared@example.com", value: SHARED });
    const two = login();
    expect(two).not.toBe(one);

    await pickPoolToken();
    expect(
      settleSetupTokenCutOff(MEL, { class: "no_headroom", resetsAt: Date.now() + 60_000 }),
    ).toBe(true);
    expect(login()).toBe(two);

    store.pause("shared@example.com", true);
    const paused = login();
    expect(paused).not.toBe(two);
    store.pause("shared@example.com", false);
    expect(login()).toBe(two);

    await store.remove("shared@example.com");
    expect(login()).toBe(one);
    await store.remove("mel@example.com");
    await store.add({ account: "mel@example.com", value: MEL });
    expect(login()).not.toBe(one);
  });

  it("forgets the kept token when its account is removed", async () => {
    const { store, secrets } = setup();
    await store.add({ account: "mel@example.com", value: MEL });
    await store.remove("mel@example.com");
    expect(store.view().tokens).toEqual([]);
    expect(await secrets.entries()).toEqual([]);
    expect(await pickPoolToken()).toBeUndefined();
  });

  it("saves the rule and reserve, defaulting to the order rule with 10 percent, and refuses a reserve outside 0 to 50", () => {
    const { store } = setup();
    expect(store.view()).toMatchObject({ rule: "order", reservePercent: 10, source: "none" });
    const base = { source: "none", allowPlainHttp: false } as const;
    expect(store.save({ ...base, rule: "most-left", reservePercent: 15 })).toEqual({ saved: true });
    expect(store.view()).toMatchObject({ rule: "most-left", reservePercent: 15 });
    expect(store.save({ ...base, rule: "order", reservePercent: 51 })).toEqual({
      saved: false,
      problem: "reserve",
    });
    expect(store.save({ ...base, rule: "order", reservePercent: -5 })).toMatchObject({
      saved: false,
    });
    expect(store.view().reservePercent).toBe(15);
  });

  it("refuses an allowance source it cannot use, keeping the saved one", () => {
    const { store } = setup();
    expect(
      store.save({
        rule: "most-left",
        reservePercent: 10,
        source: "url",
        allowance: "http://example.com/quota.json",
        allowPlainHttp: false,
      }),
    ).toEqual({ saved: false, problem: "allowance" });
    expect(store.view().source).toBe("none");
  });

  it("keeps a token held until its reset in the saved file, and holds it again after a restart", async () => {
    const { store, dir, file } = setup();
    const own = { mel: join(dir, "mel.token"), shared: join(dir, "shared.token") };
    writeFileSync(own.mel, MEL, { mode: 0o600 });
    writeFileSync(own.shared, SHARED, { mode: 0o600 });
    await store.add({ account: "mel@example.com", file: own.mel });
    await store.add({ account: "shared@example.com", file: own.shared });
    const resetsAt = Date.now() + 3_600_000;
    await pickPoolToken();
    expect(settleSetupTokenCutOff(MEL, { class: "no_headroom", resetsAt })).toBe(true);
    expect(JSON.parse(readFileSync(file, "utf8")).holds).toEqual({ "mel@example.com": resetsAt });
    expect(store.view().tokens[0]).toMatchObject({
      account: "mel@example.com",
      heldUntil: resetsAt,
    });
    configureClaudeTokenPool(undefined);
    claudeTokenPoolStore({ file, keys: integrationKeys().keys }).apply();
    expect((await pickPoolToken())?.token).toBe(SHARED);
  });

  it("yields to a run's settings file that already named where tokens come from", async () => {
    const { store, dir, file } = setup();
    await store.add({ account: "mel@example.com", value: MEL });
    configureClaudeTokenPool(undefined);
    const runFile = join(dir, "run.token");
    writeFileSync(runFile, SHARED, { mode: 0o600 });
    configureClaudeTokenPool({ tokens: [{ account: "run@example.com", file: runFile }] });
    claudeTokenPoolStore({ file, keys: integrationKeys().keys }).apply();
    expect((await pickPoolToken())?.account).toBe("run@example.com");
  });

  it("yields to a token folder a run's settings file named", async () => {
    const { store, dir, file } = setup();
    const own = join(dir, "mel.token");
    writeFileSync(own, MEL, { mode: 0o600 });
    await store.add({ account: "mel@example.com", file: own });
    const folder = join(dir, "run-tokens");
    mkdirSync(folder, { mode: 0o700 });
    chmodSync(folder, 0o700);
    writeFileSync(join(folder, "run@example.com.token"), SHARED, { mode: 0o600 });
    configureClaudeTokenPool(undefined);
    configureClaudeTokenFolder(folder);
    claudeTokenPoolStore({ file, keys: integrationKeys().keys }).apply();
    expect(await readSetupToken()).toBe(SHARED);
  });

  it("applies over the default token folder every Mac has", async () => {
    const { store, dir, file } = setup();
    const own = join(dir, "mel.token");
    writeFileSync(own, MEL, { mode: 0o600 });
    await store.add({ account: "mel@example.com", file: own });
    configureClaudeTokenPool(undefined);
    adoptDefaultTokenFolder(dir);
    claudeTokenPoolStore({ file, keys: integrationKeys().keys }).apply();
    expect(await readSetupToken()).toBe(MEL);
  });

  // A save or an add configures the pool again; a refusal that follows must still find the
  // token a turn ran on and hold only that one, never the whole Claude account.
  it("holds only the refused token when a refusal comes right after an add or a save", async () => {
    const { store, dir, file } = setup();
    const own = { mel: join(dir, "mel.token"), shared: join(dir, "shared.token") };
    writeFileSync(own.mel, MEL, { mode: 0o600 });
    writeFileSync(own.shared, SHARED, { mode: 0o600 });
    await store.add({ account: "mel@example.com", file: own.mel });
    await store.add({ account: "shared@example.com", file: own.shared });
    await pickPoolToken();
    await store.add({ account: "third@example.com", value: SHARED.replace("2222", "3333") });
    store.save({ rule: "order", reservePercent: 10, source: "none", allowPlainHttp: false });
    const resetsAt = Date.now() + 3_600_000;
    expect(settleSetupTokenCutOff(MEL, { class: "no_headroom", resetsAt })).toBe(true);
    expect(JSON.parse(readFileSync(file, "utf8")).holds).toEqual({ "mel@example.com": resetsAt });
  });
  // SCR-120, part pool-settings-ui: the box's order arrows and drag, Rename, Replace token and
  // the line that names the next turn's token.
  it("moves a token to a place in the order and picks by the new order", async () => {
    const { store, file } = setup();
    await store.add({ account: "mel@example.com", value: MEL });
    await store.add({ account: "shared@example.com", value: SHARED });
    store.move("shared@example.com", 0);
    expect(
      JSON.parse(readFileSync(file, "utf8")).tokens.map((t: { account: string }) => t.account),
    ).toEqual(["shared@example.com", "mel@example.com"]);
    expect((await pickPoolToken())?.token).toBe(SHARED);
    store.move("shared@example.com", 99);
    expect(store.view().tokens.map((token) => token.account)).toEqual([
      "mel@example.com",
      "shared@example.com",
    ]);
    store.move("nobody@example.com", 0);
    expect(store.view().tokens).toHaveLength(2);
  });

  it("lifts a token's hold when its value is replaced, and keeps its place and paused state", async () => {
    const { store, file } = setup();
    await store.add({ account: "mel@example.com", value: MEL });
    await store.add({ account: "shared@example.com", value: SHARED });
    await pickPoolToken();
    const resetsAt = Date.now() + 3_600_000;
    expect(settleSetupTokenCutOff(MEL, { class: "no_headroom", resetsAt })).toBe(true);
    store.pause("shared@example.com", true);
    expect(store.view().tokens[0]?.heldUntil).toBe(resetsAt);
    const fresh = MEL.replace("1111", "4444");
    await expect(store.replace({ account: "mel@example.com", value: fresh })).resolves.toEqual({
      saved: true,
    });
    expect(JSON.parse(readFileSync(file, "utf8")).holds).toEqual({});
    expect(store.view().tokens[0]?.heldUntil).toBeUndefined();
    expect((await pickPoolToken())?.token).toBe(fresh);
    await store.replace({ account: "shared@example.com", value: SHARED.replace("2222", "5555") });
    expect(store.view().tokens.map((token) => [token.account, token.paused])).toEqual([
      ["mel@example.com", false],
      ["shared@example.com", true],
    ]);
  });

  it("renames a token, keeping its place, pause and hold, and refuses a name taken or empty", async () => {
    const { store, dir, file } = setup();
    const own = { mel: join(dir, "mel.token"), shared: join(dir, "shared.token") };
    writeFileSync(own.mel, MEL, { mode: 0o600 });
    writeFileSync(own.shared, SHARED, { mode: 0o600 });
    await store.add({ account: "mel@example.com", file: own.mel });
    await store.add({ account: "shared@example.com", file: own.shared });
    store.pause("shared@example.com", true);
    const resetsAt = Date.now() + 3_600_000;
    await pickPoolToken();
    settleSetupTokenCutOff(MEL, { class: "no_headroom", resetsAt });
    expect(store.rename("mel@example.com", "Work")).toEqual({ saved: true });
    expect(JSON.parse(readFileSync(file, "utf8")).holds).toEqual({ Work: resetsAt });
    expect(store.view().tokens.map((t) => [t.account, t.paused])).toEqual([
      ["Work", false],
      ["shared@example.com", true],
    ]);
    expect(store.rename("Work", "shared@example.com")).toEqual({ saved: false, problem: "twice" });
    expect(store.rename("Work", "  ")).toEqual({ saved: false, problem: "account" });
    expect(store.rename("gone", "x")).toEqual({ saved: false, problem: "missing" });
  });

  it("replaces a token's value under its name, forgetting the old one and keeping its place", async () => {
    const { store, file, secrets } = setup();
    await store.add({ account: "mel@example.com", value: MEL });
    await store.add({ account: "shared@example.com", value: SHARED });
    const before = store.view().tokens[0]?.fingerprint;
    const fresh = MEL.replace("1111", "9999");
    await expect(store.replace({ account: "mel@example.com", value: fresh })).resolves.toEqual({
      saved: true,
    });
    expect(store.view().tokens.map((t) => t.account)).toEqual([
      "mel@example.com",
      "shared@example.com",
    ]);
    expect(store.view().tokens[0]?.fingerprint).not.toBe(before);
    expect(readFileSync(file, "utf8")).not.toContain("oat01");
    expect(await secrets.entries()).toHaveLength(2);
    expect((await pickPoolToken())?.token).toBe(fresh);
    await expect(store.replace({ account: "mel@example.com", value: "hello" })).resolves.toEqual({
      saved: false,
      problem: "token",
    });
    await expect(store.replace({ account: "gone", value: fresh })).resolves.toEqual({
      saved: false,
      problem: "missing",
    });
  });

  it("describes the next token and why", async () => {
    const { store } = setup();
    await store.add({ account: "mel@example.com", value: MEL });
    await store.add({ account: "shared@example.com", value: SHARED });
    store.pause("mel@example.com", true);
    expect(await store.describe()).toMatchObject({
      overridden: false,
      left: {},
      next: { account: "shared@example.com", why: "first" },
    });
  });

  it("tells a pool with every token paused from one whose open tokens cannot be read", async () => {
    const { store, dir } = setup();
    await store.add({ account: "mel@example.com", value: MEL });
    store.pause("mel@example.com", true);
    expect(await store.describe()).toMatchObject({ blocked: "paused" });
    store.pause("mel@example.com", false);
    await store.remove("mel@example.com");
    await store.add({ account: "file@example.com", file: join(dir, "gone.token") });
    // A turn that finds the token's file gone passes it over, which is what the box reads.
    expect(await pickPoolToken()).toBeUndefined();
    expect(await store.describe()).toMatchObject({ blocked: "unreadable" });
  });

  it("reads the allowance source once for each source it is saved with, not once for each view or change", async () => {
    const { store, dir } = setup();
    await store.add({ account: "mel@example.com", value: MEL });
    const place = (name: string) => join(dir, name);
    const write = (name: string, utilization: number) =>
      writeFileSync(
        place(name),
        JSON.stringify({ five_hour: { utilization, resets_at: "2099-01-01T00:00:00Z" } }),
      );
    write("mel@example.com.json", 30);
    store.save({
      rule: "order",
      reservePercent: 10,
      source: "file",
      allowance: place("{account}.json"),
      allowPlainHttp: false,
    });
    expect((await store.describe()).left).toEqual({ "mel@example.com": 70 });
    write("mel@example.com.json", 90);
    store.pause("mel@example.com", false);
    store.save({
      rule: "most-left",
      reservePercent: 20,
      source: "file",
      allowance: place("{account}.json"),
      allowPlainHttp: false,
    });
    expect((await store.describe()).left).toEqual({ "mel@example.com": 70 });
    write("other.json", 50);
    writeFileSync(
      place("other-mel@example.com.json"),
      JSON.stringify({ five_hour: { utilization: 90, resets_at: "2099-01-01T00:00:00Z" } }),
    );
    store.save({
      rule: "most-left",
      reservePercent: 20,
      source: "file",
      allowance: place("other-{account}.json"),
      allowPlainHttp: false,
    });
    expect((await store.describe()).left).toEqual({ "mel@example.com": 10 });
  });

  it("keeps the saved allowance source when a new one is refused", async () => {
    const { store, dir } = setup();
    await store.add({ account: "mel@example.com", value: MEL });
    const place = join(dir, "{account}.json");
    writeFileSync(
      join(dir, "mel@example.com.json"),
      JSON.stringify({ five_hour: { utilization: 30, resets_at: "2099-01-01T00:00:00Z" } }),
    );
    const base = { rule: "order" as const, reservePercent: 10, allowPlainHttp: false };
    store.save({ ...base, source: "file", allowance: place });
    expect((await store.describe()).left).toEqual({ "mel@example.com": 70 });
    writeFileSync(
      join(dir, "mel@example.com.json"),
      JSON.stringify({ five_hour: { utilization: 90, resets_at: "2099-01-01T00:00:00Z" } }),
    );
    expect(store.save({ ...base, source: "file", allowance: join(dir, "no-slot.json") })).toEqual({
      saved: false,
      problem: "allowance",
    });
    store.pause("mel@example.com", false);
    // The refused address did not replace the cached source, so its reading is still the first.
    expect((await store.describe()).left).toEqual({ "mel@example.com": 70 });
  });

  it("says when a run's settings file, not the saved pool, names the tokens", async () => {
    const { store, dir, file } = setup();
    await store.add({ account: "mel@example.com", value: MEL });
    configureClaudeTokenPool(undefined);
    const runFile = join(dir, "run.token");
    writeFileSync(runFile, SHARED, { mode: 0o600 });
    configureClaudeTokenPool({ tokens: [{ account: "run@example.com", file: runFile }] });
    const second = claudeTokenPoolStore({ file, keys: integrationKeys().keys });
    second.apply();
    const described = await second.describe();
    expect(described.overridden).toBe(true);
    expect(described.next).toBeUndefined();
  });
});
