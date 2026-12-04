import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { scratchDir } from "../helpers/scratchDirs";
import { claudeSeatRequests, launchClaudeSeat, say } from "./claudeSeat";
import type { LaunchedApp } from "./launch";
import { MOCK_CLAUDE_OAUTH_TOKEN } from "./mockClaudeClient";
import { ANSWER_PROMPT_MARKER, MOCK_ANSWER_TITLE, startMockProvider } from "./mockProvider";
import { shownCard } from "./stack";

/**
 * SCR-120's approved plan, part pool-engine: "the window and crew apply the
 * saved pool". A pool saved in the app's data folder reaches the Claude
 * client of a turn through the started app, with no run settings file; a
 * start with no saved pool passes the client no token of the app's own.
 */

const POOLED = "sk-ant-oat01-e2e-pooled-not-a-real-token-1111111111";

test("a pool saved in the app's data folder is the credential of the next Claude turn", async () => {
  const mock = await startMockProvider();
  const homeDir = scratchDir("infinitary-home-");
  let launched: LaunchedApp | undefined;
  try {
    launched = await launchClaudeSeat({ mockProvider: mock, homeDir });
    const { userDataDir } = launched;
    await launched.close();
    launched = undefined;

    const tokens = scratchDir("infinitary-pool-tokens-");
    mkdirSync(tokens, { recursive: true });
    const file = join(tokens, "work.token");
    writeFileSync(file, `${POOLED}\n`, { mode: 0o600 });
    writeFileSync(
      join(userDataDir, "claude-token-pool.json"),
      JSON.stringify({
        v: 1,
        rule: "order",
        reservePercent: 10,
        source: "none",
        allowPlainHttp: false,
        tokens: [{ account: "work@example.com", file }],
        holds: {},
      }),
      { mode: 0o600 },
    );

    launched = await launchClaudeSeat({ mockProvider: mock, userDataDir, homeDir });
    await say(launched.page, `why does the meter idle? ${ANSWER_PROMPT_MARKER}`);
    await expect(shownCard(launched.page, MOCK_ANSWER_TITLE)).toBeVisible({ timeout: 45_000 });
    expect(claudeSeatRequests(mock).length).toBeGreaterThanOrEqual(1);
    const bearers = mock
      .requestHeaders()
      .filter((entry) => entry["user-agent"]?.startsWith("claude-cli/"))
      .map((entry) => entry.authorization);
    expect(bearers.length).toBeGreaterThanOrEqual(1);
    for (const bearer of bearers) expect(bearer).toBe(`Bearer ${POOLED}`);
  } finally {
    await launched?.close();
    await mock.close();
  }
});

test("with no saved pool the Claude turn runs on the client's own credential", async () => {
  const mock = await startMockProvider();
  let launched: LaunchedApp | undefined;
  try {
    launched = await launchClaudeSeat({ mockProvider: mock });
    await say(launched.page, `why does the meter idle? ${ANSWER_PROMPT_MARKER}`);
    await expect(shownCard(launched.page, MOCK_ANSWER_TITLE)).toBeVisible({ timeout: 45_000 });
    const bearers = mock
      .requestHeaders()
      .filter((entry) => entry["user-agent"]?.startsWith("claude-cli/"))
      .map((entry) => entry.authorization);
    expect(bearers.length).toBeGreaterThanOrEqual(1);
    for (const bearer of bearers) expect(bearer).toBe(`Bearer ${MOCK_CLAUDE_OAUTH_TOKEN}`);
  } finally {
    await launched?.close();
    await mock.close();
  }
});
