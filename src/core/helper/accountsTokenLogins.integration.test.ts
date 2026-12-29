import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { afterEach, expect, it, vi } from "vitest";
import { ACCOUNT_A, policyAnswerFile } from "../../../tests/helpers/policyAnswer";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import type { ClientProbe } from "../claude/claudeTokenLoginRead";
import { setupTokenAccountId } from "../claude/setupTokens";
import { POLICY_ANSWER_FILE } from "../claude/tokenLogin";
import { catalogRefreshesSettled } from "../pi/modelRuntime";
import { type ComputerAccounts, startComputerAccounts } from "./accounts";

/** A computer that runs work, over a scratch token folder; each start is one run of its accounts. */
function tokenComputer() {
  const root = scratchDir("infinitary-helper-token-logins-");
  const tokens = join(root, "claude-tokens");
  const terminal = join(root, ".claude");
  mkdirSync(tokens, { mode: 0o700 });
  mkdirSync(terminal, { mode: 0o700 });
  return {
    file: (name: string, token: string) =>
      writeFileSync(join(tokens, `${name}.token`), `${token}\n`, { mode: 0o600 }),
    start: (tokenLoginProbe: ClientProbe, onAllowance = () => {}) =>
      startComputerAccounts({
        dataDir: join(root, "data"),
        clock: false,
        onAllowance,
        tokenDir: tokens,
        claude: { configDir: () => terminal },
        tokenLoginProbe,
      }),
  };
}

/** The client's own policy answer, written in the folder it was started in. */
const answers: ClientProbe = async ({ configDir }) => {
  writeFileSync(join(configDir, POLICY_ANSWER_FILE), policyAnswerFile(ACCOUNT_A, Date.now()));
  return {};
};

let accounts: ComputerAccounts | undefined;
afterEach(async () => {
  accounts?.close();
  accounts = undefined;
  // A late catalog write would put the scratch folder back after its removal.
  await catalogRefreshesSettled();
});

/**
 * FORK-65's plan, "one Resume per new file per Mac": a computer that runs
 * work reads each token file's login and adds a new file's row paused, as
 * the home does (docs/helper.md, "A new feature": one builder for both).
 */
it("adds a token file's row paused and reads its login on a computer that runs work", async () => {
  const computer = tokenComputer();
  computer.file("work-a", "sk-ant-oat01-helper-test-a");
  accounts = await computer.start(answers);
  const { vault } = accounts;
  // The start does not wait for the read, so the row follows it.
  await vi.waitFor(() => expect(vault.list(CLAUDE_PROVIDER_ID)).toHaveLength(1));
  const [row] = vault.list(CLAUDE_PROVIDER_ID);
  expect(row?.enabled).toBe(false);
  expect(row?.label).toBe("work-a");
  expect(vault.setupTokens.fileState("work-a.token")?.login?.account).toBe(ACCOUNT_A.account);
});

/**
 * FORK-1611: offline, a new token file's read runs to the client's time
 * limits, and nothing else on the computer waits for it.
 */
it("starts while a new file's login is still being read, and tells the home of its row after", async () => {
  const computer = tokenComputer();
  computer.file("work-a", "sk-ant-oat01-helper-test-a");
  let giveUp!: () => void;
  const timeLimit = new Promise<undefined>((resolve) => {
    giveUp = () => resolve(undefined);
  });
  const told = vi.fn();
  accounts = await computer.start(() => timeLimit, told);
  const { vault } = accounts;
  expect(vault.list(CLAUDE_PROVIDER_ID)).toEqual([]);
  giveUp();
  await vi.waitFor(() => expect(vault.list(CLAUDE_PROVIDER_ID)).toHaveLength(1));
  await vi.waitFor(() => expect(told).toHaveBeenCalled());
});

it("starts with the login and the token of a file already read, while a new one is still being read", async () => {
  const computer = tokenComputer();
  computer.file("work-a", "sk-ant-oat01-helper-test-a");
  const earlier = await computer.start(answers);
  await vi.waitFor(() => expect(earlier.vault.list(CLAUDE_PROVIDER_ID)).toHaveLength(1));
  earlier.close();
  computer.file("work-b", "sk-ant-oat01-helper-test-b");

  accounts = await computer.start(() => new Promise(() => {}));
  const { vault } = accounts;
  expect(vault.setupTokens.fileState("work-a.token")?.login?.account).toBe(ACCOUNT_A.account);
  expect(vault.setupTokens.token(setupTokenAccountId("work-a"))).toBe("sk-ant-oat01-helper-test-a");
  expect(vault.list(CLAUDE_PROVIDER_ID).map((account) => account.label)).toEqual(["work-a"]);
});
