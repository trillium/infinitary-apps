import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { expect, it, vi } from "vitest";
import { ACCOUNT_A, policyAnswerFile } from "../../../tests/helpers/policyAnswer";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { POLICY_ANSWER_FILE } from "../claude/tokenLogin";
import { catalogRefreshesSettled } from "../pi/modelRuntime";
import { startComputerAccounts } from "./accounts";

/**
 * FORK-65's plan, "one Resume per new file per Mac": a computer that runs
 * work reads each token file's login and adds a new file's row paused, as
 * the home does (docs/helper.md, "A new feature": one builder for both).
 */
it("adds a token file's row paused and reads its login on a computer that runs work", async () => {
  const root = scratchDir("infinitary-helper-token-logins-");
  const tokens = join(root, "claude-tokens");
  const terminal = join(root, ".claude");
  mkdirSync(tokens, { mode: 0o700 });
  mkdirSync(terminal, { mode: 0o700 });
  writeFileSync(join(tokens, "work-a.token"), "sk-ant-oat01-helper-test\n", { mode: 0o600 });
  const accounts = await startComputerAccounts({
    dataDir: join(root, "data"),
    clock: false,
    onAllowance: () => {},
    tokenDir: tokens,
    claude: { configDir: () => terminal },
    tokenLoginProbe: async ({ configDir }) => {
      // The client's own policy answer, written in the folder it was started in.
      writeFileSync(join(configDir, POLICY_ANSWER_FILE), policyAnswerFile(ACCOUNT_A, Date.now()));
      return {};
    },
  });
  try {
    // The start does not wait for the read, so the row follows it.
    await vi.waitFor(() => expect(accounts.vault.list(CLAUDE_PROVIDER_ID)).toHaveLength(1));
    const [row] = accounts.vault.list(CLAUDE_PROVIDER_ID);
    expect(row?.enabled).toBe(false);
    expect(row?.label).toBe("work-a");
    expect(accounts.vault.setupTokens.fileState("work-a.token")?.login?.account).toBe(
      ACCOUNT_A.account,
    );
  } finally {
    accounts.close();
    // A late catalog write would put the scratch folder back after its removal.
    await catalogRefreshesSettled();
  }
});

/**
 * FORK-1611: offline, a new token file's read runs to the client's time
 * limits, and nothing else on the computer waits for it.
 */
it("starts while a new file's login is still being read, and tells the home of its row after", async () => {
  const root = scratchDir("infinitary-helper-token-logins-");
  const tokens = join(root, "claude-tokens");
  const terminal = join(root, ".claude");
  mkdirSync(tokens, { mode: 0o700 });
  mkdirSync(terminal, { mode: 0o700 });
  writeFileSync(join(tokens, "work-a.token"), "sk-ant-oat01-helper-test\n", { mode: 0o600 });
  let giveUp!: () => void;
  const timeLimit = new Promise<undefined>((resolve) => {
    giveUp = () => resolve(undefined);
  });
  const told: (string | undefined)[][] = [];
  const accounts = await startComputerAccounts({
    dataDir: join(root, "data"),
    clock: false,
    onAllowance: (snapshot) => told.push(snapshot.providers.map((row) => row.accountLabel)),
    tokenDir: tokens,
    claude: { configDir: () => terminal },
    tokenLoginProbe: () => timeLimit,
  });
  try {
    expect(accounts.vault.list(CLAUDE_PROVIDER_ID)).toEqual([]);
    giveUp();
    await vi.waitFor(() => expect(accounts.vault.list(CLAUDE_PROVIDER_ID)).toHaveLength(1));
    await vi.waitFor(() => expect(told).toHaveLength(1));
  } finally {
    accounts.close();
    await catalogRefreshesSettled();
  }
});
