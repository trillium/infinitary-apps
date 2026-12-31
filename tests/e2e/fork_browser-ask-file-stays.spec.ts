import { readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { type Browser, chromium, expect, test } from "@playwright/test";
import { SECRET_FILE_STAYS_WORDS } from "../../src/shared/fork_secretFileStays";
import { SECRET_ASK_CARD_WORDS } from "../../src/shared/secrets";
import { chromiumLaunchOptions } from "../helpers/browserChromiumTemp";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { pairTab } from "./pairedBrowser";
import { regionShot } from "./pictures";
import { launchSecrets, type SecretsJourneyGlobal } from "./secretsHarness";
import { shownCard } from "./stack";

const APPLE = { name: "App Store key", file: "AuthKey_*.p8", value: "invented-app-store-key-2209" };
const STRIPE = { name: "Stripe key", value: "invented-stripe-key-2209" };

/**
 * A credentials file given to an ask card in a paired browser
 * (docs/secrets.md, "Answering with a file"), from FORK-2209's goal: the card
 * says the file stays on that device and the person deletes it, where it
 * promised Infinitary removes it. A page can send a file's bytes and remove
 * nothing, so the chosen file is read back from the disk at the end. A real
 * Chromium pairs with the built app over the browser door, as the captain's
 * browser does; the drop is a page event with a file, as no test can drag one
 * from the desktop.
 */
test("a key file chosen or dropped on an ask card in a paired browser is said to stay there", async () => {
  const launched = await launchSecrets({
    env: { INFINITARY_BROWSER_DOOR_PORT: String(await claimedPort()) },
  });
  let browser: Browser | undefined;
  try {
    browser = await chromium.launch(chromiumLaunchOptions({}));
    const tab = await browser.newPage();
    await pairTab(launched.app, launched.page, tab);
    await launched.app.evaluate(
      (_electron, secrets) =>
        (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(({ services }) =>
          services.secrets.askToKeep(null, {
            id: "store-keys",
            reason: "Take a test payment and upload the build",
            secrets,
          }),
        ),
      [{ name: APPLE.name, file: APPLE.file }, { name: STRIPE.name }],
    );
    const card = shownCard(tab, SECRET_ASK_CARD_WORDS.title([APPLE.name, STRIPE.name], false));
    const strip = card.locator("[data-secret-ask-drop]");
    await expect(strip).toContainText(SECRET_FILE_STAYS_WORDS.note);
    const evidence = process.env.INFINITARY_TASK_EVIDENCE_DIR;
    const picture = evidence && test.info().repeatEachIndex === 0;
    if (picture) await regionShot(card, join(evidence, "browser-ask-waiting.png"));

    const key = join(scratchDir("browser-key-file-"), "AuthKey_ABC123.p8");
    writeFileSync(key, `${APPLE.value}\n`);
    const picking = tab.waitForEvent("filechooser");
    await strip.getByRole("button", { name: SECRET_ASK_CARD_WORDS.dropChoose }).click();
    await (await picking).setFiles(key);
    await expect(card.locator('[data-secret-ask-filled="s1"]')).toHaveText(
      SECRET_ASK_CARD_WORDS.dropFilled(basename(key)),
    );
    await expect(strip).toContainText(SECRET_FILE_STAYS_WORDS.taken);
    if (picture) await regionShot(card, join(evidence, "browser-ask-chosen.png"));

    // Each file given clears the strip's line first, so the words below are the drop's own.
    const dropped = await tab.evaluateHandle(
      ({ name, value }) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([value], name));
        return transfer;
      },
      { name: "stripe-key.txt", value: STRIPE.value },
    );
    await strip.dispatchEvent("drop", { dataTransfer: dropped });
    await expect(card.locator('[data-secret-ask-filled="s2"]')).toHaveText(
      SECRET_ASK_CARD_WORDS.dropFilled("stripe-key.txt"),
    );
    await expect(strip).toContainText(SECRET_FILE_STAYS_WORDS.taken);
    if (picture) await regionShot(card, join(evidence, "browser-ask-dropped.png"));

    expect(readFileSync(key, "utf8")).toBe(`${APPLE.value}\n`);
  } finally {
    await browser?.close();
    await launched.close();
  }
});
