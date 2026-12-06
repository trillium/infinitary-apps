import { join } from "node:path";
import { expect, test } from "@playwright/test";
import * as m from "@shared/i18n/messages.generated";
import { CardStore } from "../../src/core/storage/cardStore";
import { openDatabase } from "../../src/core/storage/db";
import { seedTask } from "../../src/core/tasks/seedTask";
import { TaskService } from "../../src/core/tasks/taskService";
import { scratchDir } from "../helpers/scratchDirs";
import { launchApp } from "./launch";
import { heroShot, regionShot } from "./pictures";
import { showCard, shownEntry } from "./stack";
import { pairStandInPhone } from "./standInPhone";

const TITLE = "Choose the launch window";
const evidence = process.env.SEND_FORWARD_EVIDENCE;

/**
 * INA-174's ask - "a button to send this card to the forefront of the
 * desktop app and vice versa" - on the computer's sending half: Show on
 * phone is absent with no phone paired and appears once one is; a press
 * turns it into a check for two seconds; the send request answers a refusal
 * for no phone and for a card that is not open. Delivery to a phone is not
 * observed here (the phone joins as a stand-in); the arrival half is in
 * card-send-forward-arrival.spec.ts.
 */
test("Show on phone appears once a phone is paired and a press shows its check", async () => {
  test.setTimeout(150_000);
  const userDataDir = scratchDir("infinitary-send-forward-");
  const db = openDatabase(userDataDir);
  try {
    seedTask(new TaskService({ db, strict: true }), {
      id: "send-launch",
      title: "Prepare the launch checklist",
      status: "idle",
    });
    new CardStore(db).upsert({
      id: "send-choice",
      taskId: "send-launch",
      author: "firstmate",
      meta: "firstmate",
      title: TITLE,
      priority: 20,
      status: "ready",
      createdAt: Date.now(),
      body: "<p>Keep the launch and its review together.</p>",
      actions: [{ id: "go", label: "Use this window", default: true }],
    });
  } finally {
    db.close();
  }
  const app = await launchApp({ userDataDir });
  let phoneToClose: Awaited<ReturnType<typeof pairStandInPhone>> | undefined;
  try {
    const { page } = app;
    await showCard(page, TITLE);
    const button = page.locator("[data-card-send-forward]");
    // No phone is paired: the button is not offered.
    await expect(button).toHaveCount(0);
    const refused = await page.evaluate(() =>
      window.infinitary.cards.sendForward("send-choice", "phone"),
    );
    expect(refused).toEqual({ refusal: "no-phone" });

    const phone = await pairStandInPhone(page);
    phoneToClose = phone;
    await expect(button).toHaveCount(1);
    await expect(button).toHaveAccessibleName(m.uiCardShowOnPhone());
    if (evidence) await regionShot(shownEntry(page), join(evidence, "send-forward-after.png"));
    if (process.env.SEND_FORWARD_HERO === "1")
      await heroShot(app.app, page, {
        region: shownEntry(page),
        anchors: [button],
        name: "show-card-on-other-device",
      });
    // Paired, but not in reach and with no push address: nothing could bring the card to it.
    await button.click();
    await expect(page.locator("[data-card-send-refusal]")).toHaveText(m.uiCardSendOutOfReach());
    await expect(button).toHaveAttribute("data-card-send-forward", "");
    await phone.takePushes();
    await button.click();
    await expect(button).toHaveAttribute("data-card-send-forward", "sent");
    await expect(button).toHaveAccessibleName(m.uiCardOnYourPhone());
    if (evidence) await regionShot(shownEntry(page), join(evidence, "send-forward-sent.png"));
    await expect(button).toHaveAttribute("data-card-send-forward", "");

    // A card that is not open is refused with words, not sent.
    const gone = await page.evaluate(() =>
      window.infinitary.cards.sendForward("no-such-card", "phone"),
    );
    expect(gone).toEqual({ refusal: "not-open" });
  } finally {
    await phoneToClose?.close();
    await app.close();
  }
});
