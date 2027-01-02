import { generateKeyPairSync, type KeyObject, sign } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type Browser,
  chromium,
  type ElectronApplication,
  _electron as electron,
  expect,
  type Locator,
  type Page,
  test,
} from "@playwright/test";
import { decisionMessage } from "../../src/core/secrets/approvals";
import { HOME } from "../../src/shared/deviceNames";
import * as m from "../../src/shared/i18n/messages.generated";
import { SECRET_DEVICE_WORDS, SECRETS_RECOVERY_WORDS } from "../../src/shared/secrets";
import { chromiumLaunchOptions } from "../helpers/browserChromiumTemp";
import { claimedPort } from "../helpers/claimedPort";
import { scratchDir } from "../helpers/scratchDirs";
import { allowButton } from "./allowMenu";
import { runEnv, waitForRunListener } from "./commandRun";
import { leaveSettings } from "./handoverCards";
import { regionShot } from "./pictures";
import {
  type SecretsJourneyGlobal,
  secretsArea,
  secretsEntry,
  secretsStatus,
} from "./secretsHarness";
import { settingRow, settingsSection } from "./settings";
import { expectNoCard, shownCard, shownCardFrame } from "./stack";

/**
 * A web view page asks the approving devices, never the first mate's
 * computer's own screen (docs/web-view.md, "Asking your approving devices").
 * The captain's ask: "I can do all the consent things from any device that I
 * determine is a part of my network", whose approved plan has a page's Allow
 * go to the devices set up to approve, "behind a Settings switch on by
 * default". A page counted as the first mate's own window, so Only this time
 * pressed on a phone's browser raised Touch ID or the password on a screen
 * nobody sits at.
 *
 * The home is the built app started with no window, as an installed first
 * mate runs (docs/run.md), since that program answers the page itself; it is
 * launched under Playwright so the journey reaches its Secrets stand-ins.
 * Custody is disposable and the system's confirmation is a stand-in that
 * counts each ask and says yes, so the count is what shows whether the
 * first mate's computer asked. The page is a real Chromium tab over the
 * loopback web view. The approving phone is a paired device's P-256 key,
 * enrolled through the home's own code card, and its signature is a real
 * one the home verifies; no iPhone or Face ID takes part.
 */

const SECRET = { ref: "calendar", label: "Planning calendar" };
const PHONE = { device: "8F3C2A1E-5B7D-4C9A-9E21-0D4B6F8A7C35", label: "Kun’s iPhone" };
const WIDE = { width: 1280, height: 800 };
const FIRST_DRAW = { timeout: 60_000 };

type Home = { app: ElectronApplication; userDataDir: string; port: number; end: () => void };
type Use = { request: string; title: string };

async function startHome(): Promise<Home> {
  const userDataDir = scratchDir("infinitary-page-approvals-");
  const port = await claimedPort();
  const env = await runEnv(userDataDir, {
    INFINITARY_WEB_VIEW: "1",
    INFINITARY_WEB_VIEW_PORT: String(port),
    INFINITARY_WEB_VIEW_REACH: "full",
  });
  const app = await electron.launch({
    chromiumSandbox: true,
    artifactsDir: scratchDir("infinitary-pw-artifacts-"),
    args: [await secretsEntry({ run: true }), `--user-data-dir=${userDataDir}`],
    env,
    cwd: scratchDir("infinitary-page-approvals-cwd-"),
  });
  const child = app.process();
  await waitForRunListener(userDataDir);
  return {
    app,
    userDataDir,
    port,
    // A home with no window has none to close, so its process is ended by its own number.
    end: () => {
      if (child.exitCode === null) child.kill("SIGKILL");
    },
  };
}

/** A new page of the home's web view, signed in by a link made with the key the home keeps. */
async function openPage(home: Home, browser: Browser): Promise<Page> {
  const keyFile = join(home.userDataDir, "web-view", "key");
  await expect.poll(() => existsSync(keyFile), { timeout: 30_000 }).toBe(true);
  const [name, value] = readFileSync(keyFile, "utf8").trim().split(": ");
  const answer = await fetch(`http://127.0.0.1:${home.port}/web-view/link`, {
    method: "POST",
    headers: { [name as string]: value as string },
  });
  expect(answer.status).toBe(200);
  const context = await browser.newContext({ viewport: WIDE });
  const page = await context.newPage();
  await page.goto((await answer.text()).trim().split("\n")[0] ?? "");
  return page;
}

/** Outlines what a picture is meant to show as changed. */
async function mark(shown: Locator): Promise<void> {
  await shown.evaluate((el) => {
    el.style.outline = "3px solid #ff3b6b";
    el.style.outlineOffset = "-3px";
  });
}

/** Keeps one secret and the calendar write that asks for it, answered here and never sent anywhere. */
async function keepCalendar(home: Home): Promise<void> {
  await home.app.evaluate(
    (_electron, secret) =>
      (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(async (core) => {
        const fixture = (globalThis as SecretsJourneyGlobal).secretsJourney;
        await core.services.secrets.put({
          ref: secret.ref,
          label: secret.label,
          value: "invented-planning-calendar-token",
          expectedVersion: 0,
          expectedRevision: null,
          environment: "Personal",
        });
        core.services.secrets.registerBroker(
          fixture.httpBroker({
            id: "calendar-add",
            label: secret.label,
            resolve: () => ({
              url: "https://www.googleapis.com/calendar/v3/calendars/primary/events",
              method: "POST",
              body: JSON.stringify({ summary: "Planning" }),
              credentials: {
                access: {
                  ref: secret.ref,
                  delivery: { kind: "header", name: "authorization", prefix: "Bearer " },
                },
              },
              operation: "Add a planning meeting",
              read: false,
              result: "The new meeting's id to the trusted owner only",
            }),
            send: async () => new Response(JSON.stringify({ id: "meeting-1" })),
          }),
        );
      }),
    SECRET,
  );
}

/** Asks for one use of the secret, which waits on its card. */
async function askUse(home: Home, id: string): Promise<Use> {
  const use = await home.app.evaluate(
    (_electron, id) =>
      (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(async (core) => {
        const asked = await core.services.secrets.broker(
          { id, reason: "Plan the week", broker: "calendar-add", input: {} },
          "",
        );
        const card = (await core.dispatch("inf:cards:list", [])).find(
          (one) => one.id === `card-secrets-use-${asked.request}`,
        );
        return { request: asked.request, state: asked.state, title: card?.title ?? "" };
      }),
    id,
  );
  expect(use.state).toBe("waiting");
  expect(use.title).not.toBe("");
  return use;
}

/** How often the first mate's computer's own confirmation was asked. */
const confirmations = (home: Home) =>
  home.app.evaluate(() => (globalThis as SecretsJourneyGlobal).secretsJourney.confirmations);

/** The use as Secrets holds it: waiting, or how it ended. */
const useState = (home: Home, request: string) =>
  home.app.evaluate(
    (_electron, request) =>
      (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(async (core) => {
        const view = await core.services.secrets.view();
        return (
          view.uses.find((one) => one.request === request)?.state ??
          view.history.find((one) => one.request === request)?.state
        );
      }),
    request,
  );

/** Enrolls the phone's key through the home's code card, confirmed on the first mate's computer. */
async function enrollPhone(home: Home, key: string): Promise<void> {
  await home.app.evaluate(
    (_electron, { phone, key, confirm }) =>
      (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(async (core) => {
        await core.services.secrets.enroll({ ...phone, key });
        const card = (await core.dispatch("inf:cards:list", [])).find((one) =>
          one.id.startsWith("card-secrets-enroll-"),
        );
        const action = card?.actions?.find((one) => one.label === confirm);
        if (!card || !action) throw new Error("No code card to confirm.");
        await core.dispatch("inf:cards:act", [card.id, action.id, "chrome"]);
      }),
    { phone: PHONE, key, confirm: SECRET_DEVICE_WORDS.confirm },
  );
  await expect
    .poll(() =>
      home.app.evaluate(() =>
        (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(async (core) =>
          (await core.services.secrets.view()).devices.map((device) => device.label),
        ),
      ),
    )
    .toEqual([PHONE.label]);
}

/** The phone allows the use once: it signs the home's challenge with its own key and sends the decision. */
async function phoneAllows(home: Home, request: string, privateKey: KeyObject) {
  const challenge = await home.app.evaluate(
    (_electron, { device, request }) =>
      (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(async (core) => {
        const approvals = await core.services.secrets.approvals(device);
        const waiting = approvals.waiting.find((one) => one.request === request);
        return waiting?.nonce && approvals.home
          ? {
              home: approvals.home,
              digest: waiting.digest,
              nonce: waiting.nonce,
              expires: waiting.expires,
            }
          : null;
      }),
    { device: PHONE.device, request },
  );
  if (!challenge) throw new Error("The home gave the enrolled phone no challenge to sign.");
  const signature = sign(
    "sha256",
    Buffer.from(decisionMessage({ ...challenge, device: PHONE.device, generation: 1, request })),
    { key: privateKey, dsaEncoding: "der" },
  ).toString("base64");
  return home.app.evaluate(
    (_electron, decision) =>
      (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn((core) =>
        core.services.secrets.decideRemotely(decision),
      ),
    {
      kind: "allow" as const,
      request,
      device: PHONE.device,
      generation: 1,
      nonce: challenge.nonce,
      signature,
    },
  );
}

test.describe("a secret use allowed on a web view page", () => {
  let home: Home;
  let browser: Browser;

  test.beforeEach(async () => {
    test.setTimeout(180_000);
    home = await startHome();
    browser = await chromium.launch(chromiumLaunchOptions({}));
    await keepCalendar(home);
  });

  test.afterEach(async () => {
    await browser?.close();
    home?.end();
  });

  test("waits for the approving phone with no prompt on the first mate's computer, and leaves the page once the phone allows it", async () => {
    const phone = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    await enrollPhone(
      home,
      phone.publicKey.export({ format: "der", type: "spki" }).toString("base64"),
    );
    const use = await askUse(home, "page-once");
    const page = await openPage(home, browser);
    const card = shownCard(page, use.title);
    await expect(card).toBeVisible(FIRST_DRAW);
    const asked = await confirmations(home);

    await (await allowButton(card, "once")).click();

    // The card says where to allow, keeps its answers, and the first mate's computer asked nothing.
    const body = shownCardFrame(page);
    await expect(body.getByText(m.secretsPagePressDevices({ devices: PHONE.label }))).toBeVisible();
    await expect(await allowButton(card, "once")).toBeEnabled();
    await expect(body.getByText(m.secretsApprovalPromptOpen())).toHaveCount(0);
    expect(await confirmations(home)).toBe(asked);
    expect(await useState(home, use.request)).toBe("waiting");
    await mark(body.getByText(m.secretsPagePressDevices({ devices: PHONE.label })));
    await regionShot(card, test.info().outputPath("page-use-card-pressed.png"));

    const decided = await phoneAllows(home, use.request, phone.privateKey);
    expect(["executing", "completed"]).toContain(decided.state);
    await expect.poll(() => useState(home, use.request)).toBe("completed");
    await expectNoCard(page, use.title);
    expect(await confirmations(home)).toBe(asked);
  });

  test("keeps an approving device's code card up, with where to confirm, when its Confirm and allow is pressed on the page", async () => {
    const phone = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const key = phone.publicKey.export({ format: "der", type: "spki" }).toString("base64");
    const title = SECRET_DEVICE_WORDS.enrollTitle(PHONE.label);
    await home.app.evaluate(
      (_electron, { phone, key }) =>
        (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn((core) =>
          core.services.secrets.enroll({ ...phone, key }),
        ),
      { phone: PHONE, key },
    );
    const page = await openPage(home, browser);
    const card = shownCard(page, title);
    await expect(card).toBeVisible(FIRST_DRAW);
    const asked = await confirmations(home);

    await card.getByRole("button", { name: SECRET_DEVICE_WORDS.confirm, exact: true }).click();

    // The card comes back with its code and the line; nothing is enrolled and nothing is asked here.
    await expect(
      shownCardFrame(page).getByText(m.secretsPagePressUpkeep({ computer: HOME.the })),
    ).toBeVisible();
    await expect(
      shownCard(page, title).getByRole("button", {
        name: SECRET_DEVICE_WORDS.confirm,
        exact: true,
      }),
    ).toBeEnabled();
    expect(await confirmations(home)).toBe(asked);
    await expect
      .poll(() =>
        home.app.evaluate(() =>
          (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn(async (core) =>
            (await core.services.secrets.view()).devices.map((device) => device.label),
          ),
        ),
      )
      .toEqual([]);
    await mark(shownCardFrame(page).getByText(m.secretsPagePressUpkeep({ computer: HOME.the })));
    await regionShot(shownCard(page, title), test.info().outputPath("page-code-card-pressed.png"));
  });

  test("says where to allow on a use's card when no device is set up to approve, and asks nothing here", async () => {
    const use = await askUse(home, "page-no-approver");
    const page = await openPage(home, browser);
    const card = shownCard(page, use.title);
    await expect(card).toBeVisible(FIRST_DRAW);
    const asked = await confirmations(home);

    await (await allowButton(card, "once")).click();

    await expect(
      shownCardFrame(page).getByText(m.secretsPagePressNoDevices({ computer: HOME.the })),
    ).toBeVisible();
    await expect(await allowButton(card, "once")).toBeEnabled();
    expect(await confirmations(home)).toBe(asked);
    expect(await useState(home, use.request)).toBe("waiting");
    await mark(shownCardFrame(page).getByText(m.secretsPagePressNoDevices({ computer: HOME.the })));
    await regionShot(card, test.info().outputPath("page-no-approver-card.png"));
  });

  test("saves no backup from Settings, Secrets on the page, and says where to make it", async () => {
    const page = await openPage(home, browser);
    await page.getByRole("button", { name: m.shellTopBarSettings(), exact: true }).click();
    await page.getByText(m.panelSettingsSecrets(), { exact: true }).first().click();
    const section = settingsSection(page, "secrets");
    await secretsArea(page, "copy");
    const recovery = section.getByRole("region", {
      name: SECRETS_RECOVERY_WORDS.region,
      exact: true,
    });
    const asked = await confirmations(home);

    await recovery
      .getByRole("button", { name: SECRETS_RECOVERY_WORDS.saveButton, exact: true })
      .click();

    const status = secretsStatus(section);
    await expect(status).toContainText(m.secretsPagePressUpkeep({ computer: HOME.the }));
    expect(await confirmations(home)).toBe(asked);
    await mark(status);
    await regionShot(section, test.info().outputPath("page-backup-line.png"));
  });

  test("asks the first mate's computer as before once the Settings switch is turned off on the page", async () => {
    const use = await askUse(home, "page-switch-off");
    const page = await openPage(home, browser);
    const card = shownCard(page, use.title);
    await expect(card).toBeVisible(FIRST_DRAW);

    await page.getByRole("button", { name: m.shellTopBarSettings(), exact: true }).click();
    const row = settingRow(page, "unattended-page-press");
    const toggle = row.getByRole("switch", { name: m.settingsPageApprovalsTitle(), exact: true });
    await expect(toggle).toBeChecked();
    await expect(row).toContainText(m.settingsPageApprovalsDescription());
    await mark(row);
    await regionShot(row, test.info().outputPath("page-approvals-settings-row.png"));
    await toggle.click();
    await expect
      .poll(() =>
        home.app.evaluate(() =>
          (globalThis as SecretsJourneyGlobal).secretsJourney.onTurn((core) =>
            core.dispatch("inf:settings:unattended-page-press:get", []),
          ),
        ),
      )
      .toBe(false);
    await expect(toggle).not.toBeChecked();
    await leaveSettings(page);
    await expect(card).toBeVisible();
    const asked = await confirmations(home);

    await (await allowButton(card, "once")).click();

    await expect.poll(() => useState(home, use.request)).toBe("completed");
    expect(await confirmations(home)).toBe(asked + 1);
    await expectNoCard(page, use.title);
  });
});
