import { execFile } from "node:child_process";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { INBOX_WORDS } from "@shared/integrations";
import { decode } from "@toon-format/toon";
import { CREW_REFUSED, CREW_REFUSED_HELP } from "../../src/core/axi/commandDoor";
import { scratchDir } from "../helpers/scratchDirs";
import { type LaunchedApp, launchApp } from "./launch";
import { settingRow, settingsSection } from "./settings";
import { focusOn, pressKey, runFromSearch } from "./windowKeys";

/**
 * FORK-618, the captain's ask to let the crew run `infinitary-axi`, such as
 * a watcher's install step that leaves a note, once they allow it with a
 * setting of their own beside the Infinitary command's switch.
 *
 * - Promised result: Let the crew run it shows only while the command is on,
 *   is off at first, and turns on and off by keys alone; while it is off a
 *   shell that carries a task's key is refused with the way to turn it on,
 *   and while it is on that shell's note is recorded; it is still on after a
 *   restart, and Delete Infinitary Inbox notes turns it off with the command.
 * - Data: one note with a request id and a source, as the watcher's install
 *   step sends it.
 * - Completion signal: the switch's checked state and `data-inbox-crew`, and
 *   the command's answer to the crew's shell.
 * - Platform prerequisites: `/bin/sh` and the system's curl, which the
 *   launcher uses.
 * - Shared resources: none; the link goes into a scratch folder through
 *   `INFINITARY_INBOX_LINK_DIR`, and the task's key is a stand-in path the
 *   launcher only names, so the request carries the crew's mark.
 */

let launched: LaunchedApp | undefined;
test.afterEach(async () => {
  await launched?.close();
  launched = undefined;
});

/** The linked line as a crewmate's shell runs it: a task's key in its environment. */
function asTheCrew(line: string): Promise<{ stdout: string; exitCode: number }> {
  return new Promise((done) => {
    execFile(
      "/bin/sh",
      ["-c", line],
      {
        env: {
          PATH: process.env.PATH ?? "",
          HOME: process.env.HOME,
          INFINITARY_AXI_KEY: "/nowhere",
        },
      },
      (error, stdout) =>
        done({ stdout, exitCode: error ? Number((error as { code?: number }).code ?? 1) : 0 }),
    );
  });
}

async function integrations(page: Page, app: LaunchedApp["app"]) {
  await runFromSearch(app, page, "settings.integrations");
  const section = settingsSection(page, "integrations").locator("[data-inbox-section]");
  return {
    section,
    toggle: section.getByRole("switch", { name: INBOX_WORDS.toggle }),
    crew: section.locator("[data-inbox-crew]"),
  };
}

async function press(control: Locator, key: "Space" | "Enter") {
  await focusOn(control);
  await pressKey(control, key);
}

test("Let the crew run it lets a crewmate's shell leave a note only while it is on, and stays across a restart", async () => {
  const linkDir = scratchDir("infinitary-command-crew-link-");
  launched = await launchApp({ env: { INFINITARY_INBOX_LINK_DIR: linkDir } });
  const first = await integrations(launched.page, launched.app);
  await expect(first.section).toHaveAttribute("data-inbox-section", "off");
  await expect(first.crew).toHaveCount(0);

  await press(first.toggle, "Space");
  await expect(first.section).toHaveAttribute("data-inbox-section", "on");
  await expect(first.crew).toHaveAttribute("data-inbox-crew", "off");
  await expect(first.crew).toContainText(INBOX_WORDS.crewNote);
  const crewSwitch = first.crew.getByRole("switch", { name: INBOX_WORDS.crew });
  await expect(crewSwitch).not.toBeChecked();

  const line = (await launched.page.locator("[data-inbox-line]").textContent()) ?? "";
  const note = (id: string) =>
    `${line} note --source github-pr-watch --request-id ${id} "The watcher is installed"`;
  const refused = await asTheCrew(note("gh-watch-install-1"));
  expect(refused.exitCode).toBe(1);
  expect(refused.stdout).toBe(
    `error: ${CREW_REFUSED}\ncode: REFUSED\nhelp[1]: ${CREW_REFUSED_HELP}\n`,
  );

  await press(crewSwitch, "Space");
  await expect(first.crew).toHaveAttribute("data-inbox-crew", "on");
  await expect(crewSwitch).toBeChecked();
  const noted = await asTheCrew(note("gh-watch-install-2"));
  expect(noted.exitCode).toBe(0);
  expect(decode(noted.stdout.split("\nhelp")[0] ?? "")).toMatchObject({ recorded: true });

  const { userDataDir, homeDir } = launched;
  await launched.close();
  launched = await launchApp({
    userDataDir,
    homeDir,
    env: { INFINITARY_INBOX_LINK_DIR: linkDir },
  });
  const second = await integrations(launched.page, launched.app);
  const kept = second.crew.getByRole("switch", { name: INBOX_WORDS.crew });
  await expect(second.crew).toHaveAttribute("data-inbox-crew", "on");
  await expect(kept).toBeChecked();
  expect((await asTheCrew(note("gh-watch-install-3"))).exitCode).toBe(0);

  await press(kept, "Space");
  await expect(second.crew).toHaveAttribute("data-inbox-crew", "off");
  expect((await asTheCrew(note("gh-watch-install-4"))).stdout).toContain(CREW_REFUSED);

  await press(kept, "Space");
  await expect(second.crew).toHaveAttribute("data-inbox-crew", "on");
  const remove = settingRow(launched.page, "delete-inbox-notes");
  await press(remove.getByRole("button", { name: INBOX_WORDS.delete }), "Enter");
  await press(remove.getByRole("button", { name: INBOX_WORDS.confirm }), "Enter");
  await expect(second.section).toHaveAttribute("data-inbox-section", "off");
  await expect(second.crew).toHaveCount(0);
  await press(second.toggle, "Space");
  await expect(second.crew).toHaveAttribute("data-inbox-crew", "off");
  await expect(second.crew.getByRole("switch", { name: INBOX_WORDS.crew })).not.toBeChecked();
});
