import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CLAUDE_PROVIDER_ID } from "@shared/providers";
import { expect, it } from "vitest";
import { ACCOUNT_A, policyAnswerFile } from "../../../tests/helpers/policyAnswer";
import { scratchDir } from "../../../tests/helpers/scratchDirs";
import { POLICY_ANSWER_FILE } from "../claude/tokenLogin";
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
  // The startup allowance read runs on after start, and writes its answer
  // into the data folder; the test ends only once that answer is pushed.
  let allowanceRead!: () => void;
  const allowancePushed = new Promise<void>((resolve) => {
    allowanceRead = resolve;
  });
  const accounts = await startComputerAccounts({
    dataDir: join(root, "data"),
    clock: false,
    onAllowance: () => allowanceRead(),
    tokenDir: tokens,
    claude: { configDir: () => terminal },
    tokenLoginProbe: async ({ configDir }) => {
      // The client's own policy answer, written in the folder it was started in.
      writeFileSync(join(configDir, POLICY_ANSWER_FILE), policyAnswerFile(ACCOUNT_A, Date.now()));
      return {};
    },
  });
  try {
    const [row] = accounts.vault.list(CLAUDE_PROVIDER_ID);
    expect(row?.enabled).toBe(false);
    expect(row?.label).toBe("work-a");
    expect(accounts.vault.setupTokens.fileState("work-a.token")?.login?.account).toBe(
      ACCOUNT_A.account,
    );
  } finally {
    await allowancePushed;
    accounts.close();
  }
});
