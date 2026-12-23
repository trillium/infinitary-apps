import { mkdirSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { DECISION_APPROVAL_VERSION } from "../../src/shared/decisionUses";
import { STALE_MARK } from "../../src/shared/staleCards";
import { scratchDir } from "../helpers/scratchDirs";
import { cardBody } from "./frames";
import { launchApp, SHORT_TICK } from "./launch";
import { expectEndedCard, showCard, shownCard } from "./stack";

/**
 * The cards that no longer apply (docs/stale-cards.md), in the running app
 * against a scripted decision model: a card its author replaced with a newer
 * one is ended in place with the app's line, and a card a day old that the
 * model cannot judge is marked at the top with its buttons still there. The
 * model's answer is the stand-in; what it proves is the record, the check's
 * facts, the ended card and the body line drawn together.
 */
const STUB_KEY = "ts-live-e2e-0000000000";
const OVERTAKEN_TITLE = "Keep mini0 out of the runner pool?";
const NEWER_TITLE = "Which runner takes the first CI job?";
const MARKED_TITLE = "Check the first CI job after the merge?";
const evidence = process.env.FM_STALE_CARDS_EVIDENCE;

type Stub = { server: Server; url: string; asked: string[] };

/** A Jev-shaped endpoint that judges by the card's title: the replaced one is overtaken, the day-old one unclear. */
async function startStub(): Promise<Stub> {
  const stub: Stub = { server: createServer(), url: "", asked: [] };
  stub.server.on("request", (request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
        state?: { card_title?: string };
        questions?: Record<string, unknown>;
      };
      const title = body.state?.card_title ?? "";
      if ("applies" in (body.questions ?? {})) stub.asked.push(title);
      const choice =
        title === OVERTAKEN_TITLE ? "overtaken" : title === MARKED_TITLE ? "unclear" : "current";
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          model: "jev-1.13.0",
          answers: {
            applies: {
              type: "choice",
              choice,
              confidence: 0.95,
              probabilities: { [choice]: 0.95 },
            },
          },
          usage: { input_tokens: 400, output_tokens: 0 },
        }),
      );
    });
  });
  await new Promise<void>((resolve) => stub.server.listen(0, "127.0.0.1", resolve));
  stub.url = `http://127.0.0.1:${(stub.server.address() as AddressInfo).port}/v1/systemone`;
  return stub;
}

test("an overtaken card ends in place and an unclear one is marked, buttons kept", async () => {
  const stub = await startStub();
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
    // The overtaken card is shown first so the captain has seen it and it stays as an ended card.
    await showCard(page, OVERTAKEN_TITLE);
    const view = await page.evaluate(
      (key) => window.infinitary.models.setDecisionKey("jev", key),
      STUB_KEY,
    );
    expect(view.natives[0]).toMatchObject({ keyStored: true });
    await page.evaluate(
      (consentedVersion) =>
        window.infinitary.models.setDecisions({
          version: 1,
          answerer: { kind: "native", id: "jev" },
          egress: { jev: { enabled: true, consentedVersion } },
        }),
      DECISION_APPROVAL_VERSION,
    );

    await expectEndedCard(page, OVERTAKEN_TITLE, { timeout: 60_000 });
    await expect(shownCard(page, OVERTAKEN_TITLE)).toContainText("No longer applies");
    if (evidence) {
      mkdirSync(evidence, { recursive: true });
      await page.screenshot({ path: `${evidence}/ended-card.png` });
    }

    await showCard(page, MARKED_TITLE);
    await expect(cardBody(page, MARKED_TITLE).locator(`[${STALE_MARK}]`)).toBeVisible({
      timeout: 60_000,
    });
    await expect(
      shownCard(page, MARKED_TITLE).getByRole("button", { name: "Accept it" }),
    ).toBeVisible();
    if (evidence) await page.screenshot({ path: `${evidence}/marked-card.png` });

    // The replacing card has no moved fact, so nothing asks about it and it stays open.
    expect(stub.asked).not.toContain(NEWER_TITLE);
    const open = await page.evaluate(() => window.infinitary.cards.list());
    expect(open.find((card) => card.title === NEWER_TITLE)?.ended).toBeUndefined();
  } finally {
    await launched.close();
    stub.server.close();
  }
});
