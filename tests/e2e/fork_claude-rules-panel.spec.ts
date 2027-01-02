import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { scratchDir } from "../helpers/scratchDirs";
import { seedAccountRegistry, seedAccountRoot } from "./accountFixtures";
import { panelBody } from "./frames";
import { type LaunchedApp, launchApp } from "./launch";
import { seedPersonalWorkspace } from "./personalFixtures";
import { regionShot } from "./pictures";

/**
 * PERS-74, part read-account-rules, against the built app: a panel that
 * declares `claude.rules` is drawn the two kinds of rule the captain names
 * and redraws when one changes, and a panel that does not declare it is
 * refused. The accounts are stand-ins labelled with emails, as a real Claude
 * account's is; no sign-in, allowance or money is used.
 *
 * @journey-area src/core/routing/
 * @journey-area src/core/personal/
 */

const CLAUDE = "anthropic-claude";
const M = "acct_claude_m";
const TWO = "acct_claude_two";

let launched: LaunchedApp;

test.beforeAll(async () => {
  const userDataDir = scratchDir("infinitary-e2e-claude-rules-");
  seedAccountRoot(userDataDir);
  seedAccountRegistry(userDataDir, [
    {
      id: M,
      providerId: CLAUDE,
      kind: "subscription_oauth",
      label: "claude-m@example.com",
      enabled: true,
      createdAt: 1,
    },
    {
      id: TWO,
      providerId: CLAUDE,
      kind: "subscription_oauth",
      label: "claude-two@example.com",
      enabled: true,
      createdAt: 2,
    },
  ]);
  seedPersonalWorkspace(userDataDir, join(process.cwd(), "tests", "fixtures", "fork_claude-rules"));
  launched = await launchApp({ userDataDir });
  await expect
    .poll(
      () =>
        launched.page.evaluate(() =>
          window.infinitary.plugins.personal
            .list()
            .then((snapshot) =>
              snapshot.extensions.map((extension) => [
                extension.id,
                extension.error?.message ?? "compiled",
              ]),
            ),
        ),
      { timeout: 60_000 },
    )
    .toEqual([
      ["rules-a", "compiled"],
      ["rules-b", "compiled"],
    ]);
});

test.afterAll(async () => {
  await launched.close();
});

test("a panel that declares the read sees both rule kinds and a change to one; one that does not is refused", async () => {
  const { page } = launched;
  const a = panelBody(page, "rules-a");
  const b = panelBody(page, "rules-b");
  await expect(page.locator('[data-side-panel="rules-a"]')).toBeVisible({ timeout: 30_000 });

  // Before any rule: both accounts By the rules, none kept.
  await expect(a.locator('[data-rule-account="Account 1"]')).toHaveText(
    "Account 1: use rules; runs only -; never -",
  );

  await page.evaluate(
    async ([m, two]) => {
      await window.infinitary.accounts.setUseWhen(m as string, { use: "say", when: [] });
      await window.infinitary.accounts.setAccountModels({
        account: two as string,
        models: ["fable"],
      });
    },
    [M, TWO],
  );
  await expect(a.locator('[data-rule-account="Account 1"]')).toHaveText(/use say/);
  await expect(a.locator('[data-rule-account="Account 2"]')).toHaveText(
    /runs only claude-fable-\*/,
  );
  const panel = page.locator('[data-side-panel="rules-a"]');
  const shots = process.env.INFINITARY_EVIDENCE_DIR;
  if (shots) await regionShot(panel, join(shots, "rules-a-before.png"));

  // A change while the panel stays open redraws it; the switch takes model rules away.
  await page.evaluate(async (m) => {
    await window.infinitary.accounts.setUseWhen(m as string, {
      use: "rules",
      when: [{ k: "keep", pct: 30 }],
    });
  }, M);
  await expect(a.locator('[data-rule-account="Account 1"]')).toHaveText(/use rules keep/);
  if (shots) await regionShot(panel, join(shots, "rules-a-after.png"));
  await page.evaluate(() => window.infinitary.accounts.setModelRulesOn(false));
  await expect(a.locator('[data-rule-account="Account 2"]')).toHaveText(/runs only -/);

  // The panel that declared no claude.rules is refused.
  await expect(b.locator("[data-rules-b]")).toContainText("refused");
  await expect(b.locator("[data-rules-b]")).toContainText("claude.rules");
});
