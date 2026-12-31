import { type ChildProcess, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type BrowserContext, chromium, expect, type Page, test } from "@playwright/test";
import electronPath from "electron";
import type { ClaudeAuthBackendOptions } from "../../src/core/claude/claudeAuth";
import { NO_BROWSER } from "../../src/core/claude/claudeCli";
import { keychainServiceFor } from "../../src/core/claude/claudeQuota";
import { startComputerAccounts } from "../../src/core/helper/accounts";
import { joinHome } from "../../src/core/helper/join";
import { startSignIns } from "../../src/core/helper/signIns";
import type { HostKeychain } from "../../src/core/host";
import { catalogRefreshesSettled } from "../../src/core/pi/modelRuntime";
import type { QuotaHttp } from "../../src/core/quota/http";
import { RUN_WORDS } from "../../src/main/runCommand";
import { CLAUDE_CLIENT_MISSING_TEXT } from "../../src/shared/claudeClient";
import { needsReauthCopy } from "../../src/shared/credentialHealth";
import { deviceSetupTitle } from "../../src/shared/deviceSetup";
import { signInPlace } from "../../src/shared/signIns";
import { chromiumLaunchOptions } from "../helpers/browserChromiumTemp";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { BUILDER, showComputerAccounts } from "./deviceFixtures";
import { seedDailyLockOff } from "./hatsOff";
import { FIRST_CONTACT_TIMEOUT_MS } from "./helperContact";
import { type HelperRun, startHelper } from "./helperRun";
import {
  builtAppDir,
  defaultClaudeStubDir,
  hermeticEnv,
  type LaunchedApp,
  launchApp,
} from "./launch";
import { writeMockClaudeClient } from "./mockClaudeClient";
import { savedText } from "./savedText";
import { expectNoCard, showCard, shownCard } from "./stack";

/**
 * A computer that runs work signs in to Claude from a phone's browser, with
 * no visit to its Mac and no remote desktop (docs/web-view.md, "Signing in
 * from a page"): the page's Open link opens Claude's page in a new tab of the
 * phone's own browser and never on the Mac serving the page, and the code the
 * tab shows is pasted back in the page, which finishes the sign-in there.
 * The pasted code travels only in the sign-in's answer over the page's
 * socket: no web view log line, client log or saved record carries it.
 *
 * The home is the built app with its web view on; the computer is the helper
 * as the work mode composes it, in this test's own process, joined as another
 * macOS user on this Mac; Claude's client is a script and Claude's page is
 * answered here, so nobody signs in to anything real.
 */

const CLAUDE_CODE = "e2e-claude-code#state-9921";
const CLAUDE_CODE_PAGE =
  "https://claude.com/cai/oauth/authorize?code=true&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback&state=s9921";
const COMPUTER_CLAUDE = "e2e-claude-access-9921";
const PLACE = signInPlace({ name: "Mac mini", user: BUILDER.name, onThisMac: true });
/** An iPhone's width and agent: below 640 px the page draws the phone layout, Settings as a list of sections. */
const PHONE = {
  viewport: { width: 390, height: 844 },
  userAgent:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  hasTouch: true,
  isMobile: true,
};

const allowance: QuotaHttp = async (url, init) =>
  url === "https://api.anthropic.com/api/oauth/usage" &&
  init.headers?.Authorization === `Bearer ${COMPUTER_CLAUDE}`
    ? {
        status: 200,
        json: {
          five_hour: {
            utilization: 27,
            resets_at: new Date(Date.now() + 2 * 3_600_000).toISOString(),
          },
        },
      }
    : { status: 401 };

/** Claude's client on the computer: it prints Claude's page, then waits for the code on stdin. */
function scriptedClaude() {
  const seen = { browser: [] as unknown[], pasted: [] as unknown[] };
  const terminal = join(scratchDir("infinitary-e2e-web-claude-"), "terminal");
  mkdirSync(terminal, { mode: 0o700 });
  const signedIn = new Set<string>();
  const who = (folder: string) =>
    writeFileSync(
      join(folder, ".config.json"),
      JSON.stringify({
        oauthAccount: { emailAddress: "builder@example.com", accountUuid: "e2e-builder-9921" },
      }),
    );
  who(terminal);
  const options: ClaudeAuthBackendOptions = {
    available: () => true,
    configDir: () => terminal,
    run: async (args, folder, run) => {
      if (args[0] === "auth" && args[1] === "login") {
        seen.browser.push(run?.env?.BROWSER);
        run?.onStdout?.(`If the browser didn't open, visit: ${CLAUDE_CODE_PAGE}\n`);
        run?.onStdout?.("Paste code here if prompted > ");
        const code = await run?.paste;
        seen.pasted.push(code);
        if (code !== CLAUDE_CODE) return { code: 1, stdout: "", stderr: "" };
        signedIn.add(folder);
        who(folder);
        return { code: 0, stdout: "", stderr: "" };
      }
      return { code: 0, stdout: JSON.stringify({ loggedIn: signedIn.has(folder) }), stderr: "" };
    },
  };
  // The login Claude refuses once `refuse` ran: every renewal writes another one it still refuses.
  let generation = 0;
  options.usageRead = async () => {
    if (generation > 0) generation++;
  };
  const login = () =>
    JSON.stringify({
      claudeAiOauth: {
        accessToken: generation === 0 ? COMPUTER_CLAUDE : `${COMPUTER_CLAUDE}-${generation}`,
        expiresAt: Date.now() + 3_600_000,
        refreshTokenExpiresAt: Date.now() + 30 * 86_400_000,
      },
    });
  const holds = (service: string) =>
    [...signedIn].some((folder) => keychainServiceFor(folder) === service);
  const keychain: HostKeychain = {
    findGenericPassword: async (query) =>
      holds(query.service)
        ? {
            kind: "found",
            modifiedAt: `202610041200${String(generation).padStart(2, "0")}Z`,
            locked: false,
          }
        : { kind: "absent" },
    readGenericPassword: async (query) =>
      holds(query.service) ? { kind: "value", value: login() } : { kind: "absent" },
  };
  return { options, seen, keychain, refuse: () => generation++ };
}

let launched: LaunchedApp | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let run: HelperRun | undefined;
let command: ChildProcess | undefined;
/** Settles when the command has closed, made at its spawn so a command that already died is not waited for again. */
let commandClosed: Promise<void> | undefined;
test.afterEach(async () => {
  if (command && command.exitCode === null && command.signalCode === null) command.kill("SIGKILL");
  await commandClosed;
  command = undefined;
  commandClosed = undefined;
  await browser?.close();
  browser = undefined;
  await run?.stop();
  run = undefined;
  await catalogRefreshesSettled();
  await launched?.close();
  launched = undefined;
});

/** The link the run shows once to a command, asked as that command does. */
async function linkOf(userDataDir: string, port: number): Promise<string> {
  const keyFile = join(userDataDir, "web-view", "key");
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

async function homeAndComputer() {
  process.env.PI_OFFLINE = "1";
  process.env.INFINITARY_GITHUB_CLI = "none";
  const claude = scriptedClaude();
  const port = await claimedPort();
  const userDataDir = scratchDir("infinitary-e2e-");
  const app = await launchApp({
    withMockProvider: true,
    userDataDir,
    env: {
      INFINITARY_WEB_VIEW: "1",
      INFINITARY_WEB_VIEW_PORT: String(port),
      INFINITARY_WEB_VIEW_REACH: "full",
    },
  });
  launched = app;
  // Everything the run prints, so what a code must never reach can be searched.
  let printed = "";
  for (const stream of [app.app.process().stdout, app.app.process().stderr])
    stream?.on("data", (chunk) => {
      printed += String(chunk);
    });
  // Any page the run opens on its own screen is written down.
  await app.app.evaluate(({ shell }) => {
    const recorded: string[] = [];
    (globalThis as { __fmOpened?: string[] }).__fmOpened = recorded;
    shell.openExternal = async (url: string) => {
      recorded.push(url);
    };
  });
  const invite = await app.page.evaluate(() => window.infinitary.devices.invite({ kind: "work" }));
  const dataDir = scratchDir("infinitary-e2e-computer-");
  const joined = await joinHome({
    text: invite.link,
    dataDir,
    io: { say: () => {}, ask: async () => "yes" },
    device: { name: "Mac mini", user: BUILDER },
    timeoutMs: 5_000,
  });
  if (!joined.ok) throw new Error(joined.reason);
  // What the computer says and logs while the code passes through it.
  let computerSaid = "";
  const started = startHelper({
    dataDir,
    say: (lines) => {
      computerSaid += `${[lines].flat().join("\n")}\n`;
    },
    retryMs: [50],
    log: (line) => {
      computerSaid += `${String(line)}\n`;
    },
    // The built app's own version, so the computer takes the orders that read its allowance.
    appVersion: JSON.parse(readFileSync(join(builtAppDir(), "package.json"), "utf8")).version,
    keychain: claude.keychain,
    signIns: (start) =>
      startSignIns({
        ...start,
        accounts: (accountsOptions) =>
          startComputerAccounts({
            ...accountsOptions,
            http: allowance,
            clock: false,
            claude: claude.options,
            claudeList: {
              read: async () => {
                throw new Error(CLAUDE_CLIENT_MISSING_TEXT);
              },
            },
          }),
      }),
  });
  if (!started.ok) throw new Error(started.reason);
  run = started.run;
  await expect
    .poll(() => started.run.state().contact, { timeout: FIRST_CONTACT_TIMEOUT_MS })
    .toBe("in-reach");
  const setup = deviceSetupTitle(PLACE);
  await expect(shownCard(app.page, setup)).toBeVisible();
  await app.page.getByRole("button", { name: "Not now", exact: true }).click();
  await expectNoCard(app.page, setup);
  return {
    app,
    claude,
    port,
    deviceId: joined.grant.deviceId,
    printed: () => printed,
    computerSaid: () => computerSaid,
    dataDir,
    opened: () =>
      app.app.evaluate(() => (globalThis as { __fmOpened?: string[] }).__fmOpened ?? []),
  };
}

/** A phone's browser, with Claude's own page answered here so no tab reaches the network. */
async function phoneBrowser(link: string): Promise<{ context: BrowserContext; page: Page }> {
  browser = await chromium.launch(chromiumLaunchOptions({}));
  const context = await browser.newContext(PHONE);
  await context.route("https://claude.com/**", (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Claude shows the code here</p>" }),
  );
  const page = await context.newPage();
  await page.goto(link);
  await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeVisible({
    timeout: 30_000,
  });
  return { context, page };
}

async function openIntelligence(page: Page) {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator("[data-settings-row]", { hasText: "Intelligence" }).click();
}

test.setTimeout(240_000);
test("a phone's browser finishes a computer's Claude sign-in: Open link opens a new tab there, and the pasted code stays out of every log", async () => {
  const { app, claude, port, deviceId, printed, opened, computerSaid, dataDir } =
    await homeAndComputer();
  const link = await linkOf(app.userDataDir, port);
  const { context, page } = await phoneBrowser(link);
  const token = /#token=(\S+)/.exec(link)?.[1] ?? "";

  await openIntelligence(page);
  const group = await showComputerAccounts(page, deviceId);
  await group.locator('[data-connect-provider="anthropic-claude"]').click();
  const aside = group.locator('[data-sign-in-step="anthropic-claude"]');

  // The press opens the address in a new tab of this browser.
  const [tab] = await Promise.all([
    context.waitForEvent("page"),
    aside.getByRole("button", { name: "Open the link", exact: true }).click(),
  ]);
  await tab.waitForLoadState("domcontentloaded");
  expect(tab.url()).toBe(CLAUDE_CODE_PAGE);
  // Never on the screen of the Mac serving the page.
  expect(await opened()).toEqual([]);

  await aside.getByLabel(`The code for ${PLACE.who}`).fill(CLAUDE_CODE);
  await aside.getByRole("button", { name: `Send to ${PLACE.who}`, exact: true }).click();
  await expect(group.locator('[data-account-row]:has-text("Claude")')).toHaveCount(1);
  expect(claude.seen.pasted).toEqual([CLAUDE_CODE]);
  expect(claude.seen.browser).toEqual([NO_BROWSER]);

  // The code lived only in the answer over the page's socket.
  await page.evaluate(() => console.error("a deliberate line so the client log has something"));
  const logs = await fetch(`http://127.0.0.1:${port}/web-view/client-logs?refresh=1`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const readable = [
    await logs.text(),
    printed(),
    computerSaid(),
    ...savedText(dataDir).map(({ text }) => text),
    JSON.stringify(await app.page.evaluate(() => window.infinitary.devices.signIns())),
    JSON.stringify(await app.page.evaluate(() => window.infinitary.cards.list())),
    ...savedText(app.userDataDir).map(({ text }) => text),
  ];
  for (const text of readable) expect(text).not.toContain(CLAUDE_CODE);
  expect(await opened()).toEqual([]);
});

test("the once-more card's Sign in pressed in a phone's browser lands on the computer's row with its sign-in started", async () => {
  const { app, claude, port, deviceId } = await homeAndComputer();
  const { page } = await phoneBrowser(await linkOf(app.userDataDir, port));
  await openIntelligence(page);
  const group = await showComputerAccounts(page, deviceId);
  await group.locator('[data-connect-provider="anthropic-claude"]').click();
  const aside = group.locator('[data-sign-in-step="anthropic-claude"]');
  await aside.getByLabel(`The code for ${PLACE.who}`).fill(CLAUDE_CODE);
  await aside.getByRole("button", { name: `Send to ${PLACE.who}`, exact: true }).click();
  await expect(group.locator('[data-account-row]:has-text("Claude")')).toHaveCount(1);

  // Claude now refuses that login: the first mate's once-more card goes up for the computer's account.
  claude.refuse();
  await page.evaluate(() => window.infinitary.quota.refresh());
  // On a phone one Escape leaves the section's page for the list, a second leaves Settings for the cards.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  // The card's own button: the computer's row, closed above, offers a Sign in of its own.
  const title = needsReauthCopy("Claude", "builder@example.com", PLACE.where);
  await showCard(page, title);
  await shownCard(page, title).getByRole("button", { name: "Sign in", exact: true }).click();
  // It lands on that computer's row, with a new sign-in already started there.
  await expect(aside.getByRole("button", { name: "Open the link", exact: true })).toBeVisible();
  await expect(aside.getByLabel(`The code for ${PLACE.who}`)).toBeVisible();
});

/**
 * Claude's client for the home's own sign-in: it records the BROWSER it was
 * given, prints Claude's page, waits for the code on stdin, and only a right
 * code finishes the login, which the shared stand-in then writes. Only whether
 * the code matched is recorded, never the code.
 */
function writeLoginClient(dir: string, stub: string, record: string): string {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "claude-login.mjs");
  writeFileSync(
    path,
    `#!/usr/bin/env node
import { appendFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline";
const args = process.argv.slice(2);
const finish = () => process.exit(spawnSync(process.execPath, [${JSON.stringify(stub)}, ...args], { stdio: "inherit" }).status ?? 1);
if (args[0] === "auth" && args[1] === "login") {
  appendFileSync(${JSON.stringify(record)}, JSON.stringify({ browser: process.env.BROWSER ?? null }) + "\\n");
  process.stdout.write("If the browser didn't open, visit: ${CLAUDE_CODE_PAGE}\\n");
  process.stdout.write("Paste code here if prompted > ");
  createInterface({ input: process.stdin }).once("line", (line) => {
    appendFileSync(${JSON.stringify(record)}, JSON.stringify({ matched: line.trim() === ${JSON.stringify(CLAUDE_CODE)} }) + "\\n");
    if (line.trim() === ${JSON.stringify(CLAUDE_CODE)}) finish();
    else process.exit(1);
  });
} else finish();
`,
    { mode: 0o755 },
  );
  return path;
}

test("the home's own Claude sign-in asked from a page served by the windowless command starts no browser there", async () => {
  test.setTimeout(240_000);
  const data = scratchDir("web-view-command-data-");
  const record = join(scratchDir("web-view-command-record-"), "login.jsonl");
  const stub = writeMockClaudeClient(defaultClaudeStubDir(data));
  const client = writeLoginClient(scratchDir("web-view-command-client-"), stub, record);
  const port = await claimedPort();
  const {
    DISPLAY: _display,
    WAYLAND_DISPLAY: _wayland,
    ...base
  } = hermeticEnv({
    userDataDir: data,
    homeDir: scratchDir("web-view-command-home-"),
    loopbackPort: String(await claimedPort()),
  });
  seedDailyLockOff(data);
  command = spawn(electronPath as unknown as string, [builtAppDir(), "run"], {
    env: {
      ...base,
      INFINITARY_CLAUDE_CLI: client,
      INFINITARY_WEB_VIEW: "1",
      INFINITARY_WEB_VIEW_PORT: String(port),
      INFINITARY_WEB_VIEW_REACH: "full",
    },
    cwd: scratchDir("web-view-command-cwd-"),
  });
  const closing = command;
  commandClosed = new Promise((resolve) => closing.once("close", () => resolve()));
  let printed = "";
  const started = new Promise<void>((resolve, reject) => {
    command?.stdout?.on("data", (chunk) => {
      printed += String(chunk);
      if (printed.split("\n").includes(RUN_WORDS.started)) resolve();
    });
    command?.once("close", (code) => reject(new Error(`The command ended (${code}):\n${printed}`)));
  });
  command.stderr?.on("data", (chunk) => {
    printed += String(chunk);
  });
  await started;

  const { context, page } = await phoneBrowser(await linkOf(data, port));
  await openIntelligence(page);
  await page.locator('[data-connect-provider="anthropic-claude"]').first().click();
  const aside = page.locator('[data-sign-in-step="anthropic-claude"]');
  const [tab] = await Promise.all([
    context.waitForEvent("page"),
    aside.getByRole("button", { name: "Open the sign-in page", exact: true }).click(),
  ]);
  await tab.waitForLoadState("domcontentloaded");
  expect(tab.url()).toBe(CLAUDE_CODE_PAGE);
  await aside.getByPlaceholder("paste the code").fill(CLAUDE_CODE);
  await aside.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(page.locator('[data-account-row]:has-text("Claude")')).toHaveCount(1);

  // The client was told to open no browser here, and the code stayed out of what the run printed and kept.
  expect(
    readFileSync(record, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line)),
  ).toEqual([{ browser: NO_BROWSER }, { matched: true }]);
  for (const text of [printed, ...savedText(data).map(({ text }) => text)])
    expect(text).not.toContain(CLAUDE_CODE);
});
