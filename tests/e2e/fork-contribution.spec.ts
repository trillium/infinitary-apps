import { expect, test } from "@playwright/test";
import { CARD_ONLY_MEDIA_WORDS } from "../../src/core/forge/presentationTiers";
import { CONTRIBUTION_WORDS } from "../../src/shared/contributions";
import * as m from "../../src/shared/i18n/messages.generated";
import { MERGE_WORDS } from "../../src/shared/vocabulary";
import { startContributionWorld } from "./contributionWorld";
import { cardBody } from "./frames";
import { leaveConversation } from "./lastTurn";
import { SPAWN_PROMPT_MARKER, STEER_PROMPT_MARKER } from "./mockProvider";
import { openProject } from "./projects";
import { promptInput } from "./prompt";
import {
  CONTRIBUTION_TASK,
  CONTRIBUTION_TITLE,
  forkContribution,
  READ_CONTRIBUTION_STATUS,
} from "./scenarios/forkContribution";
import { showCard, shownCard } from "./stack";
import { focusOn, pressKey } from "./windowKeys";

/**
 * Approved change D: a person approves one fork, publishes an upstream contribution and waits without merge controls.
 * Real local repositories own the branch reads; the local forge owns host responses; the scripted model supplies only tool calls.
 * Completion is the rendered saved story and upstream request, then the maintainers' observed merge.
 * No native platform feature, real account, external network, runner, signing or shared state is required.
 */
test("a contribution asks once for its fork, publishes text upstream and waits without a merge button", async () => {
  const world = await startContributionWorld(false, [forkContribution]);
  try {
    const { page } = world.app;
    const consent = CONTRIBUTION_WORDS.consentTitle(world.repo.name);
    await showCard(page, consent);
    expect(world.forge.createCalls()).toBe(0);
    await shownCard(page, consent)
      .getByRole("button", { name: CONTRIBUTION_WORDS.makeFork, exact: true })
      .click();
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.infinitary.repos.list())).find(
            (repo) => repo.id === world.repo.id,
          )?.contribution?.fork?.id,
      )
      .toBe(world.forge.fork.id);
    const prompt = promptInput(page);
    await prompt.fill(`${SPAWN_PROMPT_MARKER} ${CONTRIBUTION_TASK}`);
    await prompt.press("Enter");
    await expect(shownCard(page, CONTRIBUTION_TITLE)).toBeVisible({ timeout: 60_000 });
    const card = shownCard(page, CONTRIBUTION_TITLE);
    await expect(
      cardBody(page, CONTRIBUTION_TITLE).getByText(CONTRIBUTION_WORDS.waiting, { exact: true }),
    ).toBeVisible();
    // The captain's approved plan for commits that credit nobody: the home's git names
    // contributor@example.invalid, a reserved address, so the card says so and the request opened.
    await expect(
      cardBody(page, CONTRIBUTION_TITLE).getByText(m.cardContributionUncredited({ count: 1 }), {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      card.getByRole("button", { name: MERGE_WORDS["merge-pr"], exact: true }),
    ).toHaveCount(0);
    expect(world.forge.createCalls()).toBe(1);
    const opened = world.forge.writes.find((call) => call.path === "/repos/examples/project/pulls");
    expect(opened?.body.head).toContain(`${world.forge.fork.full_name.split("/")[0]}:`);
    expect(opened?.body.body).toContain(CARD_ONLY_MEDIA_WORDS);
    expect(opened?.body.body).not.toContain("/user-attachments/");
    expect(world.forge.writes.some((call) => call.path.includes("/statuses/"))).toBe(false);
    expect(world.forge.base.merges()).toEqual([]);
    expect(world.forge.writes.some((call) => call.path === "/user-attachments/assets")).toBe(false);
    const request = world.forge.writes.find(
      (call) => call.path === "/repos/examples/project/pulls",
    );
    expect(request).toBeDefined();
    const number = world.forge.openedNumber();
    if (number === undefined) throw new Error("The host did not confirm a contribution number");
    world.forge.base.mergeByHand(number);
    await prompt.fill(`${STEER_PROMPT_MARKER} ${CONTRIBUTION_TASK}: ${READ_CONTRIBUTION_STATUS}`);
    await prompt.press("Enter");
    await leaveConversation(page);
    await expect(
      cardBody(page, CONTRIBUTION_TITLE).getByText(CONTRIBUTION_WORDS.merged, { exact: true }),
    ).toBeVisible({ timeout: 60_000 });
    expect(world.forge.base.merges()).toEqual([]);
  } finally {
    await world.close();
  }
});

test("an imported owned fork asks its destination and the target setting works from the keyboard", async () => {
  const world = await startContributionWorld(true);
  try {
    const { page } = world.app;
    const title = CONTRIBUTION_WORDS.destinationTitle(world.repo.name);
    await showCard(page, title);
    // The card reads its choices right to left and counts them from zero, the
    // primary one first: keeping the fork sits beside Ask on each change, which
    // sits before Not now.
    const choice = (label: string) =>
      shownCard(page, title).locator("[data-card-actions]").getByRole("button", {
        name: label,
        exact: true,
      });
    await expect(choice(CONTRIBUTION_WORDS.contribute)).toHaveAttribute("data-card-choice", "0");
    await expect(choice("Not now")).toHaveAttribute("data-card-choice", "1");
    await expect(choice(CONTRIBUTION_WORDS.askEachChange())).toHaveAttribute(
      "data-card-choice",
      "2",
    );
    await expect(choice(CONTRIBUTION_WORDS.keepFork)).toHaveAttribute("data-card-choice", "3");
    await shownCard(page, title)
      .getByRole("button", { name: CONTRIBUTION_WORDS.contribute, exact: true })
      .click();
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.infinitary.repos.list())).find(
            (repo) => repo.id === world.repo.id,
          )?.contribution?.destination,
      )
      .toBe("upstream");
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Projects", exact: true }).click();
    const row = await openProject(page, world.repo.id);
    const original = row.getByRole("radio", { name: CONTRIBUTION_WORDS.upstream, exact: true });
    const fork = row.getByRole("radio", { name: CONTRIBUTION_WORDS.fork, exact: true });
    const ask = row.getByRole("radio", {
      name: CONTRIBUTION_WORDS.askEachChange(),
      exact: true,
    });
    await expect(original).toBeChecked();
    // The keyboard steps through all three, and Ask on each change is saved as
    // the project's own route: each change then asks, and its copy stays at the fork.
    await focusOn(original, { focusVisible: true });
    await pressKey(original, "ArrowRight");
    await expect(fork).toBeChecked();
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.infinitary.repos.list())).find(
            (repo) => repo.id === world.repo.id,
          )?.origin,
      )
      .toBe(world.forge.fork.clone_url);
    await pressKey(fork, "ArrowRight");
    await expect(ask).toBeChecked();
    await expect
      .poll(
        async () =>
          (await page.evaluate(() => window.infinitary.repos.list())).find(
            (repo) => repo.id === world.repo.id,
          )?.contribution?.destination,
      )
      .toBe("ask");
    expect(world.forge.createCalls()).toBe(0);
  } finally {
    await world.close();
  }
});
