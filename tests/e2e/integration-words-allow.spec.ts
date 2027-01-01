import { expect, type Page, test } from "@playwright/test";
import { captainTurn, renderWake } from "../../src/core/orchestrator/wakes";
import { INTEGRATION_APPROVAL_WORDS } from "../../src/shared/integrations";
import { scratchDir } from "../helpers/scratchDirs";
import { askTitle } from "./allowMenu";
import { waitForFirstmateIdle } from "./crew";
import { type GitHubStub, seedGitHubSignIn, startGitHubStub } from "./githubStub";
import { type LaunchedApp, launchApp } from "./launch";
import { SPAWN_PROMPT_MARKER } from "./mockProvider";
import { promptInput } from "./prompt";
import { served } from "./providerRequest";
import {
  GITHUB_PLACE_CALLS,
  GITHUB_PLACE_MARKER,
  githubPlaceAllow,
} from "./scenarios/githubPlaceAllow";
import { pressWindowKey, typeInto } from "./windowKeys";

let launched: LaunchedApp | undefined;
let github: GitHubStub | undefined;

test.afterEach(async () => {
  await launched?.close();
  await github?.close();
});

type OpenCard = {
  id: string;
  title: string;
  offerId?: string;
  lifecycleId?: string;
  actions: { id: string; label: string }[];
};

const openCards = (page: Page) =>
  page.evaluate(async () => (await window.infinitary.cards.list()) as unknown as OpenCard[]);

// FORK-737 part 3, the captain's words "whatever I write into this panel
// should have the authority to change settings ... make choices and changes
// for me": typed "allow it for this task" presses Allow for this task on a
// crewmate's integration approval card, and the call the card held runs.
test("a typed 'allow it for this task' answers an integration approval card and its call runs", async () => {
  test.setTimeout(240_000);
  const userDataDir = scratchDir("infinitary-words-allow-");
  seedGitHubSignIn(userDataDir);
  github = await startGitHubStub({ host: "github.com" });
  launched = await launchApp({
    withMockProvider: true,
    scenarios: [githubPlaceAllow],
    userDataDir,
    env: github.env,
  });
  const { app, page, mockProvider } = launched;
  if (!mockProvider) throw new Error("This journey needs the mock provider");
  const input = promptInput(page);
  await input.click();
  await input.fill(`${SPAWN_PROMPT_MARKER} ${GITHUB_PLACE_MARKER}`);
  await input.press("Enter");

  const title = askTitle.change(GITHUB_PLACE_MARKER, "octo/meterlab");
  await expect
    .poll(async () => (await openCards(page)).map((card) => card.title), { timeout: 60_000 })
    .toContain(title);
  const card = (await openCards(page)).find((one) => one.title === title);
  const button = card?.actions.find((one) => one.label === INTEGRATION_APPROVAL_WORDS.task);
  if (!card || !button) throw new Error("The approval card has no Allow for this task button");

  // The first mate, hearing the captain's words, presses the button they named.
  const words = "allow it for this task";
  await waitForFirstmateIdle(page);
  const answer = mockProvider.scriptFirstmateTurn(
    served({ kind: "user", origin: "captain", body: renderWake(captainTurn(words, false)) }),
    [
      // A card read at another version presses nothing and comes back as it is now.
      {
        name: "app_change",
        args: {
          action: "card-press",
          value: { card: card.id, version: "old/old", button: button.id },
          evidence: words,
          from: "turn",
        },
      },
      {
        name: "app_change",
        args: {
          action: "card-press",
          value: {
            card: card.id,
            version: `${card.offerId ?? ""}/${card.lifecycleId ?? ""}`,
            button: button.id,
          },
          evidence: words,
          from: "turn",
        },
      },
    ],
  );
  await pressWindowKey(app, "l", ["meta"]);
  await expect(input).toBeFocused();
  await typeInto(input, words);
  await input.press("Enter");
  await expect.poll(answer.outcome, { timeout: 30_000 }).toMatchObject({ state: "closed" });
  // The model-facing result is clipped, so the card's answer is read as text, not JSON.
  const stale = answer.outcome().results[0] ?? "";
  expect(stale).toContain("redrawn");
  expect(stale).toContain(card.id);
  const pressed = answer.outcome().results[1] ?? "";
  expect(pressed).toContain("card-press");
  expect(pressed).toContain("onYourWords");
  expect(pressed).toContain(INTEGRATION_APPROVAL_WORDS.task);

  // The held call ran with no click: the stub saw each add and change.
  await expect
    .poll(() => github?.requests() ?? [], { timeout: 60_000 })
    .toEqual(
      expect.arrayContaining(
        GITHUB_PLACE_CALLS.slice(0, 3).map((one) => `${one.method} ${one.path}`),
      ),
    );
});
