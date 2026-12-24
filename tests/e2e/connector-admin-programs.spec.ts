import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { adminsOffWords } from "../../src/core/connector/grants";
import { INFINITARY_COMMAND } from "../../src/core/integrations";
import * as m from "../../src/shared/i18n/messages.generated";
import { INBOX_WORDS } from "../../src/shared/integrations";
import { scratchDir } from "../helpers/scratchDirs";
import { type LaunchedApp, launchApp } from "./launch";
import { resizeWindow } from "./layout";
import { heroShot } from "./pictures";
import { settingsSection } from "./settings";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * Let programs allow other programs, the captain's switch for admin programs
 * (docs/connector.md, "Turning admin programs off"; FORK-770, the standing ask
 * that each feature ship behind a setting, on by default, that they can
 * switch off).
 *
 * - Promised result: a profile that never chose reads on, and its admin lets
 *   a program in; off, the admin reads and presses nothing on that consent
 *   and is told which switch is off, while the captain's own ticks and
 *   command still work and give no new admin; the off stays across a restart,
 *   and on again the same admin grants with no new tick.
 * - Not walked here: the window's marks on each tick
 *   (src/renderer/src/settings/ConnectorsSection.test.tsx) and an edit of the
 *   file while it is off (src/core/connector/connector.test.ts).
 * - Data: three connected programs seeded in the data folder as a build from
 *   before the switch leaves them, two of them admins.
 * - Completion signal: the launcher's answers, the integrations view and
 *   `connector/connector.json`.
 * - Platform prerequisites: `/bin/sh` and the system's curl, which the
 *   launcher uses.
 * - Shared resources: none; the link goes into a scratch folder through
 *   `INFINITARY_INBOX_LINK_DIR`, never the real `/usr/local/bin`.
 */

const ADMIN = "voice-desk";

let launched: LaunchedApp | undefined;
test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
});

/** What each program and the captain's shell sent and read, kept beside the pictures. */
const said: string[] = [];

/** The line Settings shows, run by `/bin/sh` as the captain's own shell or a program's MCP client runs it. */
function run(line: string, args: string[]): Promise<{ stdout: string; exitCode: number }> {
  const path = (process.env.PATH ?? "")
    .split(":")
    .filter((entry) => !entry.includes("Infinitary"))
    .join(":");
  return new Promise((done) => {
    execFile(
      "/bin/sh",
      ["-c", `${line} ${args.join(" ")}`],
      { env: { PATH: path, HOME: process.env.HOME } },
      (error, stdout) => {
        const exitCode = error ? Number((error as { code?: number }).code ?? 1) : 0;
        said.push(`$ infinitary-axi ${args.join(" ")}\n${stdout.trim()}\n(exit ${exitCode})`);
        done({ stdout, exitCode });
      },
    );
  });
}

let rpcId = 0;
/** One JSON-RPC line a program sends, as `infinitary-axi mcp` passes it to `mcp-call`. */
async function rpc(line: string, service: string, method: string, params: object) {
  rpcId += 1;
  const sent = JSON.stringify({ jsonrpc: "2.0", id: rpcId, method, params });
  return JSON.parse((await run(line, ["mcp-call", service, `'${sent}'`])).stdout) as {
    result?: { tools?: { name: string }[]; isError?: boolean; content?: { text: string }[] };
  };
}

async function tool(line: string, name: string, args: object) {
  const { result } = await rpc(line, ADMIN, "tools/call", { name, arguments: args });
  return { refused: result?.isError === true, text: result?.content?.[0]?.text ?? "" };
}

async function toolNames(line: string): Promise<string[]> {
  const { result } = await rpc(line, ADMIN, "tools/list", {});
  return (result?.tools ?? []).map((one) => one.name);
}

test("an admin program lets others in until Let programs allow other programs is off, and again once it is on", async () => {
  test.setTimeout(180_000);
  const userDataDir = scratchDir("infinitary-connector-admins-");
  const linkDir = scratchDir("infinitary-connector-admins-link-");
  const file = join(userDataDir, "connector", "connector.json");
  mkdirSync(join(userDataDir, "connector"), { recursive: true });
  const connected = (name: string, abilities: string[], grants: string[]) => ({
    name,
    state: "connected",
    abilities,
    grants,
    asked: { abilities, grants: [] },
    connectedAt: 1_797_000_000_000,
  });
  // e2e-fixture: input -- Seed the saved connector file the way the connect card leaves it, which the app reads at start.
  writeFileSync(
    file,
    JSON.stringify({
      version: 1,
      services: [
        connected(ADMIN, ["read", "answer"], ["connector"]),
        connected("porter", ["read"], ["connector"]),
        connected("scribe", ["read"], []),
      ],
    }),
  );
  const env = { INFINITARY_INBOX_LINK_DIR: linkDir };
  launched = await launchApp({ userDataDir, withMockProvider: true, env });
  let { app, page } = launched;
  const tab = () => settingsSection(page, "integrations");
  const admins = () => tab().getByRole("switch", { name: m.settingsConnectorAdmins() });
  const tick = (service: string, grant: string) =>
    tab().locator(`[data-connector="${service}"] [data-connector-grant="${grant}"]`);
  const service = async (name: string) =>
    (await page.evaluate(() => window.infinitary.integrations.list())).connectors?.find(
      (one) => one.name === name,
    );
  const saved = (name: string) =>
    (
      JSON.parse(readFileSync(file, "utf8")) as {
        services: { name: string; state: string; abilities: string[]; grants: string[] }[];
      }
    ).services.find((one) => one.name === name);

  await runFromSearch(app, page, "settings.integrations");
  const inbox = tab().getByRole("switch", { name: INBOX_WORDS.toggle });
  await focusOn(inbox);
  await pressKey(inbox, "Space");
  const link = tab().getByRole("button", { name: INBOX_WORDS.link });
  await focusOn(link);
  await pressKey(link, "Enter");
  await expect.poll(() => existsSync(join(linkDir, INFINITARY_COMMAND))).toBe(true);
  const line = (await tab().locator("[data-inbox-line]").textContent()) ?? "";

  await test.step("on by default: the admin lets a program in", async () => {
    await expect(admins()).toBeChecked();
    expect(await toolNames(line)).toEqual(expect.arrayContaining(["programs", "allow_program"]));
    const letIn = await tool(line, "allow_program", { program: "ledger", add: ["read", "merge"] });
    expect(letIn.refused, letIn.text).toBe(false);
    const ledger = { state: "connected", abilities: ["read"], grants: ["merge"] };
    expect(await service("ledger")).toMatchObject(ledger);
    expect(saved("ledger")).toMatchObject(ledger);
  });

  if (process.env.INFINITARY_TASK_EVIDENCE_DIR) {
    await resizeWindow(app, page, { width: 1200, height: 1100 });
    const box = tab().locator("[data-connectors-section]");
    // From the box's title to the end of one program's abilities, so the crop cuts no row.
    const abilities = tab().locator(`[data-connector="${ADMIN}"] fieldset`).first();
    const ready = () =>
      abilities.evaluate((one) => one.scrollIntoView({ block: "center", behavior: "instant" }));
    await ready();
    await heroShot(app, page, {
      region: box.locator("[data-connector-admins]"),
      anchors: [box.getByText(m.settingsConnectorTitle(), { exact: true }), abilities],
      name: "connector-admins-switch",
      ready,
    });
  }

  await test.step("off: the admin grants nothing and reads which switch is off", async () => {
    await focusOn(admins());
    await pressKey(admins(), "Space");
    await expect(admins()).not.toBeChecked();
    expect(saved(ADMIN)?.grants).toEqual(["connector"]);

    const names = await toolNames(line);
    expect(names).toContain("card");
    expect(names).not.toContain("programs");
    expect(names).not.toContain("allow_program");
    const call = await tool(line, "allow_program", { program: "ledger", add: ["discard"] });
    expect(call.refused).toBe(true);
    expect(call.text).toContain(adminsOffWords());
    expect((await service("ledger"))?.grants).toEqual(["merge"]);

    await rpc(line, "kiosk", "tools/list", {});
    const card = JSON.parse((await tool(line, "card", { card: "card-connector-kiosk" })).text) as {
      version: string;
    };
    const press = await tool(line, "choose", {
      card: "card-connector-kiosk",
      version: card.version,
      button: "allow",
      answers: [
        { name: "abilities", values: ["read"] },
        { name: "grants", values: [] },
      ],
    });
    expect(press.refused).toBe(true);
    expect(press.text).toContain(adminsOffWords());
    expect((await service("kiosk"))?.state).toBe("pending");
  });

  await test.step("off: the captain's ticks and command still work, and make no admin", async () => {
    await focusOn(tick("scribe", "merge"));
    await pressKey(tick("scribe", "merge"), "Space");
    await expect.poll(async () => (await service("scribe"))?.grants).toEqual(["merge"]);

    expect((await run(line, ["program", "allow", "ledger", "discard"])).exitCode).toBe(0);
    expect((await service("ledger"))?.grants).toEqual(["merge", "discard"]);

    const given = await run(line, ["program", "allow", "scribe", "connector"]);
    expect(given.exitCode).toBe(1);
    expect(given.stdout).toContain(m.settingsConnectorAdmins());
    await focusOn(tick("scribe", "connector"));
    await pressKey(tick("scribe", "connector"), "Space");
    await focusOn(tick("porter", "connector"));
    await pressKey(tick("porter", "connector"), "Space");
    await expect.poll(async () => (await service("porter"))?.grants).toEqual([]);
    expect((await service("scribe"))?.grants).toEqual(["merge"]);
    expect(saved("porter")?.grants).toEqual([]);
  });

  await test.step("the off stays across a restart, and on again the admin grants", async () => {
    const { homeDir } = launched as LaunchedApp;
    await (launched as LaunchedApp).close();
    launched = await launchApp({ userDataDir, homeDir, withMockProvider: true, env });
    ({ app, page } = launched);
    await runFromSearch(app, page, "settings.integrations");
    await expect(admins()).toBeVisible();
    await expect(admins()).not.toBeChecked();
    const still = await tool(line, "allow_program", { program: "ledger", add: ["browser"] });
    expect(still.refused).toBe(true);
    expect(still.text).toContain(adminsOffWords());

    await focusOn(admins());
    await pressKey(admins(), "Space");
    await expect(admins()).toBeChecked();
    const again = await tool(line, "allow_program", { program: "ledger", add: ["browser"] });
    expect(again.refused, again.text).toBe(false);
    await expect
      .poll(async () => (await service("ledger"))?.grants)
      .toEqual(["merge", "discard", "browser"]);
  });

  if (process.env.INFINITARY_TASK_EVIDENCE_DIR)
    writeFileSync(
      join(process.env.INFINITARY_TASK_EVIDENCE_DIR, "connector-admin-programs.txt"),
      `${said.join("\n\n").replaceAll(line, "infinitary-axi")}\n`,
    );
});
