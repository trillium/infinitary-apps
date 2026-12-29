import { existsSync, readFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import { deviceUpdateCardId, UPDATE_REFUSED_HEAD } from "@shared/deviceUpdateNudge";
import { joinHome } from "../../src/core/helper/join";
import { catalogRefreshesSettled } from "../../src/core/pi/modelRuntime";
import { chromiumLaunchOptions } from "../helpers/browserChromiumTemp";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { FIRST_CONTACT_TIMEOUT_MS } from "./helperContact";
import { type HelperRun, startHelper } from "./helperRun";
import { type LaunchedApp, launchApp } from "./launch";
import { showCard, stagePrepared } from "./stack";

/**
 * The captain's ask (FORK-182): "my phone can make these decisions", such as
 * Update Infinitary on a computer. A phone's browser opens the Mac's page
 * (docs/web-view.md); a computer the home updates over the connection, whose
 * update by itself was refused, has an update card whose Update it the phone
 * taps, and the home runs the update. The computer is the helper as the work
 * mode composes it, joined as another macOS user on this Mac, whose update
 * order the test stands in for: it refuses once, then updates.
 */

const IPHONE_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const PHONE = { width: 402, height: 874 } as const;
const BUILDER = { name: "builder", uid: (process.getuid?.() ?? userInfo().uid) + 1000 };
const REFUSED = UPDATE_REFUSED_HEAD;

let launched: LaunchedApp | undefined;
let run: HelperRun | undefined;
test.afterEach(async () => {
  await run?.stop();
  run = undefined;
  await catalogRefreshesSettled();
  await launched?.close();
  launched = undefined;
});

async function webViewLink(app: LaunchedApp, port: number): Promise<string> {
  const keyFile = join(app.userDataDir, "web-view", "key");
  for (let attempt = 0; attempt < 200 && !existsSync(keyFile); attempt++)
    await new Promise((resolve) => setTimeout(resolve, 100));
  const [name, value] = readFileSync(keyFile, "utf8").trim().split(": ");
  const answer = await fetch(`http://127.0.0.1:${port}/web-view/link`, {
    method: "POST",
    headers: { [name as string]: value as string },
  });
  expect(answer.status).toBe(200);
  return (await answer.text()).trim().split("\n")[0] ?? "";
}

test.setTimeout(240_000);
test("a phone's tap on Update it updates the computer, which an update by itself did not", async () => {
  process.env.PI_OFFLINE = "1";
  const port = await claimedPort();
  launched = await launchApp({
    withMockProvider: true,
    env: {
      INFINITARY_WEB_VIEW: "1",
      INFINITARY_WEB_VIEW_PORT: String(port),
      INFINITARY_WEB_VIEW_REACH: "full",
    },
  });
  const link = await webViewLink(launched, port);
  const mac = launched.page;

  // A computer on an older Infinitary, joined as another user on this Mac.
  const invite = await mac.evaluate(() => window.infinitary.devices.invite({ kind: "work" }));
  const dataDir = scratchDir("infinitary-e2e-phone-update-");
  const joined = await joinHome({
    text: invite.link,
    dataDir,
    io: { say: () => {}, ask: async () => "yes" },
    device: { name: "Mac mini", user: BUILDER },
    timeoutMs: 5_000,
  });
  if (!joined.ok) throw new Error(joined.reason);
  const deviceId = joined.grant.deviceId;
  const orders: string[] = [];
  const started = startHelper({
    dataDir,
    say: () => {},
    retryMs: [50],
    log: () => {},
    appVersion: "0.0.1",
    // The app's own update by itself is the first order, and it is refused; the phone's tap is the second.
    update: async () => {
      orders.push("update");
      if (orders.length === 1) throw new Error("The connection to that computer went mid-request.");
      return { restarts: false };
    },
  });
  if (!started.ok) throw new Error(started.reason);
  run = started.run;
  await expect
    .poll(() => started.run.state().contact, { timeout: FIRST_CONTACT_TIMEOUT_MS })
    .toBe("in-reach");

  // The update by itself was refused, so the card for the computer is up, with what refused it.
  const cardId = deviceUpdateCardId(deviceId);
  const card = async () =>
    (await mac.evaluate(() => window.infinitary.cards.list())).find((each) => each.id === cardId);
  await expect.poll(async () => (await card())?.body ?? "", { timeout: 90_000 }).toContain(REFUSED);
  const title = (await card())?.title ?? "";
  expect(orders).toEqual(["update"]);

  const browser = await chromium.launch(chromiumLaunchOptions({}));
  try {
    const context = await browser.newContext({
      viewport: PHONE,
      isMobile: true,
      hasTouch: true,
      userAgent: IPHONE_AGENT,
    });
    const page = await context.newPage();
    await page.addInitScript(() => {
      Object.defineProperty(crypto, "randomUUID", { value: undefined });
      Object.defineProperty(navigator, "clipboard", { value: undefined });
    });
    await page.goto(link);
    await showCard(page, title);
    await stagePrepared(page);
    const updateIt = page.getByRole("button", { name: "Update it", exact: true });
    await expect(updateIt).toBeVisible();
    // The iPhone app sends only the choice and carries out no effect of its own, so the page
    // sends the same, which the page's own tap would follow by opening Devices itself.
    const actionId = (await card())?.actions.find((action) => action.label === "Update it")?.id;
    if (!actionId) throw new Error("The card offers no Update it.");
    await page.evaluate(([id, action]) => window.infinitary.cards.act(id, action, "chrome"), [
      cardId,
      actionId,
    ] as const);

    // The home ran the update: the computer was asked again, and its card is down.
    await expect.poll(() => orders.length, { timeout: 30_000 }).toBe(2);
    await expect.poll(async () => (await card()) === undefined, { timeout: 30_000 }).toBe(true);
    expect(await started.run.ended).toBe("updated");
  } finally {
    await browser.close();
  }
});
