import { expect, type Page, test } from "@playwright/test";
import { SECRET_BRING_CARD_WORDS } from "../../src/shared/secretBring";
import { SECRET_ASK_CARD_WORDS, SECRETS_KEYRING_WORDS } from "../../src/shared/secrets";
import { scratchDir } from "../helpers/scratchDirs";
import { seedGitHubSignInKeptInSecrets } from "./fork_forgeSignInFixtures";
import { cardBody } from "./frames";
import { startGitHubStub } from "./githubStub";
import type { LaunchedApp } from "./launch";
import { windowShot } from "./pictures";
import { launchSecrets, type SecretsJourneyGlobal } from "./secretsHarness";
import { shownCard } from "./stack";
import { pressKey } from "./windowKeys";

/**
 * SCR-3361 (the fork's error log sweep, Dec 28): Unlock pressed on a Secrets
 * bring card away from the first mate's Mac started the Keychain's dialog on
 * that Mac's screen, where nobody answered it; every custody call waited
 * behind it, Secrets never finished opening, and each GitHub read, git push
 * through the app and crew change tool waited on it for two hours.
 * - Promised result: an Unlock pressed in a paired computer's window runs no
 *   prompt on the home, and the card keeps Unlock and says only the home's
 *   screen opens its store; the home's own window still unlocks. While a prompt pressed at the home stays unanswered, the GitHub
 *   sign-in the app's git route asks for answers within the 20 s that a
 *   crewmate's Secrets command already waits on an opening.
 * - Data: the home's disposable custody, locked, behind a stand-in prompt that
 *   holds every custody call until the test answers it, as the Keychain's one
 *   turn does; one bring from an invented tool; a GitHub sign-in file that
 *   names a Secrets entry and holds no token, against the GitHub stand-in.
 * - Completion signal: the prompt count, the card's notice and fresh passes,
 *   the card's next step, and how long the sign-in read takes.
 * - Platform prerequisites: Electron and the built renderer. No account,
 *   native store or network beyond loopback.
 * - Shared resources: none; each app has its own data folder and HOME.
 */

const HOME_NAME = "Studio";
const WINDOW_NAME = "Laptop";
const TASK = { id: "unlock-elsewhere-task", title: "Move the staging keys" };
const TOOL = "Automic Vault";
const TITLE = SECRET_BRING_CARD_WORDS.title(1, TOOL);
const CARD_ID = `card-secrets-bring-${TASK.id}-staging`;
const ONLY_THERE = SECRETS_KEYRING_WORDS.screenThere(HOME_NAME);

const journey = (launched: LaunchedApp) =>
  launched.app.evaluate(() => {
    const fixture = (globalThis as SecretsJourneyGlobal).secretsJourney;
    return { prompts: fixture.prompts, waiting: fixture.answerPrompt !== undefined };
  });

/** The passes the home's bring card offers now: a press it answered replaces them. */
const passes = (launched: LaunchedApp) =>
  launched.app.evaluate(
    (_electron, id) =>
      (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(
        ({ services }) =>
          services.supervisor.cards
            .shown(id)
            ?.actions.map((action) => (action.effect?.kind === "host" ? action.effect.arg : "")) ??
          [],
      ),
    CARD_ID,
  );

/**
 * The whole window, with the card's notice ringed so the picture shows what
 * changed. The ring is drawn over the window, not on the notice: the card
 * body's frame clips anything drawn outside the notice at its top and left.
 */
async function shotOfNotice(page: Page, path: string): Promise<void> {
  const box = await cardBody(page, TITLE).locator('[role="status"]').boundingBox();
  if (!box) throw new Error("The card's notice is not on screen");
  await page.evaluate((notice) => {
    const ring = document.createElement("div");
    ring.id = "fork-notice-ring";
    Object.assign(ring.style, {
      position: "fixed",
      left: `${notice.x - 6}px`,
      top: `${notice.y - 6}px`,
      width: `${notice.width + 12}px`,
      height: `${notice.height + 12}px`,
      border: "3px solid #ff3b30",
      borderRadius: "6px",
      boxSizing: "border-box",
      pointerEvents: "none",
      zIndex: "2147483647",
    });
    document.body.append(ring);
  }, box);
  await windowShot(page, path);
  await page.evaluate(() => document.getElementById("fork-notice-ring")?.remove());
}

let launched: LaunchedApp[] = [];
test.afterEach(async () => {
  for (const one of launched.reverse()) {
    await one.app
      .evaluate(() => (globalThis as SecretsJourneyGlobal).secretsJourney.answerPrompt?.(false))
      .catch(() => undefined);
    await one.close();
  }
  launched = [];
});

test("Unlock on a bring card runs the store's prompt only from the home's own window", async () => {
  test.setTimeout(240_000);
  const home = await launchSecrets({
    prompt: true,
    lockedCustody: true,
    env: { INFINITARY_DEVICE_NAME: HOME_NAME },
  });
  launched.push(home);
  await home.app.evaluate(
    (_electron, { task, tool }) =>
      (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(async ({ services }) => {
        services.tasks.create({ ...task, prompt: task.title, repoId: null });
        return services.secretBrings.commandFor(task.id).bring({
          id: "staging",
          reason: "Move the staging keys out of Automic Vault",
          from: {
            tool,
            source: { run: ["/usr/bin/env"] },
            reads: "env0",
            secrets: [{ name: "TOKEN", place: "Staging" }],
          },
        });
      }),
    { task: TASK, tool: TOOL },
  );
  const card = shownCard(home.page, TITLE);
  await expect(card).toBeVisible({ timeout: 30_000 });
  const unlockHere = card.getByRole("button", { name: SECRET_ASK_CARD_WORDS.unlock, exact: true });
  await expect(unlockHere).toBeVisible();

  await test.step("a paired computer's window presses Unlock: the home shows no prompt", async () => {
    const invite = await home.page.evaluate(() =>
      window.infinitary.devices.invite({ kind: "mac" }),
    );
    const win = await launchSecrets({ env: { INFINITARY_DEVICE_NAME: WINDOW_NAME } });
    launched.push(win);
    await win.page.evaluate((link) => {
      void window.infinitary.devices.join(link);
    }, invite.link);
    await expect(win.page.locator("[data-remote-control]")).toHaveAttribute(
      "data-remote-control",
      "in-reach",
      { timeout: 30_000 },
    );
    const there = shownCard(win.page, TITLE);
    await expect(there).toBeVisible({ timeout: 30_000 });
    const before = await passes(home);
    await pressKey(
      there.getByRole("button", { name: SECRET_ASK_CARD_WORDS.unlock, exact: true }),
      "Enter",
    );
    await expect(cardBody(win.page, TITLE).locator('[role="status"]')).toHaveText(ONLY_THERE, {
      timeout: 15_000,
    });
    expect(await passes(home)).not.toEqual(before);
    expect(await journey(home)).toEqual({ prompts: 0, waiting: false });
    await expect(
      there.getByRole("button", { name: SECRET_ASK_CARD_WORDS.unlock, exact: true }),
    ).toBeVisible();
    await shotOfNotice(win.page, test.info().outputPath("paired-window-after-unlock.png"));
  });

  await test.step("the home's own window presses Unlock: the prompt runs and the card moves on", async () => {
    await expect(cardBody(home.page, TITLE).locator('[role="status"]')).toHaveText(ONLY_THERE);
    await pressKey(unlockHere, "Enter");
    await expect.poll(() => journey(home)).toEqual({ prompts: 1, waiting: true });
    await home.app.evaluate(() =>
      (globalThis as SecretsJourneyGlobal).secretsJourney.answerPrompt?.(true),
    );
    await expect(
      card.getByRole("button", { name: SECRET_BRING_CARD_WORDS.bring, exact: true }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(unlockHere).toHaveCount(0);
    expect(await journey(home)).toEqual({ prompts: 1, waiting: false });
  });
});

test("while a prompt nobody answers holds Secrets' opening, the GitHub sign-in answers within 20 s", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("fork-unlock-elsewhere-github-");
  const github = await startGitHubStub();
  // The held store never opens to read the entry this sign-in names.
  seedGitHubSignInKeptInSecrets(userDataDir, "github-sign-in");
  try {
    const home = await launchSecrets({
      userDataDir,
      prompt: true,
      lockedCustody: true,
      env: github.env,
    });
    launched.push(home);
    // Unlock pressed in Settings on the home's own window, and nobody at its screen answers.
    // Its answer waits on the prompt, which the app's close at the end abandons.
    void home.page
      .evaluate(() => window.infinitary.secrets.action({ kind: "unlock" }))
      .catch(() => undefined);
    await expect.poll(() => journey(home)).toEqual({ prompts: 1, waiting: true });
    const read = await home.app.evaluate(
      (_electron, task) =>
        (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(async ({ services }) => {
          services.tasks.create({ ...task, prompt: task.title, repoId: null });
          // A crewmate's Secrets command reads storage, which lets the locked store go and opens
          // it again; that opening's custody calls wait behind the prompt.
          const storage = services.secrets.commandFor({ task: task.id }).storage?.();
          const fixture = (globalThis as SecretsJourneyGlobal).secretsJourney;
          while (fixture.held === 0) await new Promise((resolve) => setTimeout(resolve, 50));
          const started = Date.now();
          const signIn = await Promise.race([
            services.forges.gitSignIn("github.com").then((answer) => answer ?? "none"),
            new Promise<"pending">((resolve) => setTimeout(() => resolve("pending"), 60_000)),
          ]);
          return {
            signIn,
            seconds: Math.round((Date.now() - started) / 1000),
            storage: (await storage)?.state,
          };
        }),
      TASK,
    );
    expect(read.signIn).toBe("none");
    // 20 s from the opening's start, with room for a loaded runner; the hang it replaces never ends.
    expect(read.seconds).toBeLessThanOrEqual(30);
    expect(read.storage).toBe("opening");
    // The prompt is still up: nothing answered it for the read.
    expect(await journey(home)).toEqual({ prompts: 1, waiting: true });
  } finally {
    await github.close();
  }
});
