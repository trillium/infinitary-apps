import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, chromium, expect, type Page, test } from "@playwright/test";
import { appPathsFor } from "../../src/core/paths";
import { SECRET_FILE_STAYS_WORDS } from "../../src/shared/fork_secretFileStays";
import { SECRET_ASK_CARD_WORDS, secretKeepFields } from "../../src/shared/secrets";
import { chromiumLaunchOptions } from "../helpers/browserChromiumTemp";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { talonWordsHome } from "./fork_talonHome";
import { panelBody } from "./frames";
import { type LaunchedApp, launchApp } from "./launch";
import { pairTab } from "./pairedBrowser";
import { regionShot } from "./pictures";
import { launchSecrets, type SecretsJourneyGlobal } from "./secretsHarness";
import { shownCard } from "./stack";

/**
 * The fork's requests a paired browser answers itself (docs/browser-door.md,
 * "What stays with the app"), from FORK-2035's goal: Save template on an ask
 * card saves the template there, and a panel's Cursorless words read gets an
 * answer, where each was refused with words naming its channel. A real
 * Chromium pairs with the built app over the browser door, as the captain's
 * browser does.
 */

/** Runs `body` in a Chromium tab paired with the app `launch` starts, and closes both. */
async function inPairedTab<Launched extends LaunchedApp>(
  launch: (env: Record<string, string>) => Promise<Launched>,
  body: (tab: Page, launched: Launched) => Promise<void>,
): Promise<void> {
  const launched = await launch({ INFINITARY_BROWSER_DOOR_PORT: String(await claimedPort()) });
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch(chromiumLaunchOptions({}));
    const tab = await browser.newPage();
    await pairTab(launched.app, launched.page, tab);
    await body(tab, launched);
  } finally {
    await browser?.close();
    await launched.close();
  }
}

const STRIPE = { name: "Stripe key", place: "Test", scope: "Read charges" };
const APPLE = { name: "App Store key", scope: "App Manager", file: "AuthKey_*.p8" };

test("Save template on an ask card in a paired browser downloads the template, and an ended ask says so", async () => {
  await inPairedTab(
    (env) => launchSecrets({ env }),
    async (tab, { app }) => {
      const downloads: string[] = [];
      tab.on("download", (download) => downloads.push(download.suggestedFilename()));
      await app.evaluate(
        (_electron, secrets) =>
          (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(({ services }) =>
            services.secrets.askToKeep(null, {
              id: "store-keys",
              reason: "Take a test payment and upload the build",
              secrets,
            }),
          ),
        [STRIPE, APPLE],
      );
      const title = SECRET_ASK_CARD_WORDS.title([STRIPE.name, APPLE.name], false);
      const card = shownCard(tab, title);
      await expect(card).toBeVisible();

      const saving = tab.waitForEvent("download", { timeout: 15_000 }).catch(() => null);
      await card.getByRole("button", { name: SECRET_ASK_CARD_WORDS.dropTemplate }).click();
      const strip = card.locator("[data-secret-ask-drop]");
      // The strip's last line says how the save ended, in place of its standing note.
      await expect(strip.getByText(SECRET_FILE_STAYS_WORDS.note)).toHaveCount(0);
      const evidence = process.env.INFINITARY_TASK_EVIDENCE_DIR;
      if (evidence && test.info().repeatEachIndex === 0)
        await regionShot(card, join(evidence, "browser-save-template.png"));
      await expect(strip).toContainText(
        SECRET_ASK_CARD_WORDS.dropTemplateSaved("secrets-template.env"),
      );
      const saved = await saving;
      expect(saved?.suggestedFilename()).toBe("secrets-template.env");
      const template = readFileSync((await saved?.path()) ?? "", "utf8");
      expect(template).toContain("STRIPE_KEY=\n");
      for (const said of [STRIPE.place, STRIPE.scope, APPLE.name, APPLE.scope, APPLE.file])
        expect(template).toContain(said);

      const pass = (await tab.evaluate(() => window.infinitary.cards.list()))
        .map((each) => secretKeepFields(each)?.pass)
        .find(Boolean);
      if (!pass) throw new Error("The ask's card carries no pass in the paired browser.");
      await card.getByRole("button", { name: SECRET_ASK_CARD_WORDS.dontSave }).click();
      await expect(card).toHaveCount(0);
      const refused = await tab.evaluate(
        (spent) =>
          window.infinitary.secrets.saveTemplate(spent).then(
            () => "saved",
            (error: Error) => error.message,
          ),
        pass,
      );
      expect(refused).toBe(SECRET_ASK_CARD_WORDS.gone);
      expect(downloads).toEqual(["secrets-template.env"]);
    },
  );
});

const WORDS_PANEL = "talon-words";
/** What the panel below draws for its computer's own Talon words, and for a file that computer cannot read. */
const OWN_WORDS_LINE = "own words";
const UNREADABLE_LINE = "default words, unreadable";
/** Draws the read's answer as it arrives, as a panel that keeps Cursorless's own words would branch on it. */
const WORDS_PANEL_CODE = `import type { PanelCursorlessCheatsheet, PanelProps } from "@infinitary/contracts";
import { useEffect, useState } from "react";

export default function Panel({ reads }: PanelProps) {
  const [read, setRead] = useState<PanelCursorlessCheatsheet | null>(null);
  useEffect(() => reads.subscribe("cursorless.cheatsheet", setRead), [reads]);
  if (!read) return <p data-words>Reading</p>;
  return <p data-words>{read.words === "own" ? "${OWN_WORDS_LINE}" : \`default words, \${read.reason}\`}</p>;
}
`;

test("a panel's Cursorless words read in a paired browser says that computer's file cannot be read", async () => {
  const userDataDir = scratchDir("infinitary-browser-words-");
  const workspace = appPathsFor(userDataDir).personalWorkspaceDir;
  mkdirSync(join(workspace, WORDS_PANEL), { recursive: true });
  writeFileSync(
    join(workspace, WORDS_PANEL, "manifest.json"),
    JSON.stringify({
      title: "Talon words",
      placement: { x: "right", y: "top" },
      size: "content",
      presence: { always: true },
      reads: ["cursorless.cheatsheet"],
    }),
  );
  writeFileSync(join(workspace, WORDS_PANEL, "panel.tsx"), WORDS_PANEL_CODE);
  await inPairedTab(
    (env) =>
      launchApp({
        userDataDir,
        withMockProvider: true,
        env,
        prepareHome: talonWordsHome,
      }),
    async (tab, { page }) => {
      const words = (window: Page) => panelBody(window, WORDS_PANEL).locator("[data-words]");
      // The first mate's own window reads its own computer's file, whose words never reach the browser.
      await expect(words(page)).toHaveText(OWN_WORDS_LINE, { timeout: 60_000 });
      await expect(words(tab)).toHaveText(UNREADABLE_LINE, { timeout: 30_000 });
    },
  );
});
