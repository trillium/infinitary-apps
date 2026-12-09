import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACCOUNT_A, policyAnswerFile } from "../../../tests/helpers/policyAnswer";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { type ClientProbe, readTokenLogin } from "./claudeTokenLoginRead";
import { POLICY_ANSWER_FILE } from "./tokenLogin";

/**
 * The plan's order (FORK-65): the answer already kept, else one client start
 * with no prompt, else one short turn. The client is a stand-in that writes
 * the answer the way the real one does after a start or a turn.
 */
const noWait = () => Promise.resolve();

function folder(): string {
  const dir = scratchDir("token-login-read-");
  mkdirSync(dir, { recursive: true });
  return dir;
}

function client(
  dir: string,
  writes: "start" | "turn" | "never",
  email?: string,
): { probe: ClientProbe; starts: boolean[] } {
  const starts: boolean[] = [];
  const probe: ClientProbe = async ({ turn }) => {
    starts.push(turn);
    if (writes === "never" || (writes === "turn" && !turn)) return email ? { email } : {};
    writeFileSync(join(dir, POLICY_ANSWER_FILE), policyAnswerFile(ACCOUNT_A));
    return email ? { email } : {};
  };
  return { probe, starts };
}

describe("reading a token's login through the client", () => {
  it("starts nothing when the folder already keeps the answer", async () => {
    const dir = folder();
    writeFileSync(join(dir, POLICY_ANSWER_FILE), policyAnswerFile(ACCOUNT_A));
    const { probe, starts } = client(dir, "never");
    const read = await readTokenLogin("tok", dir, { probe, wait: noWait });
    expect(read.login?.account).toBe(ACCOUNT_A.account);
    expect(starts).toEqual([]);
  });

  it("starts the client once with no prompt when that writes the answer", async () => {
    const dir = folder();
    const { probe, starts } = client(dir, "start");
    const read = await readTokenLogin("tok", dir, { probe, wait: noWait });
    expect(read.login).toMatchObject({ ...ACCOUNT_A, source: "policy" });
    expect(read.turn).toBe(false);
    expect(starts).toEqual([false]);
  });

  it("takes the email the SDK's account info names", async () => {
    const dir = folder();
    const { probe } = client(dir, "never", "ada@example.com");
    const read = await readTokenLogin("tok", dir, { probe, wait: noWait });
    expect(read.login).toEqual({ email: "ada@example.com", source: "sdk" });
    expect(read.turn).toBe(false);
  });

  it("runs one short turn when the start writes no answer, and says so", async () => {
    const dir = folder();
    const { probe, starts } = client(dir, "turn");
    const read = await readTokenLogin("tok", dir, { probe, wait: noWait });
    expect(read.login).toMatchObject({ ...ACCOUNT_A, source: "turn" });
    expect(read.turn).toBe(true);
    expect(starts).toEqual([false, true]);
  });

  it("leaves the login unread when neither a start nor a turn writes an answer", async () => {
    const dir = folder();
    const { probe, starts } = client(dir, "never");
    const read = await readTokenLogin("tok", dir, { probe, wait: noWait });
    expect(read.login).toBeUndefined();
    expect(starts).toEqual([false, true]);
  });

  it("leaves it unread when the client cannot start", async () => {
    const dir = folder();
    const read = await readTokenLogin("tok", dir, {
      probe: () => Promise.reject(new Error("no client")),
      wait: noWait,
    });
    expect(read.login).toBeUndefined();
  });
});
