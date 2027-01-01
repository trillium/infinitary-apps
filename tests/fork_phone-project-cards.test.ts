import type { PanelTaskBoard } from "@infinitary/contracts";
import { expect, test, vi } from "vitest";
import { startPhoneHome } from "./helpers/phoneHome";
import { scratchDir } from "./helpers/scratchDirs";

// The approved plan's iPhone line: the Panels tab shows the Projects panel. The phone check's project-cards part
// (fork_PhoneJourney+ProjectCards.swift) turns Project cards on at the test home and waits for that tab, and a phone
// lists one of the app's own panels only when the computer serves it from a panel library its build made
// (docs/view.md, "The app's own panels on the phone"). This reads what the home serves over the published contract,
// as a paired phone does, on every change, where the part itself runs only on a phone Mac.
// Budget: one local TLS home and client plus one build of the panel library, measured at 16 to 30 seconds on a Mac
// mini; two minutes leaves a loaded Linux runner room.
test("the stand-in Mac serves a phone the Projects panel, its files and a project row once Project cards is turned on", async () => {
  vi.stubEnv("PI_OFFLINE", "1");
  for (const name of ["INFINITARY_CONNECTION_LOOPBACK_PORT", "INFINITARY_DNS_SD"])
    vi.stubEnv(name, process.env[name]);
  const home = await startPhoneHome(scratchDir("infinitary-phone-project-cards-"));
  try {
    await home.asPhone(async (ask) => {
      type Served = { id: string; cardViews: string[]; frame: { version: string } };
      const served = async () => {
        const answer = await ask("inf:plugins:app-panels", []);
        expect(answer.ok, JSON.stringify(answer)).toBe(true);
        return (answer.value as { panels: Served[] }).panels;
      };
      // Every part starts with the switch off, so the home serves no Projects panel.
      expect((await served()).map((panel) => panel.id)).not.toContain("projects");

      const turnedOn = await fetch(`${home.url}/project-cards-on`, { method: "POST" });
      expect(turnedOn.ok, await turnedOn.text()).toBe(true);

      const projects = (await served()).find((panel) => panel.id === "projects");
      expect(projects?.cardViews).toEqual(["project"]);
      const files = await ask("inf:plugins:app-panel-files", [
        { id: "projects", version: projects?.frame.version },
      ]);
      expect(files.ok, JSON.stringify(files).slice(0, 400)).toBe(true);
      const paths = (files.value as { files: { path: string }[] }).files.map((file) => file.path);
      expect(paths).toEqual(expect.arrayContaining(["panel.mjs", "cards/project.mjs"]));

      // The panel says it shows only while a project has open work, and the part taps that project's row: the home's
      // one open task, `phone-fixture`, is the Scratch project's.
      const board = await ask("inf:tasks:board", [{ closed: false }]);
      expect(board.ok, JSON.stringify(board).slice(0, 400)).toBe(true);
      const withOpenWork = (board.value as PanelTaskBoard).projects.filter(
        (project) => !project.archived && project.counts.open > 0,
      );
      expect(withOpenWork.map((project) => [project.name, project.counts.open])).toEqual([
        ["Scratch", 1],
      ]);
    });
  } finally {
    await home.close();
    vi.unstubAllEnvs();
  }
}, 120_000);
