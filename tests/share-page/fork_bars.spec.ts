import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { cardCopy } from "../../src/core/cardLinks/cardCopy";
import { cardSchema } from "../../src/shared/cards";
import { PrivateDetailFinder } from "../../src/shared/privateDetails";
import type { SharedCard } from "../../src/shared/share/sharedCard";
import { envelope, open, phone, share } from "./helpers";

/**
 * FORK-2120: the shared page's own tests draw a tradeoff table as upstream does, a mark per option, while a card this
 * fork shares draws it as bars, each option a row as wide as the card (docs/card-authoring.md, "The tradeoff chart").
 * So the rule press.spec.ts keeps, that a press let go where it went down acts once whatever other people send
 * meanwhile (INF-18443), is kept here for the bars, on the copy the app's own Share makes.
 */

/** The reading list plan as Share sends it, at the width where the first note moves the card. */
function sharedByTheApp(): SharedCard {
  const saved = envelope(0);
  const body = readFileSync(join(import.meta.dirname, "cards/plan-without-preview.html"), "utf8");
  return cardCopy({
    card: cardSchema.parse({
      id: "card-reading-list",
      status: "ready",
      author: "crewmate",
      priority: 10,
      title: saved.title,
      meta: "crewmate",
      body,
      width: "regular",
      actions: saved.buttons,
      createdAt: Date.parse("2026-12-30T18:00:00Z"),
      taskId: "9e2a781e",
    }),
    look: { style: saved.style, language: "en" },
    choices: { show: [], hide: [], leaveOut: [], days: 7, name: "Sam" },
    finder: new PrivateDetailFinder([]),
    readFile: () => undefined,
  }).shared;
}

/** Two people on one link; `sent` holds each vote the second sends and each one they take back, in order. */
async function two(browser: Browser, hasTouch: boolean) {
  const shared = await share(sharedByTheApp());
  const contexts = await Promise.all([browser.newContext(), browser.newContext({ hasTouch })]);
  const [first, second] = await Promise.all([contexts[0].newPage(), contexts[1].newPage()]);
  const sent: string[] = [];
  second.on("websocket", (socket) =>
    socket.on("framesent", ({ payload }) => {
      const kind = /^\{"t":"(vote|unvote)"/.exec(String(payload))?.[1];
      if (kind) sent.push(kind);
    }),
  );
  const [, frame] = await Promise.all([open(first, shared.url), open(second, shared.url)]);
  await expect(frame.locator("[data-inf-vote-under]").first()).toBeVisible();
  const weekly = frame.locator(
    '[data-inf-tradeoff-chart="bars"] [data-inf-tradeoff-pick="weekly"]',
  );
  // Near its end, where the notes column comes to stand once the card narrows.
  await weekly.scrollIntoViewIfNeeded();
  const box = await weekly.boundingBox();
  if (!box) throw new Error("nothing to press");
  return {
    first,
    second,
    sent,
    x: box.x + box.width * 0.9,
    y: box.y + box.height / 2,
    voted: frame.locator('fieldset:has(input[name="pace"]) [data-inf-vote-mine]'),
    close: () => Promise.all(contexts.map((context) => context.close())),
  };
}

async function firstNote(from: Page, to: Page): Promise<void> {
  await from.getByRole("textbox", { name: "Your note" }).fill("Monthly gives time to read.");
  await from.getByRole("button", { name: "Post" }).click();
  if (phone(to)) await expect(to.getByRole("button", { name: /^Notes\s\d+$/ })).toBeVisible();
  else await expect(to.locator("article.card")).toHaveAttribute("data-thread", "open");
}

test("a press on an option drawn as bars votes once as the first note arrives", async ({
  browser,
}) => {
  const { first, second, sent, x, y, voted, close } = await two(browser, false);
  await second.mouse.move(x, y);
  await second.mouse.down();
  await firstNote(first, second);
  await second.mouse.up();
  await expect(voted).toHaveCount(1);
  expect(sent).toEqual(["vote"]);
  await close();
});

test("a finger's press on an option drawn as bars votes once when a ballot button comes to stand under it", async ({
  browser,
  browserName,
  viewport,
}) => {
  test.skip(browserName !== "chromium", "no touch input to send");
  test.skip(viewport?.width === 390, "a phone draws the notes under the card, never beside it");
  const { first, second, sent, x, y, voted, close } = await two(browser, true);
  // The notes column ends 16 px above the window's end, and its first ballot button stands 174 px above its own.
  await second.setViewportSize({ width: 1280, height: Math.round(y) + 190 });
  const session = await second.context().newCDPSession(second);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await firstNote(first, second);
  const ballot = await second.getByRole("button", { name: "Approve and build" }).boundingBox();
  if (!ballot) throw new Error("no ballot button");
  expect(x).toBeGreaterThan(ballot.x);
  expect(x).toBeLessThan(ballot.x + ballot.width);
  expect(y).toBeGreaterThan(ballot.y);
  expect(y).toBeLessThan(ballot.y + ballot.height);
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(voted).toHaveCount(1);
  // The browser may send the tap's click up to half a second after the finger lifts, and a vote it cast would follow.
  await second.waitForTimeout(600);
  await expect(second.locator('.choice[aria-pressed="true"]')).toHaveCount(0);
  expect(sent).toEqual(["vote"]);
  await close();
});
