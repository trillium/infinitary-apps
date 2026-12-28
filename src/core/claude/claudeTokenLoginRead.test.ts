import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ACCOUNT_A, ACCOUNT_B, policyAnswerFile } from "../../../tests/helpers/policyAnswer";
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
  receivedAt?: number,
): { probe: ClientProbe; starts: boolean[] } {
  const starts: boolean[] = [];
  const probe: ClientProbe = async ({ turn }) => {
    starts.push(turn);
    if (writes === "never" || (writes === "turn" && !turn)) return email ? { email } : {};
    writeFileSync(join(dir, POLICY_ANSWER_FILE), policyAnswerFile(ACCOUNT_A, receivedAt));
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

  it("sets aside an answer received before the token file last changed, and starts the client", async () => {
    const dir = folder();
    writeFileSync(join(dir, POLICY_ANSWER_FILE), policyAnswerFile(ACCOUNT_B));
    const { probe, starts } = client(dir, "start", undefined, 1_796_854_800_000);
    // policyAnswerFile's receivedAt is 1_796_854_791_124.
    const read = await readTokenLogin("tok", dir, {
      probe,
      wait: noWait,
      fileChangedAt: 1_796_854_791_125,
    });
    expect(read.login?.account).toBe(ACCOUNT_A.account);
    expect(starts).toEqual([false]);
  });

  it("keeps an answer received after the token file last changed", async () => {
    const dir = folder();
    writeFileSync(join(dir, POLICY_ANSWER_FILE), policyAnswerFile(ACCOUNT_A));
    const { probe, starts } = client(dir, "never");
    const read = await readTokenLogin("tok", dir, {
      probe,
      wait: noWait,
      fileChangedAt: 1_796_854_791_123,
    });
    expect(read.login?.account).toBe(ACCOUNT_A.account);
    expect(starts).toEqual([]);
  });

  it("waits for the answer while the client is still running, not after it closed", async () => {
    const dir = folder();
    let polls = 0;
    let running = false;
    const read = await readTokenLogin("tok", dir, {
      wait: async () => {
        polls += 1;
        // The client writes its answer a moment after it started, and only while it runs.
        if (polls === 3 && running) {
          writeFileSync(join(dir, POLICY_ANSWER_FILE), policyAnswerFile(ACCOUNT_A));
        }
      },
      probe: async ({ hold }) => {
        running = true;
        await hold();
        running = false;
        return {};
      },
    });
    expect(read.login?.account).toBe(ACCOUNT_A.account);
    expect(read.turn).toBe(false);
  });

  it("starts nothing when told the token was already checked and the folder has no answer", async () => {
    const dir = folder();
    const { probe, starts } = client(dir, "start");
    const read = await readTokenLogin("tok", dir, { probe, wait: noWait, start: false });
    expect(read.login).toBeUndefined();
    expect(starts).toEqual([]);
  });

  it("counts the check only once Claude answered", async () => {
    const dir = folder();
    const never = await readTokenLogin("tok", dir, { probe: async () => undefined, wait: noWait });
    expect(never.ran).toBe(false);
    // The client started and answered its account read locally, but the short turn got no answer.
    const offline = await readTokenLogin("tok", dir, { probe: async () => ({}), wait: noWait });
    expect(offline.ran).toBe(false);
    const answered = await readTokenLogin("tok", dir, {
      probe: async ({ turn }) => (turn ? { answered: true } : {}),
      wait: noWait,
    });
    expect(answered.ran).toBe(true);
  });
});
