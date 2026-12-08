import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, expect, test } from "@playwright/test";
import { WEB_VIEW_NO_LINK_WORDS, WEB_VIEW_REFUSED_WORDS } from "@shared/webView";
import { claimedPort } from "../helpers/claimedPort";
import { type LaunchedApp, launchApp } from "./launch";

/**
 * The web view (docs/web-view.md): the Mac that runs Infinitary serves the
 * window's own page, and a browser draws it and talks to the first mate
 * through that Mac. Opt-in by the run's setting, token to get in, loopback
 * unless the run names an address, the link shown once to a command and
 * never logged.
 */

let launched: LaunchedApp | undefined;
test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
});

/** Asks the run for its link as the command the log names does: once, with the key it wrote. */
async function askLink(app: LaunchedApp, port: number): Promise<Response> {
  const keyFile = join(app.userDataDir, "web-view", "key");
  for (let attempt = 0; attempt < 200; attempt++) {
    if (existsSync(keyFile)) {
      const [name, value] = readFileSync(keyFile, "utf8").trim().split(": ");
      return fetch(`http://127.0.0.1:${port}/web-view/link`, {
        method: "POST",
        headers: { [name as string]: value as string },
      });
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("The web view wrote no key for its link.");
}

async function linkOf(app: LaunchedApp, port: number): Promise<string> {
  const answer = await askLink(app, port);
  expect(answer.status).toBe(200);
  const link = (await answer.text()).trim().split("\n")[0] ?? "";
  // Shown once: a second ask is refused.
  expect((await askLink(app, port)).status).toBe(410);
  return link;
}

test.setTimeout(180_000);
// biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructured fixture signature.
test("a browser opens the window's page from the Mac and uses it", async ({}, testInfo) => {
  const port = await claimedPort();
  launched = await launchApp({
    env: {
      INFINITARY_WEB_VIEW: "1",
      INFINITARY_WEB_VIEW_PORT: String(port),
      INFINITARY_WEB_VIEW_REACH: "full",
    },
  });
  const link = await linkOf(launched, port);
  expect(link).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/#token=\S+$/);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    // A page over plain http at a private address is not a secure context, so
    // the browser leaves these out; the page must still draw and work.
    await page.addInitScript(() => {
      Object.defineProperty(crypto, "randomUUID", { value: undefined });
      Object.defineProperty(navigator, "clipboard", { value: undefined });
    });
    const failures: string[] = [];
    page.on("pageerror", (error) => failures.push(error.message));
    page.on("response", (response) => {
      if (response.status() >= 400) failures.push(`${response.status()} ${response.url()}`);
    });
    page.on("console", (message) => {
      if (message.text().includes("violates the following Content Security Policy"))
        failures.push(message.text());
    });
    await page.goto(link);
    // The stage's card is drawn from state the Mac answered over the socket.
    await expect(page.locator("#root")).toContainText("Activity", { timeout: 30_000 });
    // The token left the address bar once it had been used.
    expect(page.url()).not.toContain("token");
    await page.screenshot({ path: testInfo.outputPath("web-view.png") });
    // Nothing the page needs is missing or blocked: no 404, no refused font, no thrown error.
    expect(failures).toEqual([]);

    // A page's own errors reach the host's log with the page's address and id,
    // and the read endpoint serves them for the run's token alone.
    const token = /#token=(\S+)/.exec(link)?.[1] ?? "";
    await page.evaluate(() => {
      console.error("deliberate console error");
      setTimeout(() => {
        throw new Error("deliberate uncaught error");
      }, 0);
    });
    const logsAt = `http://127.0.0.1:${port}/web-view/client-logs?refresh=1`;
    expect((await fetch(logsAt)).status).toBe(401);
    await expect
      .poll(
        async () => {
          const answer = await fetch(logsAt, { headers: { authorization: `Bearer ${token}` } });
          return JSON.stringify(await answer.json());
        },
        { timeout: 15_000 },
      )
      .toContain("deliberate uncaught error");
    const log = readFileSync(join(launched.diagnosticsDir, "main.stdout.log"), "utf8");
    // The log names the command that shows the link, never the link or its token.
    expect(log).toContain("web view: show its link once with: curl");
    expect(log).not.toContain(token);
    expect(log).toMatch(
      /web view client \[127\.0\.0\.1 page=\w+\] error: deliberate console error/,
    );
    expect(log).toMatch(
      /web view client \[127\.0\.0\.1 page=\w+\] uncaught: .*deliberate uncaught error/,
    );

    // A page without the token gets nothing but the page's own words.
    const bare = await browser.newPage();
    await bare.goto(`http://127.0.0.1:${port}/`);
    await expect(bare.locator("#root")).toContainText(WEB_VIEW_NO_LINK_WORDS);
    // A wrong token is refused.
    const wrong = await browser.newPage();
    await wrong.goto(`http://127.0.0.1:${port}/#token=nope`);
    await expect(wrong.locator("#root")).toContainText(WEB_VIEW_REFUSED_WORDS);
  } finally {
    await browser.close();
  }
});
