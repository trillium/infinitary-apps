import { expect, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import * as m from "../../src/shared/i18n/messages.generated";
import { STALE_MARK } from "../../src/shared/staleCards";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody } from "./frames";
import { answerDecisionsWithJev, startJevStandIn } from "./jevStandIn";
import { launchApp, SHORT_TICK } from "./launch";
import { heroShot, regionShot } from "./pictures";
import { expectEndedCard, showCard, shownCard, shownEntry } from "./stack";

/**
 * The cards that no longer apply (docs/stale-cards.md), in the running app
 * against a scripted decision model: a card its author replaced with a newer
 * one is ended in place with the app's line, and a card a day old that the
 * model abstains on is marked at the top with its buttons still there. The
 * model's answer is the stand-in; what it proves is the record, the check's
 * facts, the ended card and the body line drawn together.
 */
const OVERTAKEN_TITLE = "Keep mini0 out of the runner pool?";
const NEWER_TITLE = "Which runner takes the first CI job?";
const MARKED_TITLE = "Check the first CI job after the merge?";
// The ended card's line opens with the catalog's own words, whatever the fact after them.
const ENDED_LINE_OPENING = m.cardStaleEndedLine({ fact: "" }).split(":")[0] ?? "";
const evidence = process.env.FM_STALE_CARDS_EVIDENCE;
// Set only to retake the release note's hero pair (docs/testing.md, "A hero picture").
const heroName = process.env.FM_STALE_CARDS_HERO;

test("an overtaken card ends in place and an unclear one is marked, buttons kept", async () => {
  test.setTimeout(180_000);
  const stub = await startJevStandIn((id, _options, state) =>
    id === "applies"
      ? state.card_title === OVERTAKEN_TITLE
        ? "overtaken"
        : state.card_title === MARKED_TITLE
          ? undefined
          : "current"
      : undefined,
  );
  const userDataDir = scratchDir("infinitary-stale-cards-");
  const db = openDatabase(userDataDir);
  const tasks = new TaskService({ db, strict: true });
  const first = seedTask(tasks, {
    id: "runner-pool",
    title: "Runner pool",
    status: "idle",
    startPolicy: "on-request",
  });
  const second = seedTask(tasks, {
    id: "first-ci",
    title: "First CI job",
    status: "idle",
    startPolicy: "on-request",
  });
  const cards = new CardStore(db);
  const now = Date.now();
  const actions = [
    { id: "keep", label: "Keep it held" },
    { id: "accept", label: "Accept it", default: true },
  ];
  for (const [id, title, taskId, createdAt] of [
    ["old", OVERTAKEN_TITLE, first.id, now - 3 * 60 * 60_000],
    ["newer", NEWER_TITLE, first.id, now - 60 * 60_000],
    ["day", MARKED_TITLE, second.id, now - 2 * 24 * 60 * 60_000],
  ] as const) {
    cards.upsert({
      id,
      taskId,
      title,
      body: `<p>${title}</p>`,
      createdAt,
      author: "crewmate",
      meta: "crewmate",
      priority: 50,
      status: "ready",
      actions,
    });
  }
  db.close();
  const launched = await launchApp({
    userDataDir,
    env: { INFINITARY_JEV_URL: stub.url, ...SHORT_TICK },
  });
  try {
    const { page } = launched;
    const shot = async (name: string) => {
      if (evidence) await regionShot(shownEntry(page), `${evidence}/${name}.png`);
    };
    // Both cards are shown first, so the captain has seen them and the replaced one stays as an ended card.
    await showCard(page, MARKED_TITLE);
    await shot("marked-before");
    await showCard(page, OVERTAKEN_TITLE);
    await shot("ended-before");
    await answerDecisionsWithJev(page);

    await expectEndedCard(page, OVERTAKEN_TITLE, { timeout: 60_000 });
    // The app's line is in the card's thread beside the body.
    const ended = shownEntry(page);
    await expect(shownCard(page, OVERTAKEN_TITLE)).toBeVisible();
    await expect(ended).toContainText(ENDED_LINE_OPENING);
    // The change is outlined in red so the picture shows what is new (docs/testing.md, "Capturing pictures of a change").
    await ended
      .getByText(ENDED_LINE_OPENING)
      .first()
      .evaluate((el) => {
        (el as HTMLElement).style.outline = "3px solid #e5484d";
      });
    await shot("ended-after");

    await showCard(page, MARKED_TITLE);
    const mark = cardBody(page, MARKED_TITLE).locator(`[${STALE_MARK}]`);
    await expect(mark).toBeVisible({ timeout: 60_000 });
    await expect(
      shownCard(page, MARKED_TITLE).getByRole("button", { name: "Accept it" }),
    ).toBeVisible();
    if (heroName) {
      await heroShot(launched.app, page, { region: shownEntry(page), name: heroName });
    }
    await mark.evaluate((el) => {
      (el as HTMLElement).style.outline = "3px solid #e5484d";
    });
    await shot("marked-after");

    // The replacing card has no moved fact, so the model was never asked about it; it is listed and open.
    expect(stub.asked.map((ask) => ask.state.card_title)).not.toContain(NEWER_TITLE);
    const open = await page.evaluate(() => window.infinitary.cards.list());
    const newer = open.find((card) => card.title === NEWER_TITLE);
    expect(newer).toBeDefined();
    expect(newer?.ended).toBeUndefined();
  } finally {
    await launched.close();
    await stub.close();
  }
});
